// Compares bench/results/*.json with bench/budgets.json and with the previous round's results.
// Usage: node bench/check.mjs [round]   — with a round, results are also saved to qa/reports/<round>/bench-results.json
// Exit code 1 if any budget fails (regressions > 10% vs previous are flagged but do not fail). A result within 3% of
// its budget (above 97% of a max, below 103% of a min) passes with a "near budget" warning (perf T-B F-3), so a
// shortage shows one round before it fails.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmt } from './common.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const round = process.argv[2];
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const results = ['core', 'app', 'postflop', 'drillPreflop', 'drillPreflopLevels', 'tourneyRun', 'tourneyRunApp', 'fgsPool'].flatMap((n) => {
  const f = join(ROOT, `bench/results/${n}.json`);
  return existsSync(f) ? read(f) : [];
});
const budgets = read(join(ROOT, 'bench/budgets.json')).budgets;

// Previous = BENCH_PREV=<round> if set, else the most recently modified qa/reports/<other round>/bench-results.json.
// A fresh checkout gives every report the same mtime, so ties fall back to the greatest round name
// (B-1-simplify > B-1-fix > B-1); set BENCH_PREV when that is not the round to compare with.
const reports = join(ROOT, 'qa/reports');
const prevFile = process.env.BENCH_PREV
  ? join(reports, process.env.BENCH_PREV, 'bench-results.json')
  : readdirSync(reports)
    .filter((d) => d !== round && existsSync(join(reports, d, 'bench-results.json')))
    .map((d) => ({ d, f: join(reports, d, 'bench-results.json') }))
    // Compare round names, not paths: with the '/bench-results.json' suffix 'B-2/…' sorts above 'B-2-fix/…'.
    .sort((a, b) => statSync(b.f).mtimeMs - statSync(a.f).mtimeMs || (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))[0]?.f;
if (prevFile && !existsSync(prevFile)) throw new Error(`BENCH_PREV: ${prevFile} not found`);
const prev = new Map(prevFile ? read(prevFile).map((r) => [r.id, r.value]) : []);

// Host noise (B-58 perf F-8 / P3-1b perf F-6): the controls use no project code, so their slowdown vs the previous round
// is the host's. A timing REGRESSION is tagged "(host?)" when the regression does not exceed the worst control
// slowdown + 10% — confirm those with an interleaved origin/main A/B before acting on them.
const ctrlSlow = Math.max(0, ...['host.cpu.control', 'host.alloc.control'].map((id) => {
  const v = results.find((r) => r.id === id)?.value;
  const p = prev.get(id);
  return v != null && p ? v / p - 1 : 0;
}));
const isTiming = (r) => r.unit === 'ms' || r.unit === 'ops/s';

let failed = 0;
const rows = [];
const near = [];
const NEAR = 0.97;
for (const r of results) {
  const b = budgets[r.id];
  const limit = b?.max ?? b?.min;
  const ok = b == null ? null : b.max != null ? r.value <= b.max : r.value >= b.min;
  if (ok === false) failed++;
  const isNear = ok === true && (b.max != null ? r.value > NEAR * b.max : r.value < b.min / NEAR);
  if (isNear) near.push(`${r.id} (${((100 * r.value) / limit).toFixed(1)}% of ${fmt(limit)})`);
  const p = prev.get(r.id);
  const delta = p != null && p !== 0 ? (r.value - p) / p : null;
  const worse = !r.id.startsWith('host.') && delta != null && (r.better === 'lower' ? delta > 0.1 : delta < -0.1);
  const slow = delta == null ? 0 : r.better === 'lower' ? delta : 1 / (1 + delta) - 1;
  const host = worse && isTiming(r) && ctrlSlow > 0.1 && slow <= ctrlSlow + 0.1;
  rows.push(`| ${r.id} | ${fmt(r.value)} ${r.unit} | ${b ? `${b.max != null ? '≤' : '≥'} ${fmt(limit)}` : 'n/a'} | ${fmt(p)} | ${delta == null ? '—' : `${delta > 0 ? '+' : ''}${(delta * 100).toFixed(1)}%${worse ? (host ? ' REGRESSION (host?)' : ' REGRESSION') : ''}`} | ${ok == null ? '—' : ok ? (isNear ? 'ok (near budget)' : 'ok') : 'FAIL'} |`);
}
const missing = Object.keys(budgets).filter((id) => !budgets[id].pending && !results.some((r) => r.id === id));
console.log(`| benchmark | value | budget | previous | delta | status |\n|---|---|---|---|---|---|\n${rows.join('\n')}`);
if (missing.length) console.log(`\nBudgets without a result: ${missing.join(', ')}`);
if (near.length) console.log(`\nWARNING near budget (> ${Math.round(NEAR * 100)}%): ${near.join(', ')}`);
const load = ['host.loadavg.core', 'host.loadavg.app'].map((id) => results.find((r) => r.id === id)).filter(Boolean);
console.log(`\nhost: worst control slowdown vs previous ${ctrlSlow > 0 ? `+${(ctrlSlow * 100).toFixed(1)}%` : 'none'}; ${load.map((r) => `${r.id} ${fmt(r.value)}`).join(', ') || 'no load average recorded'}`);
console.log(`\nprevious: ${prevFile ?? 'none'}; ${failed} budget failure(s)`);
if (round) {
  mkdirSync(join(reports, round), { recursive: true });
  writeFileSync(join(reports, round, 'bench-results.json'), JSON.stringify(results, null, 2));
}
process.exit(failed ? 1 : 0);
