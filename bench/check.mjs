// Compares bench/results/*.json with bench/budgets.json and with the previous round's results.
// Usage: node bench/check.mjs [round]   — with a round, results are also saved to qa/reports/<round>/bench-results.json
// Exit code 1 if any budget fails (regressions > 10% vs previous are flagged but do not fail).
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const round = process.argv[2];
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const results = ['core', 'app'].flatMap((n) => {
  const f = join(ROOT, `bench/results/${n}.json`);
  return existsSync(f) ? read(f) : [];
});
const budgets = read(join(ROOT, 'bench/budgets.json')).budgets;

// Previous = most recently modified qa/reports/<other round>/bench-results.json
const reports = join(ROOT, 'qa/reports');
const prevFile = readdirSync(reports)
  .filter((d) => d !== round && existsSync(join(reports, d, 'bench-results.json')))
  .map((d) => join(reports, d, 'bench-results.json'))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
const prev = new Map(prevFile ? read(prevFile).map((r) => [r.id, r.value]) : []);

const fmt = (v) => (v == null ? '—' : Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(Math.abs(v) < 1 ? 3 : 2));
let failed = 0;
const rows = [];
for (const r of results) {
  const b = budgets[r.id];
  const limit = b?.max ?? b?.min;
  const ok = b == null ? null : b.max != null ? r.value <= b.max : r.value >= b.min;
  if (ok === false) failed++;
  const p = prev.get(r.id);
  const delta = p != null && p !== 0 ? (r.value - p) / p : null;
  const worse = delta != null && (r.better === 'lower' ? delta > 0.1 : delta < -0.1);
  rows.push(`| ${r.id} | ${fmt(r.value)} ${r.unit} | ${b ? `${b.max != null ? '≤' : '≥'} ${fmt(limit)}` : 'n/a'} | ${fmt(p)} | ${delta == null ? '—' : `${delta > 0 ? '+' : ''}${(delta * 100).toFixed(1)}%${worse ? ' REGRESSION' : ''}`} | ${ok == null ? '—' : ok ? 'ok' : 'FAIL'} |`);
}
const missing = Object.keys(budgets).filter((id) => !budgets[id].pending && !results.some((r) => r.id === id));
console.log(`| benchmark | value | budget | previous | delta | status |\n|---|---|---|---|---|---|\n${rows.join('\n')}`);
if (missing.length) console.log(`\nBudgets without a result: ${missing.join(', ')}`);
console.log(`\nprevious: ${prevFile ?? 'none'}; ${failed} budget failure(s)`);
if (round) {
  mkdirSync(join(reports, round), { recursive: true });
  writeFileSync(join(reports, round, 'bench-results.json'), JSON.stringify(results, null, 2));
}
process.exit(failed ? 1 : 0);
