// poker-critic B-45: prompts, seat states, button labels and notes for sample nodes (grid path).
import { readFileSync } from 'node:fs';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies } from '../../../src/lib/pushfoldMulti';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { preflopService } from '../../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { actionLabels, nodesOfKind, PFD_KINDS, pfdNotes, pfdPrompt, pfdSizes, seatStates, usableReport } from '../../../src/lib/drillPreflop';
import { nodeTitle } from '../../../src/lib/preflopStudy';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const DIR = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: m as any, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
const n = +process.argv[2], S = +process.argv[3], pick = process.argv[4]?.split(',');
(async () => {
  for (const [kind] of PFD_KINDS) for (const node of nodesOfKind(n, kind)) {
    const res: any = await svc.get({ n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, node.opener);
    const u = usableReport(res, node, res.equities);
    const key = `${kind}:${node.hero}:${node.opener}:${(node as any).responder ?? '-'}`;
    if (pick && !pick.some((p) => key.startsWith(p))) continue;
    const z = pfdSizes(res, node);
    console.log(`${key} ${u ? 'USABLE' : 'skip'} | ${u ? nodeTitle(u.r) : ''}\n   ${pfdPrompt(n, node, z, S)}\n   seats: ${seatStates(n, node, z).map((s, p) => `${res.labels[p]}=${s.text}`).join(' ')}\n   buttons: ${u ? actionLabels(u.r).join(' | ') : ''}\n   notes: ${u ? pfdNotes(n, node, u.r.actions).join(' // ') : ''}`);
  }
})();
