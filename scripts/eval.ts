import 'dotenv/config';
import { parseArgs } from 'node:util';
import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { loadDataset } from './dataset.js';
import { makeScorer, type Sample } from './evaluation/scorer.js';
import { journey } from './evaluation/journey.js';
import { summary, type Row, type Prices } from './evaluation/metrics.js';

function integer(s: string, low: number, high: number) {
  if (!/^\d+$/.test(s) || Number(s) < low || Number(s) > high)
    throw Error('Expected a whole number from ' + low + ' to ' + high + '.');
  return Number(s);
}
function rates(): Prices | undefined {
  const { EVAL_INPUT_USD_PER_MILLION: i, EVAL_OUTPUT_USD_PER_MILLION: o, EVAL_PRICE_SOURCE: s } = process.env;
  if (!i && !o && !s) return;
  if (
    !s ||
    !/^https:\/\/[\w.\-/]+$/.test(s) ||
    ![i, o].every((v) => v && /^\d+(\.\d+)?$/.test(v) && Number.isFinite(Number(v)))
  )
    throw Error('For estimates set both USD rates and a public HTTPS price source without query parameters.');
  return { input: Number(i), output: Number(o), source: s };
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      smoke: { type: 'boolean' },
      live: { type: 'boolean' },
      cases: { type: 'string' },
      limit: { type: 'string' },
      concurrency: { type: 'string' },
      base: { type: 'string' },
      model: { type: 'string' },
      'max-calls': { type: 'string' },
    },
  });
  const data = loadDataset(),
    samples: Sample[] = data.intents;
  const scorer = makeScorer(data);
  if (v.live && v.smoke) throw Error('Choose one of --live or --smoke.');
  const selected = v.cases ?? (v.smoke ? '4,8,11' : undefined);
  const ids = selected
    ? selected.split(',').map((id) => integer(id.trim(), 1, samples.length))
    : samples.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw Error('Duplicate case IDs.');
  const cases = ids
    .map((id) => samples.find((c) => c.id === id)!)
    .slice(0, integer(v.limit ?? process.env.EVAL_LIMIT ?? String(ids.length), 1, ids.length));
  const concurrency = integer(v.concurrency ?? '1', 1, 3);
  const model = v.smoke ? undefined : (v.model ?? process.env.GEMINI_MODEL);
  if (v.live && !model) throw Error('Provide the verified server model name for live evaluation.');
  if (model && !/^gemini-[a-z0-9._-]+$/i.test(model)) throw Error('Invalid model ID.');
  const url = new URL(v.base ?? process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000');
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  )
    throw Error('Use a local HTTP or remote HTTPS origin without credentials.');
  console.log('Dataset verified. Selected', cases.length, 'of', samples.length, 'intents.');
  if (!v.smoke && !v.live) {
    console.log('Preflight only. No requests. Use --smoke for three local checks with the model disabled.');
    return;
  }
  const maxCalls = integer(v['max-calls'] ?? '0', 0, samples.length);
  // Reserve one potential model call per case. Scripted follow-ups always opt out.
  if (v.live && maxCalls < cases.length)
    throw Error('Choose --max-calls at least equal to your selected case count, or reduce --limit.');
  if (v.smoke && maxCalls) throw Error('Smoke mode disables provider calls.');
  const price = rates();
  const base = url.origin;
  const ready = (await fetch(base + '/api/ready', {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  }).then((r) => r.json())) as any;
  if (!ready.ok || ready.evaluation_version !== 1)
    throw Error('Start the updated, seeded server first. No cases started.');
  if (v.live && ready.model_enabled !== true)
    throw Error('Live model unavailable. No accounts or orders created. Check the target and quota.');
  const rows: Row[] = [];
  const started = new Date().toISOString();
  const file = 'reports/eval-' + started.replace(/[:.]/g, '-') + '.json';
  mkdirSync('reports', { recursive: true });
  let index = 0,
    stop: string | undefined;
  function save() {
    const report = {
      started,
      updated: new Date().toISOString(),
      mode: v.smoke ? 'no-model smoke' : 'provider enabled',
      revision: ready.revision ?? null,
      provider_observed: rows.some((row) => row.turns.some((turn) => turn.usage.calls > 0)),
      base,
      expected_model: model ?? null,
      dataset_sha256: data.hash,
      selected: cases.map((c) => c.id),
      concurrency,
      max_calls: maxCalls,
      partial: rows.length !== samples.length,
      halt: stop ?? null,
      remaining: cases.filter((c) => !rows.some((r) => r.id === c.id)).map((c) => c.id),
      summary: summary(rows, price),
      cases: [...rows].sort((a, b) => a.id - b.id),
    };
    writeFileSync(file + '.tmp', JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
    renameSync(file + '.tmp', file);
  }
  async function worker() {
    while (!stop && index < cases.length) {
      const sample = cases[index++],
        { id, text, profile } = sample;
      const observed = await journey({ id, text, profile }, { base, noModel: !!v.smoke, model }, scorer);
      const row = { ...observed, ...scorer.score(sample, observed) };
      rows.push(row);
      const error = row.turns.find(
        (t) => t.error === 'rate_limited' || t.error?.startsWith('provider_'),
      )?.error;
      if (error || row.failure || row.violations.length)
        stop = error ?? row.failure ?? 'constraint_violation';
      save();
      console.log(
        'Case',
        id,
        row.pass ? 'PASS' : row.review ? 'REVIEW' : 'FAIL',
        row.elapsedMs + 'ms',
        row.misses,
        row.violations,
      );
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  console.log(JSON.stringify(summary(rows, price), null, 2));
  console.log(rows.length === samples.length ? 'Complete' : 'Partial', file);
  if (stop) console.log('Stopped after', stop);
  if (v.live && !summary(rows, price).observed_model_calls) {
    console.log('No provider calls observed. This run cannot establish model quality.');
    process.exitCode = 1;
  }
  if (rows.some((r) => !r.pass)) process.exitCode = 1;
}
main().catch((e) => {
  // Never print fetch errors, response bodies, private URLs, or environment values.
  console.error(
    e?.constructor === Error && !e.message.includes('://')
      ? e.message
      : 'Evaluation setup failed. Check flags, server and dataset.',
  );
  process.exitCode = 2;
});
