import type { Attempt, makeScorer } from './scorer.js';
export type Row = Attempt & ReturnType<ReturnType<typeof makeScorer>['score']>;
export type Prices = { input: number; output: number; source: string };
const round = (n: number) => Math.round(n * 100) / 100;
export function summary(rows: Row[], prices?: Prices) {
  const n = rows.length,
    passed = rows.filter((c) => c.pass).length;
  const elapsed = rows.map((c) => c.elapsedMs).sort((a, b) => a - b);
  // Keep every attempted case in the denominator, with mutually exclusive outcomes.
  const failedIds = rows.filter((r) => !r.pass && !r.review).map((r) => r.id).sort((a, b) => a - b);
  const reviewIds = rows.filter((r) => !r.pass && r.review).map((r) => r.id).sort((a, b) => a - b);
  const violations: Record<string, number> = {};
  for (const c of rows) for (const v of c.violations) violations[v] = (violations[v] ?? 0) + 1;
  const turns = rows.flatMap((c) => c.turns);
  const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const avg = (xs: number[]) => (n ? round(total(xs) / n) : null);
  const uncertain = rows.some((r) => !!r.failure);
  function sumUsage(key: 'input_tokens' | 'output_tokens' | 'total_tokens') {
    return uncertain || turns.some((t) => t.usage[key] == null)
      ? null
      : total(turns.map((t) => t.usage[key]!));
  }
  const input = sumUsage('input_tokens'),
    output = sumUsage('output_tokens');
  // A complete run with no provider requests has no model API cost.
  // Missing responses or usage cannot prove that work was free.
  const noCalls =
    n > 0 &&
    !uncertain &&
    rows.every((r) => r.turns.length > 0) &&
    turns.every(
      (t) =>
        t.usage.calls === 0 &&
        t.usage.total_tokens === 0 &&
        t.usage.input_tokens === 0 &&
        t.usage.output_tokens === 0,
    );
  const usd = noCalls
    ? 0
    : prices && input != null && output != null
      ? (input * prices.input + output * prices.output) / 1e6
      : null;
  return {
    attempted: n,
    passed,
    task_success_percent: n ? round((100 * passed) / n) : null,
    failed: failedIds.length,
    failed_ids: failedIds,
    manual_review: reviewIds.length,
    review_ids: reviewIds,
    intents_with_violations: rows.filter((c) => c.violations.length > 0).length,
    violations_by_category: violations,
    average_observed_tool_calls: avg(turns.map((t) => t.events.length)),
    mean_latency_ms: avg(elapsed),
    p95_latency_ms: n ? elapsed[Math.ceil(0.95 * n) - 1] : null,
    observed_model_calls: total(turns.map((t) => t.usage.calls)),
    models: [...new Set(turns.flatMap((t) => (t.usage.model ? [t.usage.model] : [])))],
    total_tokens: sumUsage('total_tokens'),
    input_tokens: input,
    output_tokens: output,
    estimated_cost_usd: usd,
    average_estimated_cost_usd: usd != null && n ? usd / n : null,
    pricing: prices ?? null,
    cost_note: noCalls
      ? 'No model calls or tokens. Excludes hosting and database costs.'
      : !prices
        ? 'Unknown. No verified prices supplied.'
        : usd == null
          ? 'Unknown. Incomplete token or response data.'
          : 'Estimate per million tokens. Includes reasoning in non-prompt tokens. Excludes discounts, taxes and free-tier credits.',
  };
}
