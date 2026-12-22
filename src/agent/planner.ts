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

export type PlannerInput = {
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
  let text = 'Gemini could not complete this search.';
  if (status === 429) {
    code = 'rate_limited';
    text = 'Gemini reached a rate or quota limit. Try again later.';
  } else if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(details)) {
    code = 'provider_access';
    text = 'Gemini denied access. Check the project and API key settings.';
  } else if (status === 400) {
    const schema = /function.?declaration|parametersJsonSchema|schema|too many states|too complex/i.test(
      details,
    );
    code = schema ? 'provider_schema' : 'provider_request';
    text = schema ? 'Gemini rejected the tool definition.' : 'Gemini rejected the request.';
  } else if (status === 404) {
    code = 'provider_model';
    text = 'Gemini could not find the configured model or endpoint.';
  } else if (
    status === 408 ||
    status === 504 ||
    e?.name === 'AbortError' ||
    e?.name === 'TimeoutError' ||
    /timed? ?out|timeout|aborted/i.test(details) ||
    e?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT'
  ) {
    code = 'provider_timeout';
    text = 'Gemini timed out.';
  } else if (status >= 500) {
    code = 'provider_busy';
    text = 'Gemini is temporarily unavailable.';
  } else if (/fetch failed|network|ENOTFOUND|ECONNRESET/i.test(details)) {
    code = 'provider_network';
    text = 'The server could not connect to Gemini.';
  }
  const label = code + (status ? ' HTTP ' + status : '');
  console.warn('[genie] ' + label + ' (' + elapsed + ' ms)');
  return new Guidance(text + ' [' + label + ']', code);
}

export async function planSearch(input: PlannerInput): Promise<Search> {
  const apiKey = process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey)
    throw new Guidance(
      'Search needs a server-side Gemini key. Your cart is still available.',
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
    const result = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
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
    input.usage(result.usageMetadata?.totalTokenCount ?? 0);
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
