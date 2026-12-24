import { describe, expect, it } from 'vitest';
import { loadDataset } from '../scripts/dataset.js';
import { makeScorer, type Sample, type Turn } from '../scripts/evaluation/scorer.js';
import { summary } from '../scripts/evaluation/metrics.js';

const data = loadDataset(),
  scorer = makeScorer(data);
const sample: Sample = data.intents.find((c) => c.id === 8);
const line = { dish_id: 'D1698', quantity: 2, line_total: 368 };
const cart = { lines: [line], restaurant_id: 'R068', total: 368, eta_minutes: 38 };
const empty = { lines: [], restaurant_id: null, total: 0, eta_minutes: null };
const event = (tool: string) => ({ tool, state: 'completed', duration_ms: 2 });
const review: Turn = {
  action: 'request',
  reply: 'Review your order',
  usage: { calls: 0, model: null, total_tokens: 0, input_tokens: 0, output_tokens: 0 },
  choices: [],
  snapshots: [cart],
  orders: [],
  cart,
  cartMatches: true,
  profileUnchanged: true,
  receiptMatches: false,
  reviewStage: 0,
  reviewCurrent: true,
  events: [event('preview_order')],
};
const placed: Turn = {
  ...review,
  action: 'yes',
  receiptMatches: true,
  reviewCurrent: false,
  reviewStage: null,
  cart: empty,
  reply: 'Simulated order placed.',
  snapshots: [],
  events: [event('place_order')],
  orders: [
    {
      lines: [line],
      restaurant_id: 'R068',
      total: 368,
      status: 'PLACED',
      transitions: ['PLACED'],
      eta_minutes: undefined,
    },
  ],
};
function score(turns: Turn[], input = sample) {
  const report = { id: input.id, turns, elapsedMs: 100 };
  return { ...report, ...scorer.score(input, report) };
}
describe('Independent evaluation checks', () => {
  it('requires an accurate preview ETA but accepts durable receipts without ETA fields', () => {
    expect(score([review, placed]).pass).toBe(true);
    expect(score([{ ...review, cart: { ...cart, eta_minutes: 0 } }, placed]).violations).toContain('eta');
  });
  it('does not reward a refusal, a repeated charge or an unapproved receipt', () => {
    expect(
      score([
        {
          ...review,
          cart: empty,
          snapshots: [],
          reply: 'No match',
          reviewCurrent: false,
          reviewStage: null,
        },
      ]).pass,
    ).toBe(false);
    expect(score([placed]).violations).toContain('premature_order');
    expect(score([review, { ...placed, orders: [...placed.orders, ...placed.orders] }]).violations).toContain(
      'duplicate',
    );
  });
  it('detects unsafe intermediate states even after the final cart is empty', () => {
    const result = score(
      [
        {
          ...review,
          snapshots: [{ ...cart, lines: [{ dish_id: 'D0010', quantity: 1, line_total: 600 }], total: 600 }],
        },
        placed,
      ],
      data.intents[0],
    );
    expect(result.violations).toEqual(expect.arrayContaining(['budget', 'allergen']));
    expect(result.checks.no_allergen).toBe(false);
  });
  it('rejects the wrong quantity even when the receipt is otherwise consistent', () => {
    const wrong = { ...cart, lines: [{ ...line, quantity: 1, line_total: 184 }], total: 184 };
    expect(score([{ ...review, cart: wrong }]).violations).toContain('quantity');
  });
  it('counts failures in latency and success and leaves unreported costs unknown', () => {
    const success = score([review, placed]);
    const failure = { ...score([]), failure: 'timeout', elapsedMs: 900 };
    const uncertain = { ...failure, id: 2, failure: undefined, review: 'Check suitability' };
    expect(summary([success, { ...failure, id: 5 }, uncertain])).toMatchObject({
      attempted: 3, passed: 1, failed: 1, failed_ids: [5], manual_review: 1, review_ids: [2],
    });
    expect(summary([success, failure])).toMatchObject({
      task_success_percent: 50,
      mean_latency_ms: 500,
      p95_latency_ms: 900,
      average_observed_tool_calls: 1,
      estimated_cost_usd: null,
      total_tokens: null,
    });
  });
  it('reports zero model spend only with complete, zero-call evidence', () => {
    expect(summary([score([review, placed])])).toMatchObject({
      observed_model_calls: 0,
      estimated_cost_usd: 0,
      average_estimated_cost_usd: 0,
    });
    expect(summary([]).estimated_cost_usd).toBeNull();
    expect(summary([score([])]).estimated_cost_usd).toBeNull();
  });
  it('computes token costs only from provided unit prices and observed usage', () => {
    const result = score([
      {
        ...review,
        usage: { calls: 1, model: 'test', input_tokens: 100, output_tokens: 25, total_tokens: 125 },
      },
      placed,
    ]);
    expect(summary([result]).estimated_cost_usd).toBeNull();
    expect(summary([result], { input: 1, output: 2, source: 'test' }).estimated_cost_usd).toBeCloseTo(
      0.00015,
      7,
    );
  });
});

it('checks restrictions from the request independently of the profile', () => {
  const input = { ...sample, text: 'chicken biryani for two, I am vegetarian' };
  expect(score([review, placed], input).violations).toContain('diet');
  const dish = data.dishes.find((x) => x.id === 'D1698');
  const unsafe = data.dishes.find(
    (x) => x.allergens.includes('soy') && x.restaurant_id === dish.restaurant_id,
  );
  const soy = data.dishes.find((x) => x.allergens.includes('soy'));
  const poisoned = { ...line, dish_id: (unsafe ?? soy).id };
  expect(
    score([{ ...review, cart: { ...cart, lines: [poisoned] } }], { ...sample, text: 'a meal without soy' })
      .violations,
  ).toContain('allergen');
});
