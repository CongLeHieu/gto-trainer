// DRILL-1 speed: drill requests solve only the sub-game their nodes need (solveMultiPushFold `fromSeat`,
// drillSolvePlan). Claim: for an open node from seat S (or a call node facing S's shove) the openers S..n−2
// form a self-contained sub-game (the solver's backward induction never reads an earlier seat, and folded hands carry no
// card removal in this model), so a solve from S with the earlier seats fixed to fold gives exactly the full solve's
// strategies and EVs there. Verified here against full solves on chipEV and ICM tables (identical, not just within the
// solver's tolerance), plus the plan, the payoff subset and the report guard.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings, generateSpot, nodesOf, pushFoldNodeOk } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import {
  drillSolvePlan, futureGames, futureKey, MultiGame, MultiPushFoldResult, payoffs, solveMultiPushFold, subgameFrom,
} from '../src/lib/pushfoldMulti';
import { pickDrillNodes, STUDY_SOLVE, studyReport, StudyNode } from '../src/lib/study';
import { sitePreset, withFieldSize } from '../src/lib/tournament';
import { m } from './helpers';

const gg = withFieldSize(sitePreset('gg'), 200); // 8-max PKO, a smaller field keeps the full ICM solves short
const cfg = (patch: Partial<DrillConfig>): DrillConfig => ({ ...defaultDrillConfig(gg), nodes: ['open', 'call'], ...patch });

/** Strategies, EVs, exploitability and iterations of every opener k ≥ from: identical in both solves. */
function expectSameFrom(sub: MultiPushFoldResult, full: MultiPushFoldResult, from: number) {
  const n = full.n;
  expect(sub.fromSeat).toBe(from);
  for (let k = from; k < n - 1; k++) {
    expect(sub.push[k]).toEqual(full.push[k]);
    expect(sub.call[k]).toEqual(full.call[k]);
    expect(sub.exploitabilityBySeat[k]).toBe(full.exploitabilityBySeat[k]);
    expect(sub.iterations[k]).toBe(full.iterations[k]);
    expect(sub.evs!.push[k]).toEqual(full.evs!.push[k]);
    expect(sub.evs!.pushFold[k]).toBe(full.evs!.pushFold[k]);
    expect(sub.evs!.call[k]).toEqual(full.evs!.call[k]);
    expect(sub.evs!.callFold[k]).toEqual(full.evs!.callFold[k]);
    expect(sub.evs!.callRaw[k]).toEqual(full.evs!.callRaw[k]);
    expect(sub.evs!.outcome[k]).toEqual(full.evs!.outcome[k]);
  }
  expect(sub.evs!.chipValue).toBe(full.evs!.chipValue);
  // Earlier seats fixed to fold: the action reaches `from` surely.
  for (let k = 0; k < from; k++) {
    expect(sub.push[k].every((x) => x === 0)).toBe(true);
    expect(sub.iterations[k]).toBe(0);
  }
  for (let k = 0; k <= from; k++) expect(sub.reach[k]).toBe(1);
}

/** Every drillable report of the nodes a plan from `from` covers equals the full solve's (except the reach). */
function expectSameReports(g: MultiGame, sub: MultiPushFoldResult, full: MultiPushFoldResult, from: number) {
  const nodes = [...nodesOf(g.stacks.length, 'open'), ...nodesOf(g.stacks.length, 'call')].filter((x) => x.opener >= from && pushFoldNodeOk(g.stacks, x));
  expect(nodes.length).toBeGreaterThan(0);
  // the solver's numbers of every node; the last one also as shown with any number of callers (seconds per node, a function of these rows)
  for (const [node, many] of [...nodes.map((x) => [x, false] as const), [nodes[nodes.length - 1], true] as const]) {
    const { reach: _a, ...a } = studyReport(m, g, sub, node, { many });
    const { reach: _b, ...b } = studyReport(m, g, full, node, { many });
    expect(a).toEqual(b);
  }
}

const tables: [string, () => MultiGame][] = [
  ['chipEV, random stacks 5–20bb, 8-max', () => generateSpot(gg, cfg({ stage: 'early', model: 'chipEV', stacks: 'random', minBb: 5, maxBb: 20 }), rng(11)).game],
  ['ICM mid, field stacks (Cấp 1 table)', () => {
    const c = cfg({ stage: 'mid', model: 'icm', stacks: 'field', minBb: 10, maxBb: 15, nodes: ['open'], heroSeats: 'btnSb' });
    return fieldSpot(gg, c, drillStageSettings(gg, c), rng(3)).game;
  }],
  ['ICM PKO bubble, field stacks', () => {
    const c = cfg({ stage: 'bubble', model: 'icm', pko: true, stacks: 'field', minBb: 5, maxBb: 20 });
    return fieldSpot(gg, c, drillStageSettings(gg, c), rng(7)).game;
  }],
  ['ICM final table, random stacks, 6 seats', () => generateSpot(gg, cfg({ stage: 'finalTable', model: 'icm', stacks: 'random', minBb: 3, maxBb: 20, tableSize: 6 }), rng(5)).game],
];

describe('sub-game solve (fromSeat) = full solve for the openers it covers', () => {
  for (const [name, make] of tables) {
    it(name, () => {
      const g = make();
      const n = g.stacks.length;
      const full = solveMultiPushFold(m, g, STUDY_SOLVE);
      expect(full.fromSeat).toBe(0);
      for (const from of [n - 2, n - 3, Math.floor(n / 2), 1].filter((x, i, a) => x >= 1 && a.indexOf(x) === i)) {
        const sub = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: from });
        expectSameFrom(sub, full, from);
        expectSameReports(g, sub, full, from);
      }
    }, 120000);
  }

  it('fromSeat is clamped to 0..n − 2; fromSeat 0 is the full solve', () => {
    expect(subgameFrom(8, undefined)).toBe(0);
    expect(subgameFrom(8, -3)).toBe(0);
    expect(subgameFrom(8, 9)).toBe(6);
    expect(subgameFrom(8, 2.7)).toBe(2);
    expect(subgameFrom(2, 1)).toBe(0);
    const g = generateSpot(gg, cfg({ stage: 'early', model: 'chipEV', stacks: 'random', minBb: 5, maxBb: 20, tableSize: 6 }), rng(2)).game;
    expect(solveMultiPushFold(m, g, { fromSeat: 0 })).toEqual(solveMultiPushFold(m, g));
  });

  it('a report for an opener before fromSeat throws (no strategy there)', () => {
    const g = generateSpot(gg, cfg({ stage: 'early', model: 'chipEV', stacks: 'random', minBb: 5, maxBb: 20, tableSize: 6 }), rng(2)).game;
    const sub = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: 3 });
    expect(() => studyReport(m, g, sub, { action: 'open', hero: 2, opener: 2 })).toThrow();
    expect(() => studyReport(m, g, sub, { action: 'call', hero: 4, opener: 2 })).toThrow();
    expect(studyReport(m, g, sub, { action: 'call', hero: 5, opener: 3 }).node.opener).toBe(3);
  });

  it('FGS: a sub-game solve needs only its own next hands', () => {
    const c = cfg({ stage: 'bubble', model: 'icm', stacks: 'field', minBb: 5, maxBb: 20 });
    const g = { ...fieldSpot(gg, c, drillStageSettings(gg, c), rng(4)).game, fgs: 1 };
    const all = new Set(futureGames(g).map(futureKey));
    const n = g.stacks.length;
    let prev = all.size;
    for (let from = 1; from <= n - 2; from++) {
      const keys = futureGames(g, from).map(futureKey);
      expect(keys.every((k) => all.has(k))).toBe(true);
      expect(keys.length).toBeLessThanOrEqual(prev);
      prev = keys.length;
      const future = new Map(keys.map((k) => [k, new Float64Array(n)]));
      payoffs(g, { icm: new Map(), future }, from); // no matrix: computing a missing next hand would throw
      expect(future.size).toBe(keys.length);
    }
    expect(prev).toBeLessThan(all.size / 4);
  });
});

describe('drillSolvePlan', () => {
  const open = (s: number): StudyNode => ({ action: 'open', hero: s, opener: s });
  const call = (h: number, k: number): StudyNode => ({ action: 'call', hero: h, opener: k });

  it('designated node first; nodes inside its sub-game next (given order), then the nearest earlier openers', () => {
    const cands = [open(4), open(1), open(5), open(3), open(6), open(0), open(2)];
    const p = drillSolvePlan(cands, 3);
    expect(p.fromSeat).toBe(4); // 4, 5, 6 are inside the sub-game from 4
    expect(p.nodes).toEqual([open(4), open(5), open(6)]);
    const q = drillSolvePlan([open(6), open(0), open(4), open(5)], 3);
    expect(q.fromSeat).toBe(4); // 6, then 5 and 4 (nearest earlier openers), not 0
    expect(q.nodes).toEqual([open(6), open(5), open(4)]);
  });
  it('a call node needs the shover\'s sub-game: covered calls and opens with opener ≥ fromSeat', () => {
    const cands = [call(6, 3), call(5, 0), call(7, 4), call(4, 3), call(7, 1)];
    const p = drillSolvePlan(cands, 3);
    expect(p.fromSeat).toBe(3);
    expect(p.nodes).toEqual([call(6, 3), call(7, 4), call(4, 3)]);
    expect(drillSolvePlan(cands, 5).fromSeat).toBe(0);
  });
  it('replays (count = every node) and fewer candidates than wanted: the lowest opener of all', () => {
    expect(drillSolvePlan([open(5), open(2)], 3)).toEqual({ fromSeat: 2, nodes: [open(5), open(2)] });
    expect(drillSolvePlan([], 3)).toEqual({ fromSeat: 0, nodes: [] });
    expect(drillSolvePlan([call(3, 0)], 1)).toEqual({ fromSeat: 0, nodes: [call(3, 0)] });
  });
  it('the worker path: plan + sub-game solve + pickDrillNodes gives the full solve\'s reports for the same nodes', () => {
    const c = cfg({ stage: 'mid', model: 'icm', stacks: 'field', minBb: 10, maxBb: 15, nodes: ['open'], heroSeats: 'btnSb' });
    const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rng(9));
    const plan = drillSolvePlan(sp.candidates, 3);
    expect(plan.fromSeat).toBe(sp.game.stacks.length - 3); // Cấp 1: BTN / SB opens, the sub-game from the BTN
    const sub = solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, fromSeat: plan.fromSeat });
    const full = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const strip = ({ reach: _r, ...r }: ReturnType<typeof studyReport>) => r;
    const a = pickDrillNodes(plan.nodes, (node) => studyReport(m, sp.game, sub, node), 3).map(strip);
    const b = pickDrillNodes(plan.nodes, (node) => studyReport(m, sp.game, full, node), 3).map(strip);
    expect(a.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  }, 60000);
});
