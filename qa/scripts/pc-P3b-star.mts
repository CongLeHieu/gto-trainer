// poker-critic P3-1b: (1) ★ flips caused by stale continuations above ε (examples with the largest EV gap between the
// shown ★ action and the BR-corrected ★ action); (2) "slivers": shown frequency 0.5–1% on an action whose EV (BR
// continuations) is > 0.05bb below the best action — convergence residue the 0.5% grid makes visible.
// Usage: npx vite-node qa/scripts/pc-P3b-star.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { evaluatePreflopProfile, PREFLOP_SEAT_NODES, PreflopNodeSolution, PreflopOpenerResult, PreflopProfile } from '../../src/lib/preflop';
import { decodeOpener } from '../../src/lib/preflopGrid';
import { gridFileSpecs } from '../../src/lib/preflopGridBuild';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';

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
const best = (ev: number[]) => { let b = 0; for (let a = 1; a < ev.length; a++) if (ev[a] > ev[b] + 1e-12) b = a; return b; };
const stars: { gap: number; s: string }[] = [];
const slivers: { gap: number; s: string }[] = [];
let sliverCount = 0, sliverStudyRows = 0;
for (const spec of gridFileSpecs()) {
  const file = JSON.parse(readFileSync(new URL(`${spec.name}.json`, DIR), 'utf8'));
  for (const k of spec.openers) {
    const d = decodeOpener(file, k);
    const meta = { iterations: d.iterations, target: d.target };
    const r = evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, meta);
    const pO = toProfile(r), pR = toProfile(r);
    for (let j = k + 1; j < d.game.n; j++) {
      if (r.vs3bet[j]) pO.vs3bet[j] = brRows(r.vs3bet[j]!);
      if (r.vsResponderJam[j]) pO.vsResponderJam[j] = brRows(r.vsResponderJam[j]!);
      if (r.vs4bet[j]) pR.vs4bet[j] = brRows(r.vs4bet[j]!);
    }
    const rO = evaluatePreflopProfile(m, d.game, d.k, pO, null, meta);
    const rR = evaluatePreflopProfile(m, d.game, d.k, pR, null, meta);
    const nodes: [string, PreflopNodeSolution, PreflopNodeSolution][] = [[`RFI k=${k}`, r.open, rO.open]];
    for (let j = k + 1; j < d.game.n; j++) if (r.vsRaise[j]) nodes.push([`k=${k} vsRaise j=${j}`, r.vsRaise[j]!, rR.vsRaise[j]!]);
    for (const [where, s, sb] of nodes) {
      const fold = s.actions.indexOf('fold');
      for (let h = 0; h < 169; h++) {
        sliverStudyRows++;
        const e0 = s.ev.map((e) => e[h]);
        const e1 = sb.ev.map((e) => e[h]);
        const b0 = best(e0), b1 = best(e1);
        const row = s.actions.map((x, i) => `${x} ${(s.freq[i][h] * 100).toFixed(1)}% ${(e0[i] - e0[fold]).toFixed(2)}→${(e1[i] - e1[fold]).toFixed(2)}`).join(', ');
        if (b0 !== b1) stars.push({ gap: e1[b1] - e1[b0], s: `${spec.name} ${where} ${HAND_CLASSES[h].label}: ★${s.actions[b0]}→${s.actions[b1]} | ${row}` });
        for (let a = 0; a < s.actions.length; a++) {
          const f = s.freq[a][h];
          if (f > 0 && f <= 0.01) {
            const gap = Math.max(...e1) - e1[a];
            if (gap > 0.05) { sliverCount++; slivers.push({ gap, s: `${spec.name} ${where} ${HAND_CLASSES[h].label} ${s.actions[a]} ${(f * 100).toFixed(1)}% is ${gap.toFixed(2)}bb below best | ${row}` }); }
          }
        }
      }
    }
  }
}
stars.sort((a, b) => b.gap - a.gap);
slivers.sort((a, b) => b.gap - a.gap);
console.log(`★ flips: ${stars.length}; gap > 0.01bb: ${stars.filter((x) => x.gap > 0.01).length}; > 0.05bb: ${stars.filter((x) => x.gap > 0.05).length}`);
console.log(stars.slice(0, 12).map((x) => `${x.gap.toFixed(3)} ${x.s}`).join('\n'));
console.log(`\nslivers (0 < f ≤ 1%, > 0.05bb below best with BR continuations): ${sliverCount} of ${sliverStudyRows} Study rows; > 0.2bb: ${slivers.filter((x) => x.gap > 0.2).length}`);
console.log(slivers.slice(0, 12).map((x) => `${x.gap.toFixed(3)} ${x.s}`).join('\n'));
