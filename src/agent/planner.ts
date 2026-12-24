import { geminiBudget, googleKey, modelAvailable } from './provider-budget.js';
import { isDosaQuery, normalizeFood } from '../food-query.js';
import { enabled, sarvam, SarvamError } from '../sarvam/client.js';
import { GoogleGenAI, FunctionCallingConfigMode } from '@google/genai';
import { z } from 'zod';
import { normalizeAllergens, supportedAllergens, tighten, type Limits } from '../rules.js';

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

// A list can follow "without", or an ingredient can precede "free".
// Keep other clauses (diet, budget, action) in the searchable subject.
const noun = String.raw`(?:tree[ -]?nuts?|ground[ -]?nuts?|[a-z]+)`;
const prefix = String.raw`(?:(?:i am |i['’]m )?(?:allergic to|allergy to|allergies to|without|no|avoid|exclude) (?:any )?)`;
const joiner = String.raw`(?:\s*(?:,|&|\/)\s*(?:and |or )?|\s+(?:and|or) )`;
const nextClause = String.raw`(?!(?:i|veg|vegetarian|jain|no|without|avoid|exclude|under|below|within|in|with|spicy|please|make|show|find|add|order)\b)`;
const exclusionClause = new RegExp(
  '\\b(?:' +
    prefix +
    '(' +
    noun +
    '(?:' +
    joiner +
    nextClause +
    noun +
    ')*)|(' +
    noun +
    ')[ -](?:free|allergy))\\b',
  'gi',
);
export function parseExclusions(text: string) {
  const names: string[] = [];
  let unknown = false;
  const subject = text.replace(exclusionClause, (clause, list, single) => {
    if (/^without ordering$/i.test(clause)) return clause;
    const items: string[] = (list ?? single).split(/\s*(?:,|&|\/|\band\b|\bor\b)\s*/i).filter(Boolean);
    for (const item of items) {
      if (supportedAllergens([item])) names.push(item);
      else unknown = true;
    }
    return ' ';
  });
  return { subject, allergens: normalizeAllergens(names), unknown };
}

export function explicitLimits(message: string): Limits {
  const s = message.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1');
  const caps = [
    ...s.matchAll(
      /\b(under|below|less than|up to|at most|within|budget(?: of)?|max(?:imum)?)\s*(?:₹|rs\.?|inr)?\s*(\d+)(?!\d|\s*(?:min|minutes|mins|hours)\b)/g,
    ),
  ].map((m) => Number(m[2]) - (/^(under|below|less than)$/.test(m[1]) ? 1 : 0));
  const { allergens } = parseExclusions(s);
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
  const value = process.env.GEMINI_MODEL?.trim() || '';
  if (!/^gemini-[a-z0-9._-]+$/i.test(value))
    throw new Guidance('Model configuration unavailable.', 'provider_model');
  return value;
}

export type PlannerInput = {
  backupUser?: string;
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
      description: 'Dish words, full restaurant name or cuisine category. Empty for broad search.',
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

const policy = [
  'Choose one function for the current food search. Use old requests only to resolve references.',
  'Keep all requested dish words, including the protein, in query. For a venue or cuisine use its full name. Use an empty string for broad searches.',
  'Use min_spice 3 for spicy. Spice ranges from 0 to 5. Use max_total for rupees.',
  'Use veg or jain only if requested. Omit irrelevant filters.',
  'Allergens to avoid can be peanut, tree_nut, dairy, egg, shellfish, gluten or soy. If unknown use ask.',
  'Under means strictly below. ETA is in minutes. Do not invent a preference, dish or ID.',
  'Use ask if vague or there is an unknown allergy, conflicting request, or no food intent.',
  'Never treat a request as permission to change profile, authorize, place or cancel an order.',
].join(' ');
function decode(calls: Array<{ name?: string; args?: any }>, searchName: string): Search {
  if (calls.length === 1 && calls[0].name === searchName) {
    const parsed = argumentsSchema.safeParse(calls[0].args);
    if (parsed.success) {
      const { allergens, max_total, jain, veg, ...rest } = parsed.data;
      return {
        ...rest,
        ...(veg !== undefined ? { veg } : {}),
        constraints: { allergens, max_total, jain, veg },
      };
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
}

async function backup(input: PlannerInput, user: string): Promise<Search> {
  const model = 'sarvam-105b';
  const payload = {
    model,
    reasoning_effort: 'none',
    max_tokens: 320,
    messages: [
      {
        role: 'system',
        content: policy + ' Understand Hindi and Hinglish. Return English dish filters only.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          city: input.city,
          recentRequests: input.previous,
          currentRequest: input.message,
        }),
      },
    ],
    tools: [
      {
        type: 'function',
        function: {
          name: input.searchName,
          description: 'Find eligible dishes.',
          parameters: parametersJsonSchema,
        },
      },
      {
        type: 'function',
        function: {
          name: 'ask',
          description: 'Clarify the request.',
          parameters: {
            type: 'object',
            properties: { topic: { type: 'string', enum: ['allergy', 'food', 'choice'] } },
            required: ['topic'],
          },
        },
      },
    ],
    tool_choice: 'required',
  };
  try {
    const result = z
      .object({
        choices: z
          .array(
            z.object({
              message: z.object({
                tool_calls: z
                  .array(
                    z.object({
                      type: z.literal('function'),
                      function: z.object({ name: z.string(), arguments: z.string() }),
                    }),
                  )
                  .length(1),
              }),
            }),
          )
          .length(1),
        usage: z
          .object({ total_tokens: z.number(), prompt_tokens: z.number(), completion_tokens: z.number() })
          .optional(),
      })
      .parse(
        await sarvam(user, '/v2/chat/completions', payload, input.signal, () =>
          input.observe?.({ model, input_tokens: null, output_tokens: null, total_tokens: null }),
        ),
      );
    if (result.usage) {
      const { prompt_tokens, completion_tokens, total_tokens } = result.usage;
      input.observe?.({
        model,
        input_tokens: prompt_tokens,
        output_tokens: completion_tokens,
        total_tokens,
      });
      input.usage(total_tokens);
    }
    const call = result.choices[0].message.tool_calls[0].function;
    return decode([{ name: call.name, args: JSON.parse(call.arguments) }], input.searchName);
  } catch (err) {
    if (err instanceof Guidance) throw err;
    throw new Guidance(
      'Search is temporarily unavailable. Please try a dish name.',
      err instanceof SarvamError ? err.code : 'invalid_filters',
    );
  }
}

export async function planSearch(input: PlannerInput): Promise<Search> {
  const user = input.backupUser;
  if (!user || !enabled('backup')) return primary(input);
  try {
    return await primary({ ...input, signal: AbortSignal.any([input.signal, AbortSignal.timeout(18000)]) });
  } catch (e) {
    if (
      input.signal.aborted ||
      !(e instanceof Guidance) ||
      !['provider_timeout', 'provider_busy', 'provider_network', 'rate_limited'].includes(e.code)
    )
      throw e;
    return backup(input, user);
  }
}

async function primary(input: PlannerInput): Promise<Search> {
  const apiKey = googleKey();
  if (!apiKey || !modelAvailable())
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
        timeout: 14000,
        retryOptions: { attempts: 1 },
      },
    });
    const model = configuredModel();
    if (!geminiBudget.take()) throw new Guidance('Model allowance reached. Try a dish name.', 'rate_limited');
    input.observe?.({ model, input_tokens: null, output_tokens: null, total_tokens: null });
    const result = await ai.models.generateContent({
      model,
      contents: JSON.stringify({
        city: input.city,
        recentRequests: input.previous,
        currentRequest: input.message,
      }),
      config: {
        abortSignal: AbortSignal.any([input.signal, AbortSignal.timeout(14000)]),
        maxOutputTokens: 768,
        systemInstruction: policy,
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
    return decode(result.functionCalls ?? [], input.searchName);
  } catch (error) {
    if (error instanceof Guidance) throw error;
    throw providerFailure(error, Date.now() - start);
  }
}

// Only complete, unambiguous browse requests qualify. Unknown modifiers go to the planner.
export function quickSearch(raw: string): Search | undefined {
  const words = normalizeFood(raw)
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '')
    .replace(/^(?:please )?(?:i )?(?:need|show(?: me)?|search(?: for)?|find(?: me)?|looking for) /, '')
    .replace(/^(?:some |a |an )/, '')
    .replace(/ please$/, '')
    .replace(/ for (?:[1-9]|1[0-9]|20|one|two|three|four|five|six|seven|eight|nine|ten)$/, '');
  // Short catalogue requests can use the authenticated search tool directly.
  const category = words
    .replace(/^what (?:do )?you have(?: in| for)? /, '')
    .replace(/ (?:dishes|options|cuisine)$/, '')
    .replace(/(?<!street) food$/, '');
  const cuisine =
    /^(?:(non[ -]?veg(?:etarian)?|veg(?:etarian)?) )?(chinese|south indian|north indian|desserts?|street food|seafood|healthy)$/.exec(
      category,
    );
  if (cuisine)
    return {
      cuisine: cuisine[2] === 'dessert' ? 'desserts' : cuisine[2],
      ...(cuisine[1] ? { veg: !cuisine[1].startsWith('non') } : {}),
    };
  if (/^non[ -]?veg(?:etarian)?$/.test(category)) return { veg: false };
  const match = words.match(
    /^(?:(spicy|mild) )?(?:(vegetarian|veg|jain) )?(food|meal|something|(?:hyderabadi )?(?:paneer |chicken |mutton |egg )?(?:dum )?biryani|(?:chicken |paneer )?malai tikka|(?:butter |chettinad |kung pao )?chicken|chicken kathi roll|paneer|rice|(?:prawn|shrimp|chicken|fish) curry|(?:egg |schezwan )?fried rice|(?:lemon |jeera )rice|rasmalai|(?:[a-z]+ ){0,3}dosa|chilli paneer|hakka noodles|pav bhaji|pani puri|chole bhature|pizza|burger|idli|noodles|pasta|samosa|poha|paratha)(?: (?:under|below|within|up to) (?:₹|rs\.? ?|inr )?(\d{1,6})(?: rupees)?)?(?: (?:in|within) (\d{1,3}) (?:min|mins|minutes))?$/,
  );
  if (!match) return;
  const [, spice, diet, dish, price, eta] = match;
  if (dish.endsWith('dosa') && !isDosaQuery(dish)) return;
  const broad = ['food', 'meal', 'something'].includes(dish);
  if (broad && !spice && !diet && !price && !eta) return;
  if (eta && !Number(eta)) return;
  return {
    ...(broad ? {} : { query: dish }),
    ...(spice === 'spicy' ? { min_spice: 3 } : spice === 'mild' ? { max_spice: 2 } : {}),
    ...(eta ? { max_eta: Number(eta) } : {}),
  };
}

// Combine supported modifiers only when every remaining word describes a known
// dish, meal or cuisine. Return options for selection, even for "order ...".
export function filteredBrowse(raw: string): Search | undefined {
  const text = normalizeFood(raw)
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/[.!?]+$/, '');
  const constraints = explicitLimits(text);
  let eta: number | undefined;
  let invalid = false;
  const subject = parseExclusions(text)
    .subject.replace(
      /^(?:please )?(?:order|add|bring me|get me|i want|find(?: me)?|show(?: me)?|suggest|recommend)\s+/,
      '',
    )
    .replace(/^(?:an? |some )/, '')
    .replace(
      /\b(?:that )?(?:arrives? |delivered )?(?:in|within) (\d{1,3}) (?:min|mins|minutes)\b/g,
      (_, value) => {
        if (!Number(value) || eta != null) invalid = true;
        eta = Number(value);
        return ' ';
      },
    )
    .replace(
      /\b(?:under|below|less than|within|up to|at most) *(?:₹|rs\.?|inr)? *\d{1,6}(?: rupees)?\b/g,
      (price) => (explicitLimits(price).max_total != null ? ' ' : price),
    )
    .replace(/\b(?:i am |i['’]m )(?:vegetarian|veg|jain)\b/g, ' ')
    .replace(/\bsomething (spicy|mild)\b/, '$1 food')
    .replace(/\b(?:breakfast|lunch|dinner|supper)\b/g, 'meal')
    .replace(/[,\s]+/g, ' ')
    .trim();
  if (invalid) return;
  const constrained = eta != null || constraints.max_total != null || constraints.allergens?.length;
  if (!constrained) return;
  const search = /^(?:food|meal|something)$/.test(subject) ? {} : quickSearch(subject);
  if (!search) return;
  return filters.safeParse({ ...search, constraints, ...(eta != null ? { max_eta: eta } : {}) }).data;
}
