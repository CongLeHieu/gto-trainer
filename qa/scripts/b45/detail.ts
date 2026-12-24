// poker-critic B-45: one node's class rows (reach, freq, EV vs fold) on the grid path and on a fresh solve.
import { readFileSync } from 'node:fs';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies } from '../../../src/lib/pushfoldMulti';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { preflopService } from '../../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { PreflopGame, solvePreflopOpener } from '../../../src/lib/preflop';
import { HAND_BY_LABEL } from '../../../src/lib/hands';
import { preflopReport, preflopEquities } from '../../../src/lib/preflopStudy';
import { hardClassesPf } from '../../../src/lib/drillPreflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const DIR = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: m as any, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
const [n, S, kind, hero, opener, responder, hands, fresh] = process.argv.slice(2);
const g: PreflopGame = { n: +n, stackBb: +S, ante: { type: 'bb', amount: 1 }, openBb: 2 };
(async () => {
  const res: any = fresh ? solvePreflopOpener(m as any, g, +opener) : await svc.get(g, +opener);
  const eqs = fresh ? preflopEquities(m as any, res) : res.equities;
  const node: any = { kind, hero: +hero, opener: +opener, ...(responder !== '-' ? { responder: +responder } : {}) };
  const r = preflopReport(res, node, eqs);
  console.log(fresh ? 'FRESH' : 'GRID', res.source ?? '', 'expl', res.exploitability, 'it', res.iterations, 'villainFreq', r.openerFreq.toFixed(4), 'reachFreq', r.reachFreq.toFixed(4), 'narrow', r.narrow, 'actions', r.actions.join('/'), r.sizes.join('/'));
  const hard = new Set(hardClassesPf(r));
  for (const l of hands.split(',')) {
    const h = HAND_BY_LABEL.get(l)!.index;
    console.log(l.padEnd(4), 'reach', r.reach ? r.reach[h].toFixed(4) : '-', 'freq', r.freq.map((f) => f[h].toFixed(2)).join('/'), 'evVsFold', r.evVsFold.map((e) => e[h].toFixed(3)).join('/'), 'eq', r.equityVsOpener?.[h]?.toFixed(3), hard.has(h) ? 'HARD' : '');
  }
})();
