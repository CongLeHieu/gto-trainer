// poker-critic P3-1b: over EVERY shipped opener (945 sub-games, decoded as the loader does), how far the EVs shown at
// the Study nodes (open: raise; vsRaise: 3-bet) sit below the EV with best-response continuations, for classes taking
// the action ≥ PREFLOP_REACH_EPS (rows the P-1 fix leaves as own-reach averages). Also counts where this flips the
// displayed sign of "EV vs fold" (2 decimals) or the ★ best action. Usage: npx vite-node qa/scripts/pc-P3b-stale-scan.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { evaluatePreflopProfile, PREFLOP_SEAT_NODES, PreflopNodeSolution, PreflopOpenerResult, PreflopProfile } from '../../src/lib/preflop';
import { decodeOpener } from '../../src/lib/preflopGrid';
import { gridFileSpecs } from '../../src/lib/preflopGridBuild';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { positionLabels } from '../../src/lib/chips';

const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const toProfile = (r: PreflopOpenerResult): PreflopProfile => {
  const p = { open: r.open.freq.map((f) => Float64Array.from(f)) } as PreflopProfile;
  for (const key of PREFLOP_SEAT_NODES) p[key] = r[key].map((s) => (s ? s.freq.map((f) => Float64Array.from(f)) : null));
  return p;
};
const brRows = (s: PreflopNodeSolution) => {
  const rows = s.freq.map(() => new Float64Array(169));
  for (let h = 0; h < 169; h++) { let b = 0; for (let a = 1; a < s.ev.length; a++) if (s.ev[a][h] > s.ev[b][h]) b = a; rows[b][h] = 1; }
  return rows;
};
const best = (s: PreflopNodeSolution, h: number) => { let b = 0; for (let a = 1; a < s.ev.length; a++) if (s.ev[a][h] > s.ev[b][h] + 1e-12) b = a; return b; };
const shown = (x: number) => +x.toFixed(2) || 0;

let rows = 0, over05 = 0, over10 = 0, signFlip = 0, starFlip = 0, maxD = 0;
const examples: { d: number; s: string }[] = [];
let t0 = performance.now();
for (const spec of gridFileSpecs()) {
  const file = JSON.parse(readFileSync(new URL(`${spec.name}.json`, DIR), 'utf8'));
  for (const k of spec.openers) {
    const d = decodeOpener(file, k);
    const meta = { iterations: d.iterations, target: d.target };
    const r = evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, meta);
    const L = positionLabels(d.game.n);
    const pO = toProfile(r);
    for (let j = k + 1; j < d.game.n; j++) {
      if (r.vs3bet[j]) pO.vs3bet[j] = brRows(r.vs3bet[j]!);
      if (r.vsResponderJam[j]) pO.vsResponderJam[j] = brRows(r.vsResponderJam[j]!);
    }
    const rO = evaluatePreflopProfile(m, d.game, d.k, pO, null, meta);
    const pR = toProfile(r);
    for (let j = k + 1; j < d.game.n; j++) if (r.vs4bet[j]) pR.vs4bet[j] = brRows(r.vs4bet[j]!);
    const rR = evaluatePreflopProfile(m, d.game, d.k, pR, null, meta);
    const check = (where: string, s: PreflopNodeSolution, sb: PreflopNodeSolution, a: number) => {
      const fold = s.actions.indexOf('fold');
      for (let h = 0; h < 169; h++) {
        const f = s.freq[a][h];
        if (f < 0.005) continue;
        rows++;
        const dd = sb.ev[a][h] - s.ev[a][h];
        if (dd > maxD) maxD = dd;
        if (dd > 0.05) over05++;
        if (dd > 0.1) over10++;
        const v0 = shown(s.ev[a][h] - s.ev[fold][h]), v1 = shown(sb.ev[a][h] - sb.ev[fold][h]);
        if (Math.sign(v0) !== Math.sign(v1)) signFlip++;
        if (best(s, h) !== best(sb, h)) starFlip++;
        if (dd > 0.05) examples.push({ d: dd, s: `${spec.name} ${where} ${HAND_CLASSES[h].label} ${s.actions[a]} f=${(f * 100).toFixed(1)}% shown ${v0.toFixed(2)} BR ${v1.toFixed(2)} | row ${s.actions.map((x, i) => `${x} ${(s.freq[i][h] * 100).toFixed(1)}% ${shown(s.ev[i][h] - s.ev[fold][h]).toFixed(2)}`).join(', ')} ★${s.actions[best(s, h)]}→${s.actions[best(sb, h)]}` });
      }
    };
    check(`${L[k] ?? k} RFI(k=${k})`, r.open, rO.open, r.open.actions.indexOf('raise'));
    for (let j = k + 1; j < d.game.n; j++) {
      const v = r.vsRaise[j]; if (!v) continue;
      const a = v.actions.indexOf('raise'); if (a < 0) continue;
      check(`k=${k} vsRaise j=${j}`, v, rR.vsRaise[j]!, a);
    }
  }
}
examples.sort((a, b) => b.d - a.d);
console.log(`rows with action freq ≥ 0.5%: ${rows}; EV understated > 0.05bb: ${over05}; > 0.10bb: ${over10}; max ${maxD.toFixed(3)}bb; shown sign flips: ${signFlip}; ★ flips: ${starFlip}; ${((performance.now() - t0) / 1000).toFixed(1)}s`);
console.log(examples.slice(0, 25).map((e) => `${e.d.toFixed(3)}  ${e.s}`).join('\n'));
