// The called pots measured by scripts/measure-realization.ts: who is there, with which ranges, how deep.
import { withTies } from '../src/lib/chips';
import equityMatrix from '../src/lib/equity-matrix.json';
import tieMatrix from '../src/lib/equity-ties.json';
import { preflopSpot } from '../src/lib/postflop/preflopSpot';
import { CalledPot, PreflopGame, solvePreflopOpener } from '../src/lib/preflop';
import { openerRanges } from '../src/lib/preflopStudy';
import { loadEquityMatrix } from '../src/lib/pushfold';

export interface RealizeScenario {
  id: string;
  pot: number;
  stack: number;
  /** [OOP, IP] class weights, and the share of all hands measured for each (hands outside the range get a tiny weight). */
  ranges: [number[], number[]];
  extra: [number, number];
  oopRaised: boolean;
  /** Offset of the flop sample: other flops per scenario. */
  offset: number;
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** The ranges come from the preflop solver with the present realization.json: measure, fit and measure again until they agree. */
export function realizeScenarios(): RealizeScenario[] {
  const m = withTies(loadEquityMatrix(equityMatrix as Parameters<typeof loadEquityMatrix>[0]), tieMatrix as Parameters<typeof withTies>[1]);
  const solved = new Map<string, Parameters<typeof preflopSpot>[1]>();
  const out: RealizeScenario[] = [];
  const add = (id: string, stackBb: number, k: number, j: number, pot: CalledPot, extra: [number, number], over: Partial<PreflopGame> = {}) => {
    const n = over.n ?? 9, g: PreflopGame = { n, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2.2, ...(k === n - 2 ? { sbLimp: true } : {}), ...over };
    const key = JSON.stringify([g, k]);
    if (!solved.has(key)) { const r = solvePreflopOpener(m, g, k); solved.set(key, { ...r, raiseReach: openerRanges(m, r, 'vsRaise') }); }
    const s = preflopSpot(g, solved.get(key)!, j, pot);
    if (!s) throw new Error(`${id}: no such pot`);
    if (Math.min(...s.shares) < 0.005) console.warn(`${id}: a line of ${(100 * Math.min(...s.shares)).toFixed(2)} % of the hands`);
    out.push({ id, pot: round(s.pot), stack: round(s.stack), ranges: s.ranges.map((r) => r.map(round)) as [number[], number[]], extra, oopRaised: s.oopRaised, offset: (out.length * 0.37 + 0.2) % 1 });
  };
  const [UTG, CO, BTN, SB, BB] = [0, 5, 6, 7, 8];
  // single-raised, the BB out of position
  for (const x of [15, 20, 25, 40, 60]) add(`bb-btn-${x}`, x, BTN, BB, 'srp', [1, 0.6]);
  for (const x of [25, 50]) add(`bb-utg-${x}`, x, UTG, BB, 'srp', [0.8, 0.45]);
  // the SB out of position: raised, limped
  for (const x of [30, 50]) add(`sb-bb-${x}`, x, SB, BB, 'srp', [0.8, 1]);
  for (const x of [20, 40]) add(`limp-${x}`, x, SB, BB, 'limpPot', [1, 1]);
  // 3-bet and 4-bet pots, the 3-bettor out of and in position
  for (const x of [32, 40, 60]) add(`3bp-bb-btn-${x}`, x, BTN, BB, 'threeBetPot', [0.6, 0.6]);
  add('3bp-btn-co-50', 50, CO, BTN, 'threeBetPot', [0.5, 0.5]);
  add('4bp-bb-btn-60', 60, BTN, BB, 'fourBetPot', [0.4, 0.4]);
  // cold calls, in and out of position
  add('cold-btn-co-40', 40, CO, BTN, 'srp', [0.5, 0.6]);
  add('cold-btn-utg-25', 25, UTG, BTN, 'srp', [0.45, 0.45]);
  add('cold-sb-btn-40', 40, BTN, SB, 'srp', [0.6, 0.6]);
  // deep, the raiser out of position; the SB's raise at a short stack
  add('cold-btn-co-60', 60, CO, BTN, 'srp', [0.5, 0.6]);
  add('sb-bb-22', 22, SB, BB, 'srp', [0.8, 1]);
  for (const x of [11, 15]) add(`limp-${x}`, x, SB, BB, 'limpPot', [1, 1]);
  // deep pots with the raiser out of position again, more hands outside the ranges: the hands that must fold there
  add('cold-btn-utg-60', 60, UTG, BTN, 'srp', [0.6, 0.8]);
  add('cold-co-utg-50', 50, UTG, CO, 'srp', [0.6, 0.8]);
  add('cold-btn-co-50', 50, CO, BTN, 'srp', [0.7, 0.9]);
  add('3bp-bb-btn-50', 50, BTN, BB, 'threeBetPot', [0.7, 0.8]);
  add('3bp-bb-co-60', 60, CO, BB, 'threeBetPot', [0.7, 0.7]);
  // the SB who never limps raises a wide range out of position
  for (const x of [40, 60]) add(`sbr-bb-${x}`, x, SB, BB, 'srp', [0.8, 1], { sbLimp: false });
  return out;
}
