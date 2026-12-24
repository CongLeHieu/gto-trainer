// poker-critic B-45: preflop drill — usable nodes, close-decision sets, fairness of grading for a GTO-following student,
// kind distribution after the candidate fallback. Grid path (committed files), 8-max BB ante 1bb open 2bb by default.
import { readFileSync } from 'node:fs';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies } from '../../../src/lib/pushfoldMulti';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { preflopService } from '../../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { PreflopGame } from '../../../src/lib/preflop';
import { rng } from '../../../src/lib/cards';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { gradeOf } from '../../../src/lib/drill';
import { candidateNodes, dealPreflop, drawNode, hardClassesPf, nodesOfKind, PFD_KINDS, scorePreflop, usableReport, reached, pfdPrompt, pfdSizes, seatStates, pfdNotes } from '../../../src/lib/drillPreflop';
import { preflopReport, nodeSolution } from '../../../src/lib/preflopStudy';

const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const DIR = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: m as any, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
const n = +(process.argv[2] ?? 8);
const stacks = (process.argv[3] ?? '15,20,25,30,40,50,60').split(',').map(Number);
const C = HAND_CLASSES.map((h) => h.combos.length);
const KINDS = PFD_KINDS.map(([k]) => k);

async function main() {
  const subs = new Map<string, any>();
  for (const S of stacks) for (let k = 0; k <= n - 2; k++) {
    const g: PreflopGame = { n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 };
    subs.set(`${S}|${k}`, await svc.get(g, k));
  }
  // 1. Per kind x stack: usable nodes, mean hard count, fairness for a student who samples the solver's own mix.
  console.log(`== ${n}-max, BB ante 1, open 2 ==`);
  console.log('kind      S  nodes usable  hardCls hardW%  GTOmix: P(<correct) natural / hard   maxLoss(freq>=25%,non-best)  maxLoss(freq 5-25%)');
  for (const kind of KINDS) for (const S of stacks) {
    let nodes = 0, usable = 0, hardN = 0, hardW = 0;
    let badN = 0, badH = 0, wN = 0, wH = 0, max25 = 0, max5 = 0; let ex25 = '', ex5 = '';
    for (const node of nodesOfKind(n, kind)) {
      nodes++;
      const res = subs.get(`${S}|${node.opener}`);
      const u = usableReport(res, node, res.equities);
      if (!u) continue;
      usable++;
      const { r, hard } = u;
      hardN += hard.length;
      let tot = 0, hw = 0;
      const hs = new Set(hard);
      for (let h = 0; h < 169; h++) {
        if (!reached(r, h)) continue;
        const w = C[h] * (r.reach ? r.reach[h] : 1);
        tot += w; if (hs.has(h)) hw += w;
        // student playing the solver's mix
        let bad = 0;
        r.actions.forEach((_, a) => {
          const s = scorePreflop(r, h, a);
          if (s.grade !== 'best' && s.grade !== 'correct') bad += r.freq[a][h];
          if (a !== s.best && r.freq[a][h] >= 0.25 && s.lossBb > max25) { max25 = s.lossBb; ex25 = `${r.labels[node.hero]} ${node.kind} ${HAND_CLASSES[h].label} ${r.actions[a]} f${r.freq[a][h].toFixed(2)} loss ${s.lossBb.toFixed(3)} opener ${r.labels[node.opener]}`; }
          if (a !== s.best && r.freq[a][h] >= 0.05 && r.freq[a][h] < 0.25 && s.lossBb > max5) { max5 = s.lossBb; ex5 = `${r.labels[node.hero]} ${node.kind} ${HAND_CLASSES[h].label} ${r.actions[a]} f${r.freq[a][h].toFixed(2)} loss ${s.lossBb.toFixed(3)} opener ${r.labels[node.opener]}`; }
        });
        badN += w * bad; wN += w;
        if (hs.has(h)) { badH += w * bad; wH += w; }
      }
      hardW += hw / tot;
    }
    console.log(`${kind.padEnd(9)} ${String(S).padStart(2)} ${String(nodes).padStart(5)} ${String(usable).padStart(6)} ${(hardN / Math.max(usable, 1)).toFixed(1).padStart(8)} ${(100 * hardW / Math.max(usable, 1)).toFixed(1).padStart(6)}   ${(100 * badN / Math.max(wN, 1e-9)).toFixed(1).padStart(5)}% / ${(100 * badH / Math.max(wH, 1e-9)).toFixed(1).padStart(5)}%   ${max25.toFixed(3)} ${ex25}  |  ${max5.toFixed(3)} ${ex5}`);
  }
  // 2. Kind distribution of shown hands (prepare(): draw, fallback to the same opener's other enabled nodes).
  const rand = rng(12345);
  const shown: Record<string, number> = {}; let fails = 0;
  const T = 20000;
  for (let t = 0; t < T; t++) {
    let ok = false;
    for (let i = 0; i < 8 && !ok; i++) {
      const S = stacks[(rand() * stacks.length) | 0];
      const first = drawNode(n, { kinds: KINDS }, rand);
      const res = subs.get(`${S}|${first.opener}`);
      for (const node of candidateNodes(n, { kinds: KINDS }, first, rand)) {
        const u = usableReport(res, node, res.equities);
        if (!u) continue;
        const key = `${node.kind}${node.kind === first.kind ? '' : '*'}`;
        shown[key] = (shown[key] ?? 0) + 1; ok = true; break;
      }
    }
    if (!ok) fails++;
  }
  console.log('\nshown kinds (all kinds, all stacks; * = reached by fallback):', Object.entries(shown).sort().map(([k, v]) => `${k} ${(100 * v / T).toFixed(1)}%`).join(', '), 'fails', fails);
}
main();
