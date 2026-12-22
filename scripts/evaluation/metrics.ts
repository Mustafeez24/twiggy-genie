import type { Attempt, makeScorer } from './scorer.js';
export type Row = Attempt & ReturnType<ReturnType<typeof makeScorer>['score']>;
export type Prices = { input: number; output: number; source: string };
const round = (n: number) => Math.round(n * 100) / 100;
export function summary(rows: Row[], prices?: Prices) {
  const n = rows.length,
    passed = rows.filter((c) => c.pass).length;
  const elapsed = rows.map((c) => c.elapsedMs).sort((a, b) => a - b);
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
  const usd =
    prices && input != null && output != null
      ? (input * prices.input + output * prices.output) / 1e6
      : null;
  return {
    attempted: n,
    passed,
    task_success_percent: n ? round((100 * passed) / n) : null,
    manual_review: rows.filter((c) => c.review).length,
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
    cost_note: !prices
      ? 'Unknown. No verified prices supplied.'
      : usd == null
        ? 'Unknown. Incomplete token or response data.'
        : 'Estimate per million tokens. Includes reasoning in non-prompt tokens. Excludes discounts, taxes and free-tier credits.',
  };
}
