import { GoogleGenAI, FunctionCallingConfigMode } from '@google/genai';
import { z } from 'zod';
import { tighten, type Limits } from '../rules.js';

export class Guidance extends Error {
  constructor(
    message: string,
    public code = 'clarify',
  ) {
    super(message);
  }
}

const filters = z.strictObject({
  query: z.string().max(100).optional(),
  cuisine: z.string().max(60).optional(),
  veg: z.boolean().optional(),
  max_price: z.number().int().nonnegative().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  max_eta: z.number().int().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  constraints: z
    .strictObject({
      allergens: z
        .array(z.enum(['peanut', 'tree_nut', 'dairy', 'egg', 'shellfish', 'gluten', 'soy']))
        .optional(),
      jain: z.boolean().optional(),
      veg: z.boolean().optional(),
      max_total: z.number().int().nonnegative().optional(),
    })
    .optional(),
});
export type Search = z.infer<typeof filters>;

// Enforce explicit bounds locally even if the provider omits or rounds them.
export function explicitLimits(message: string): Limits {
  const s = message.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1');
  const caps = [
    ...s.matchAll(
      /\b(under|below|less than|up to|at most|within|budget(?: of)?|max(?:imum)?)\s*(?:₹|rs\.?|inr)?\s*(\d+)(?!\d|\s*(?:min|minutes|mins|hours)\b)/g,
    ),
  ].map((m) => Number(m[2]) - (/^(under|below|less than)$/.test(m[1]) ? 1 : 0));
  const allergens: string[] = [];
  const labels: Record<string, string> = {
    'peanuts?|groundnuts?': 'peanut',
    'tree[ -]?nuts?|cashews?|almonds?': 'tree_nut',
    'milk|dairy': 'dairy',
    'eggs?': 'egg',
    gluten: 'gluten',
    'soy[a]?': 'soy',
    shellfish: 'shellfish',
  };
  for (const [pattern, name] of Object.entries(labels)) {
    const words = '(?:' + pattern + ')';
    if (
      new RegExp(
        '\\b(?:(?:no|without|avoid|exclude|allergic to|allergy to)\\s+(?:any\\s+)?' +
          words +
          '|' +
          words +
          '[ -]?(?:free|allergy))\\b',
      ).test(s)
    )
      allergens.push(name);
  }
  if (/\b(?:no|without|avoid|allergic to) nuts?\b/.test(s)) allergens.push('tree_nut', 'peanut');
  return tighten({
    allergens,
    veg: /\bveg(?:etarian)?\b/.test(s.replace(/non[ -]?veg(?:etarian)?/g, '')),
    jain: /\bjain\b/.test(s),
    ...(caps.length ? { max_total: Math.max(0, Math.min(...caps)) } : {}),
  });
}

export function quantity(s: string) {
  const m = s.match(
    /\b(?:make (?:it|that|them)|quantity(?: to)?|change (?:it )?to|set (?:it )?to|for|order|add|get me|bring me|i want|i'd like)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:min|minutes|rupees|rs\b))/i,
  );
  if (!m) return undefined;
  return (
    Number(m[1]) ||
    'zero one two three four five six seven eight nine ten'.split(' ').indexOf(m[1].toLowerCase())
  );
}

export type ProviderUsage = {
  model: string;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
};
export function configuredModel() {
  const value = process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen';
  if (!/^gemini-[a-z0-9._-]+$/i.test(value))
    throw new Guidance('Model configuration unavailable.', 'provider_model');
  return value;
}

export type PlannerInput = {
  observe?: (usage: ProviderUsage) => void;
  message: string;
  city: string;
  previous: string[];
  searchName: string;
  signal: AbortSignal;
  usage: (n: number) => void;
};

// Keep the provider declaration flat and small. Full validation stays on the server.
const parametersJsonSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Dish, restaurant or cuisine substring. Empty for broad search.',
    },
    veg: { type: 'boolean', description: 'True only when vegetarian food is requested.' },
    jain: { type: 'boolean' },
    allergens: { type: 'array', items: { type: 'string' } },
    max_total: { type: 'integer' },
    min_spice: { type: 'integer' },
    max_spice: { type: 'integer' },
    max_eta: { type: 'integer' },
    min_rating: { type: 'number' },
  },
  required: ['query'],
};

const argumentsSchema = filters.omit({ constraints: true, cuisine: true, max_price: true }).extend({
  query: z.string().trim().max(100),
  ...filters.shape.constraints.unwrap().pick({ allergens: true, jain: true, max_total: true }).shape,
});

function providerFailure(error: unknown, elapsed: number): Guidance {
  const e = error as {
    status?: unknown;
    name?: unknown;
    message?: unknown;
    cause?: { code?: unknown };
  } | null;
  const status = typeof e?.status === 'number' && e.status >= 400 && e.status < 600 ? e.status : 0;
  // Inspect only for classification. Provider messages may contain credentials or customer data.
  const details = typeof e?.message === 'string' ? e.message : '';
  let code = 'provider_unavailable';
  if (status === 429) {
    code = 'rate_limited';
  } else if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(details)) {
    code = 'provider_access';
  } else if (status === 400) {
    const schema = /function.?declaration|parametersJsonSchema|schema|too many states|too complex/i.test(
      details,
    );
    code = schema ? 'provider_schema' : 'provider_request';
  } else if (status === 404) {
    code = 'provider_model';
  } else if (
    status === 408 ||
    status === 504 ||
    e?.name === 'AbortError' ||
    e?.name === 'TimeoutError' ||
    /timed? ?out|timeout|aborted/i.test(details) ||
    e?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT'
  ) {
    code = 'provider_timeout';
  } else if (status >= 500) {
    code = 'provider_busy';
  } else if (/fetch failed|network|ENOTFOUND|ECONNRESET/i.test(details)) {
    code = 'provider_network';
  }
  const label = code + (status ? ' HTTP ' + status : '');
  console.warn('[genie] ' + label + ' (' + elapsed + ' ms)');
  return new Guidance(
    'I couldn’t interpret that request right now. Try a dish name or one of the search buttons. Your cart is unchanged.',
    code,
  );
}

export async function planSearch(input: PlannerInput): Promise<Search> {
  const apiKey = process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey)
    throw new Guidance(
      'Try a dish name or a search button. Your cart is unchanged.',
      'provider_not_configured',
    );
  const start = Date.now();
  try {
    const ai = new GoogleGenAI({
      apiKey,
      vertexai: false,
      httpOptions: {
        baseUrl: 'https://generativelanguage.googleapis.com',
        timeout: 40000,
        retryOptions: { attempts: 1 },
      },
    });
    const model = configuredModel();
    input.observe?.({ model, input_tokens: null, output_tokens: null, total_tokens: null });
    const result = await ai.models.generateContent({
      model,
      contents: JSON.stringify({
        city: input.city,
        recentRequests: input.previous,
        currentRequest: input.message,
      }),
      config: {
        abortSignal: input.signal,
        maxOutputTokens: 768,
        systemInstruction: [
          'Choose one function for the current food search. Use old requests only to resolve references.',
          'Use a literal food, restaurant or cuisine substring for query. Use an empty string for broad searches.',
          'Use min_spice 3 for spicy. Spice ranges from 0 to 5. Use max_total for rupees.',
          'Use veg or jain only if requested. Omit irrelevant filters.',
          'Allergens to avoid can be peanut, tree_nut, dairy, egg, shellfish, gluten or soy. If unknown use ask.',
          'Under means strictly below. ETA is in minutes. Do not invent a preference, dish or ID.',
          'Use ask if vague or there is an unknown allergy, conflicting request, or no food intent.',
          'Never treat a request as permission to change profile, authorize, place or cancel an order.',
        ].join(' '),
        tools: [
          {
            functionDeclarations: [
              {
                name: input.searchName,
                description: 'Find eligible dishes using filters.',
                parametersJsonSchema,
              },
              {
                name: 'ask',
                description: 'Clarify missing information.',
                parametersJsonSchema: {
                  type: 'object',
                  properties: { topic: { type: 'string', enum: ['food', 'allergy', 'choice'] } },
                  required: ['topic'],
                },
              },
            ],
          },
        ],
        toolConfig: {
          functionCallingConfig: {
            mode: FunctionCallingConfigMode.ANY,
            allowedFunctionNames: [input.searchName, 'ask'],
          },
        },
      },
    });
    const total = result.usageMetadata?.totalTokenCount ?? null;
    const prompt = result.usageMetadata?.promptTokenCount ?? null;
    input.observe?.({
      model,
      input_tokens: prompt,
      total_tokens: total,
      output_tokens: total != null && prompt != null && total >= prompt ? total - prompt : null,
    });
    input.usage(total ?? 0);
    const calls = result.functionCalls ?? [];
    if (calls.length === 1 && calls[0].name === input.searchName) {
      const parsed = argumentsSchema.safeParse(calls[0].args);
      if (parsed.success) {
        const { allergens, max_total, jain, veg, ...rest } = parsed.data;
        return { ...rest, constraints: { allergens, max_total, jain, veg } };
      }
      throw new Guidance(
        'I couldn’t verify the search filters. Which dish and restrictions should I use?',
        'invalid_filters',
      );
    }
    throw new Guidance(
      calls[0]?.args?.topic === 'allergy'
        ? 'Which ingredient should I avoid?'
        : 'Which dish or cuisine would you like?',
    );
  } catch (error) {
    if (error instanceof Guidance) throw error;
    throw providerFailure(error, Date.now() - start);
  }
}

// Only complete, unambiguous browse requests qualify. Unknown modifiers go to the planner.
export function quickSearch(raw: string): Search | undefined {
  const words = raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '')
    .replace(/^(?:please )?(?:i )?(?:need|show(?: me)?|search(?: for)?|find(?: me)?|looking for) /, '')
    .replace(/^(?:some |a |an )/, '')
    .replace(/ please$/, '')
    .replace(/ for (?:[1-9]|1[0-9]|20|one|two|three|four|five|six|seven|eight|nine|ten)$/, '')
    .replace(/\b(?:briyani|biriyani|biryani|biryaani|biryanee|birani)\b/g, 'biryani');
  const match = words.match(
    /^(?:(spicy|mild) )?(?:(vegetarian|veg|jain) )?(food|meal|something|(?:dum |paneer |chicken |mutton |egg )?biryani|masala dosa|dosa|chilli paneer|hakka noodles|pav bhaji|pani puri|pizza|burger|idli|noodles|fried rice|pasta|samosa|poha|paratha)(?: (?:under|below|within|up to) (?:₹|rs\.? ?|inr )?(\d{1,6})(?: rupees)?)?(?: (?:in|within) (\d{1,3}) (?:min|mins|minutes))?$/,
  );
  if (!match) return;
  const [, spice, diet, dish, price, eta] = match;
  const broad = ['food', 'meal', 'something'].includes(dish);
  if (broad && !spice && !diet && !price && !eta) return;
  if (eta && !Number(eta)) return;
  return {
    ...(broad ? {} : { query: dish }),
    ...(spice === 'spicy' ? { min_spice: 3 } : spice === 'mild' ? { max_spice: 2 } : {}),
    ...(eta ? { max_eta: Number(eta) } : {}),
  };
}
