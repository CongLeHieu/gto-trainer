// poker-critic P3-1b: verify the dogfood P-1 fix (best-response continuations, PREFLOP_REACH_EPS = 0.005).
// For a published result (live solve or decoded grid), compares
//   - the opener's raise EV with the raise EV under best-response continuations (every vs 3-bet / vs responder jam row
//     of the opener replaced by the argmax of its published conditional EVs), and
//   - each responder's 3-bet EV with the 3-bet EV under best-response vs 4-bet rows,
// bucketed by the class's own frequency of that action. Rows below ε should be exact (≤ 1e-9); rows just above ε keep
// their own-reach average and may still be stale.
// Usage: npx vite-node qa/scripts/pc-P3b-p1.mts [live|grid|both]
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { evaluatePreflopProfile, PREFLOP_REACH_EPS, PREFLOP_SEAT_NODES, PreflopGame, PreflopOpenerResult, PreflopProfile, solvePreflopOpener } from '../../src/lib/preflop';
import { decodeOpener } from '../../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';

const m = shippedTieMatrix();
const mode = process.argv[2] ?? 'both';
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);

const toProfile = (r: PreflopOpenerResult): PreflopProfile => {
  const p = { open: r.open.freq.map((f) => Float64Array.from(f)) } as PreflopProfile;
  for (const key of PREFLOP_SEAT_NODES) p[key] = r[key].map((s) => (s ? s.freq.map((f) => Float64Array.from(f)) : null));
  return p;
};
const brRows = (s: { ev: Float64Array[]; freq: Float64Array[] }) => {
  const rows = s.freq.map(() => new Float64Array(169));
  for (let h = 0; h < 169; h++) {
    let b = 0;
    for (let a = 1; a < s.ev.length; a++) if (s.ev[a][h] > s.ev[b][h]) b = a;
    rows[b][h] = 1;
  }
  return rows;
};
const BUCKETS = [[0, PREFLOP_REACH_EPS], [PREFLOP_REACH_EPS, 0.02], [0.02, 0.1], [0.1, 0.5], [0.5, 1.01]];
const bname = (b: number[]) => `[${b[0]},${b[1] > 1 ? 1 : b[1]})`;

function audit(label: string, g: PreflopGame, k: number, r: PreflopOpenerResult) {
  const meta = { iterations: r.iterations, target: r.target };
  // opener: BR on every vs3bet / vsRJ row
  const pO = toProfile(r);
  for (let j = k + 1; j < g.n; j++) {
    if (r.vs3bet[j]) pO.vs3bet[j] = brRows(r.vs3bet[j]!);
    if (r.vsResponderJam[j]) pO.vsResponderJam[j] = brRows(r.vsResponderJam[j]!);
  }
  const rO = evaluatePreflopProfile(m, g, k, pO, null, meta);
  const ri = r.open.actions.indexOf('raise');
  const out: string[] = [];
  const stat = BUCKETS.map(() => ({ n: 0, max: 0, worst: '' }));
  for (let h = 0; h < 169; h++) {
    const f = r.open.freq[ri][h];
    const d = rO.open.ev[ri][h] - r.open.ev[ri][h];
    const b = BUCKETS.findIndex(([lo, hi]) => f >= lo && f < hi);
    const s = stat[b]; s.n++;
    if (Math.abs(d) > Math.abs(s.max)) { s.max = d; s.worst = `${HAND_CLASSES[h].label} f=${(f * 100).toFixed(2)}% shown ${r.open.ev[ri][h].toFixed(3)} BR ${rO.open.ev[ri][h].toFixed(3)}`; }
  }
  out.push(`${label} opener raise EV: BR − shown, by own raise freq: ` + stat.map((s, i) => `${bname(BUCKETS[i])} n=${s.n} max ${s.max.toFixed(4)}${s.worst ? ` (${s.worst})` : ''}`).join(' | '));
  // responders: BR on vs4bet rows; 3-bet EV per responder
  const pR = toProfile(r);
  for (let j = k + 1; j < g.n; j++) if (r.vs4bet[j]) pR.vs4bet[j] = brRows(r.vs4bet[j]!);
  const rR = evaluatePreflopProfile(m, g, k, pR, null, meta);
  const statR = BUCKETS.map(() => ({ n: 0, max: 0, worst: '' }));
  for (let j = k + 1; j < g.n; j++) {
    const v = r.vsRaise[j]; if (!v) continue;
    const ti = v.actions.indexOf('raise'); if (ti < 0) continue;
    for (let h = 0; h < 169; h++) {
      const f = v.freq[ti][h];
      const d = rR.vsRaise[j]!.ev[ti][h] - v.ev[ti][h];
      const b = BUCKETS.findIndex(([lo, hi]) => f >= lo && f < hi);
      const s = statR[b]; s.n++;
      if (Math.abs(d) > Math.abs(s.max)) { s.max = d; s.worst = `${r.labels[j]} ${HAND_CLASSES[h].label} f=${(f * 100).toFixed(2)}% shown ${v.ev[ti][h].toFixed(3)} BR ${rR.vsRaise[j]!.ev[ti][h].toFixed(3)}`; }
    }
  }
  out.push(`${label} responder 3-bet EV: BR − shown, by own 3-bet freq: ` + statR.map((s, i) => `${bname(BUCKETS[i])} n=${s.n} max ${s.max.toFixed(4)}${s.worst ? ` (${s.worst})` : ''}`).join(' | '));
  console.log(out.join('\n'));
}

const BB = { type: 'bb' as const, amount: 1 }, NONE = { type: 'none' as const, amount: 0 }, CL = { type: 'classic' as const, amount: 0.125 };
const LIVE: [string, PreflopGame, number][] = [
  ['live 8max bb1 25bb BTN', { n: 8, stackBb: 25, ante: BB, openBb: 2 }, 5],
  ['live 8max bb1 40bb CO', { n: 8, stackBb: 40, ante: BB, openBb: 2 }, 4],
  ['live 9max none 40bb UTG', { n: 9, stackBb: 40, ante: NONE, openBb: 2 }, 0],
  ['live 6max cl 60bb HJ', { n: 6, stackBb: 60, ante: CL, openBb: 2.2 }, 1],
  ['live 8max bb1 27bb BTN (off-grid)', { n: 8, stackBb: 27, ante: BB, openBb: 2 }, 5],
];
if (mode !== 'grid') for (const [l, g, k] of LIVE) {
  const t0 = performance.now();
  const r = solvePreflopOpener(m, g, k);
  console.log(`-- ${l}: it ${r.iterations} expl ${r.exploitability.toFixed(5)} (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
  audit(l, g, k, r);
}
const GRID: [string, number[]][] = [
  ['pf-bb1-ring-o2-s25', [3, 6, 8 - 1 - 1, 7]], ['pf-bb1-ring-o2-s40', [0, 4, 6]], ['pf-none-ring-o2.5-s60', [0, 6]],
  ['pf-cl0.125-6max-o2.2-s30', [0, 3]], ['pf-none-hu-o2-s40', [0]], ['pf-bb1-ring-o2-s20', [6, 7]],
];
if (mode !== 'live') for (const [name, ks] of GRID) {
  const file = JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8'));
  for (const k of ks) {
    const d = decodeOpener(file, k);
    const r = evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, { iterations: d.iterations, target: d.target });
    audit(`grid ${name} k=${k}`, d.game, d.k, r);
  }
}
