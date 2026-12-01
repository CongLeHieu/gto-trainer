// Helpers shared by the benchmark scripts (bench/harness.ts, bench/app.bench.mjs, bench/check.mjs).

/** Number formatting for tables / logs: thousands separators from 100 up, 3 decimals below 1, else 2. */
export const fmt = (v) => (v == null ? '—' : Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(Math.abs(v) < 1 ? 3 : 2));

/** Median of a list of numbers (upper median for even lengths). */
export const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** A results list plus `record(r)`, which appends a result ({ id, value, unit, better, note? }) and logs it. */
export function createRecorder() {
  const results = [];
  const record = (r) => {
    results.push(r);
    console.log(`${r.id.padEnd(44)} ${fmt(r.value).padStart(14)} ${r.unit}${r.note ? `  (${r.note})` : ''}`);
  };
  return { results, record };
}
