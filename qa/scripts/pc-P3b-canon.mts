// poker-critic P3-1b: a 6/7/8-max opener served from the 9-max ring file (through preflopService, as the worker does)
// vs a DIRECT n-max solve (no canonicalization) at the build target; labels / equities after the remap.
// Usage: npx vite-node qa/scripts/pc-P3b-canon.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_SEAT_NODES, PreflopGame, PreflopNodeSolution, solvePreflopOpener } from '../../src/lib/preflop';
import { PREFLOP_BUILD_CAP, PREFLOP_BUILD_TARGET } from '../../src/lib/preflopGridBuild';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { preflopEquities, preflopReport } from '../../src/lib/preflopStudy';
import { positionLabels, RARE_NODE } from '../../src/lib/chips';
import { rangeWeight } from '../../src/lib/hands';

const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: console.warn });
const BB = { type: 'bb' as const, amount: 1 }, NONE = { type: 'none' as const, amount: 0 };
const cases: [PreflopGame, number][] = [
  [{ n: 6, stackBb: 30, ante: BB, openBb: 2.2 }, 0], [{ n: 6, stackBb: 30, ante: BB, openBb: 2.2 }, 2],
  [{ n: 6, stackBb: 60, ante: NONE, openBb: 2.5 }, 1], [{ n: 7, stackBb: 20, ante: BB, openBb: 2 }, 0],
  [{ n: 8, stackBb: 40, ante: NONE, openBb: 2 }, 5], [{ n: 6, stackBb: 15, ante: BB, openBb: 2 }, 4],
];
const cmp = (a: PreflopNodeSolution | null, b: PreflopNodeSolution | null, minF: number) => {
  if (!a || !b) return { df: a === b ? 0 : NaN, dev: 0, where: a === b ? '' : 'presence differs' };
  if (a.actions.join() !== b.actions.join()) return { df: NaN, dev: NaN, where: `actions ${a.actions} vs ${b.actions}` };
  let df = 0, dev = 0, where = '';
  for (let i = 0; i < a.actions.length; i++) for (let h = 0; h < 169; h++) {
    const d = Math.abs(a.freq[i][h] - b.freq[i][h]);
    if (d > df) { df = d; where = `${HAND_CLASSES[h].label} ${a.actions[i]}`; }
    if (b.freq[i][h] >= minF) dev = Math.max(dev, Math.abs(a.ev[i][h] - b.ev[i][h]));
  }
  return { df, dev, where };
};
for (const [g, k] of cases) {
  const s = await svc.get(g, k);
  const f = solvePreflopOpener(m, g, k, { target: PREFLOP_BUILD_TARGET, maxIterations: PREFLOP_BUILD_CAP });
  const L = positionLabels(g.n);
  const labelsOk = s.labels.join() === L.join() && s.k === k && s.n === g.n && s.vsRaise.length === g.n;
  let worstF = 0, worstEv = 0, notes: string[] = [];
  const o = cmp(s.open, f.open, 0.05); worstF = Math.max(worstF, o.df); worstEv = Math.max(worstEv, o.dev); notes.push(`open ${o.df.toFixed(4)}/${o.dev.toFixed(3)} ${o.where}`);
  for (let j = k + 1; j < g.n; j++) for (const key of ['vsRaise', 'vsJam'] as const) {
    // only Study-visible nodes (opener frequency ≥ RARE_NODE in BOTH answers); hidden ones counted
    const a = s.open.actions.indexOf(key === 'vsJam' ? 'allin' : 'raise');
    const fs = rangeWeight(s.open.freq[a]), ff = rangeWeight(f.open.freq[a]);
    if (fs < RARE_NODE || ff < RARE_NODE) { if ((fs < RARE_NODE) !== (ff < RARE_NODE)) notes.push(`${key}[${L[j]}] rare in one only (grid ${(fs * 100).toFixed(3)}% fresh ${(ff * 100).toFixed(3)}%)`); continue; }
    const c = cmp(s[key][j], f[key][j], 0.05);
    if (!Number.isNaN(c.df)) { worstF = Math.max(worstF, c.df); }
    if (c.df > 0.006 || c.dev > 0.05) notes.push(`${key}[${L[j]}] ${c.df.toFixed(4)}/${c.dev.toFixed(3)} ${c.where}`);
    worstEv = Math.max(worstEv, c.dev);
  }
  // equities: served (remapped) vs computed on the direct solve
  const eq = preflopEquities(m, f);
  let deq = 0;
  for (let j = k + 1; j < g.n; j++) for (const kind of ['vsRaise', 'vsJam'] as const) {
    const a = s.equities[kind][j], b = eq[kind][j];
    if (a && b) for (let h = 0; h < 169; h++) if (Number.isFinite(a[h]) && Number.isFinite(b[h])) deq = Math.max(deq, Math.abs(a[h] - b[h]));
  }
  const rep = preflopReport(s, { kind: 'vsRaise', hero: g.n - 1, opener: k }, s.equities);
  console.log(`${g.n}max ${g.ante.type} ${g.stackBb}bb o${g.openBb} k=${k} (${L[k]}): source ${s.source}, labels ok ${labelsOk} [${s.labels.join(',')}], title opener ${rep.labels[rep.node.opener]}; max|Δfreq| ${worstF.toFixed(4)}, max|ΔEV| (freq≥5%) ${worstEv.toFixed(3)}bb, max|Δequity| ${deq.toFixed(4)}; ${notes.join(' ; ')}`);
}
