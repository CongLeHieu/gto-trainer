// Realism review, round 2: the drills offer and grade what a player really has (qa/reports/realism-1).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { canGoOver, defaultDrillConfig, type DrillScore, GRADE_LIMITS, generateSpot, gradeOf, pushFoldNote, pushFoldPrice, realShove, softFold } from '../src/lib/drill';
import { fieldDraw } from '../src/lib/drillField';
import { LEVEL_POLICY } from '../src/lib/drillLevel';
import { dealable, defaultPfdConfig, modelDoubt, pfLosses, pfdPrice, pfdUnits, realOptions, scorePreflop } from '../src/lib/drillPreflop';
import { compactRange, HAND_BY_LABEL, HAND_CLASSES, parseRange, rangePercent } from '../src/lib/hands';
import { priceText } from '../src/lib/pots';
import type { PfAction, PreflopGame } from '../src/lib/preflop';
import type { PreflopReport } from '../src/lib/preflopStudy';
import { defaultSettings } from '../src/lib/tournament';
import { idx } from './helpers';

const id = (h: string) => HAND_BY_LABEL.get(h)!.index;
const game: PreflopGame = { n: 8, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 };

/** A report where every class has the same EVs (base: fold = 0). */
function report(node: PreflopReport['node'], stackBb: number, evs: Partial<Record<PreflopReport['actions'][number], number>>): PreflopReport {
  const actions = Object.keys(evs) as PreflopReport['actions'];
  const ev = Object.values(evs) as number[];
  const best = ev.indexOf(Math.max(...ev));
  return {
    node, stackBb, actions, reach: null, best: Array(169).fill(best),
    freq: actions.map((_, i) => Array(169).fill(i === best ? 1 : 0)), evVsFold: ev.map((e) => Array(169).fill(e)),
  } as unknown as PreflopReport;
}

describe('preflop drill', () => {
  it('every seat behind the opener answers an open: fold, call or raise as at a real table (P-4, B-47)', () => {
    const units = pfdUnits(8, defaultPfdConfig(), (stackBb) => ({ ...game, stackBb }));
    const heroes = new Set(units.filter((u) => u.node.kind === 'vsRaise').map((u) => u.node.hero));
    expect([...heroes].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(realOptions(8, { kind: 'vsRaise', hero: 5, opener: 0 })).toBe(true);
  });

  it('flatting AA in the BB is a small loss, a call worse than folding is not softened (X-1)', () => {
    const node = { kind: 'vsRaise', hero: 7, opener: 5 } as const;
    const s = scorePreflop(report(node, 40, { fold: 0, call: 4.37, raise: 10.5 }), id('AA'), 1);
    expect(s).toMatchObject({ grade: 'inaccuracy', callLow: true });
    expect(s.lossBb).toBeLessThan(0.3);
    expect(scorePreflop(report(node, 40, { fold: 0, call: -1, raise: 0.5 }), 0, 1).grade).toBe('blunder');
    expect(scorePreflop(report(node, 40, { fold: 0, call: 4.37, raise: 10.5 }), id('AA'), 0).lossBb).toBeCloseTo(10.5);
    expect(scorePreflop(report({ kind: 'vsJam', hero: 7, opener: 5 }, 15, { fold: 0, call: 1, allin: 3 }), 0, 1).grade).toBe('blunder'); // no flop after a call
  });

  it('an action within the error of the called-pot values costs nothing; one outside it does (B-49)', () => {
    const rfi = (raise: number) => report({ kind: 'rfi', hero: 0, opener: 0 }, 40, { fold: 0, raise, allin: -9 });
    expect(scorePreflop(rfi(-0.08), id('76s'), 1)).toMatchObject({ lossBb: 0, grade: 'correct', blur: true });
    expect(scorePreflop(rfi(-0.2), id('76s'), 1).lossBb).toBeCloseTo(0.2);
    expect(scorePreflop(rfi(0.2), id('K8o'), 0).lossBb).toBeCloseTo(0.2);
    expect(dealable(rfi(-0.08), id('76s'))).toBe(true);
    // a call that ends the betting has an exact value
    expect(scorePreflop(report({ kind: 'vsJam', hero: 7, opener: 5 }, 15, { fold: 0, call: 0.08 }), 0, 0).lossBb).toBeCloseTo(0.08);
  });

  it('pot and price at each kind of node', () => {
    const z = { open: 2, threeBet: 7, fourBet: 16, openerAllIn: 40, responderAllIn: 39, iso: 3 };
    const at = (node: Parameters<typeof pfdPrice>[1]) => pfdPrice(game, node, z);
    expect(at({ kind: 'rfi', hero: 0, opener: 0 })).toMatchObject({ pot: 2.5, toCall: 1 });
    expect(at({ kind: 'vsRaise', hero: 7, opener: 5 })).toMatchObject({ pot: 4.5, toCall: 1 });
    expect(at({ kind: 'vs3bet', hero: 5, opener: 5, responder: 7 })).toMatchObject({ pot: 10.5, toCall: 5 });
    expect(at({ kind: 'vsJam', hero: 7, opener: 5 })).toMatchObject({ pot: 41.5, toCall: 38 }); // the BB has 39 left after his ante
    expect(at({ kind: 'vsLimp', hero: 7, opener: 6 })).toMatchObject({ pot: 3, toCall: 0 });
    expect(priceText({ pot: 4.5, toCall: 1 })).toBe('Pot 4.5bb, call thêm 1bb: cần khoảng 18% equity nếu chỉ tính chip.');
    expect(priceText({ pot: 3, toCall: 0 })).toBe('Pot 3bb.');
  });
});

describe('push/fold drill', () => {
  it('levels deal no hero over 15bb, and spots prefer a shove real players make', () => {
    for (const l of [1, 2, 3, 4] as const) expect(LEVEL_POLICY[l].hero[1]).toBeLessThanOrEqual(15);
    const c = { ...defaultDrillConfig(defaultSettings()), stacks: 'random' as const, minBb: 5, maxBb: 15 };
    const rand = rng(4);
    for (let i = 0; i < 200; i++) {
      const s = generateSpot(defaultSettings(), c, rand);
      for (const x of s.candidates) expect(realShove(s.game.stacks, x)).toBe(true);
    }
    for (let i = 0; i < 300; i++) {
      const d = fieldDraw(8, 30, ['open', 'call'], [5, 15], rand);
      expect(realShove(d.stacks, d.node)).toBe(true);
    }
  });

  it('a config with only deep stacks still deals, and says that nobody shoves so deep', () => {
    const c = { ...defaultDrillConfig(defaultSettings()), stacks: 'equal' as const, minBb: 18, maxBb: 18, nodes: ['open' as const] };
    const s = generateSpot(defaultSettings(), c, rng(1));
    expect(s.candidates.length).toBeGreaterThan(0);
    expect(pushFoldNote(s.game.stacks, s.candidates[0])).toContain('hiếm ai open shove');
  });

  it('says what a real table also offers', () => {
    const st = [10, 10, 10, 10, 10, 10];
    expect(pushFoldNote(st, { action: 'open', hero: 4, opener: 4 })).toContain('limp');
    expect(pushFoldNote(st, { action: 'open', hero: 3, opener: 3 })).toContain('min-raise');
    expect(pushFoldNote(st, { action: 'call', hero: 5, opener: 3 })).toBeNull();
  });

  it('price of a call: the shove up to the hero\'s stack', () => {
    const g = { stacks: [20, 10, 6], ante: { type: 'bb' as const, amount: 1 } };
    expect(pushFoldPrice(g, { action: 'call', hero: 2, opener: 0 })).toMatchObject({ pot: 7.5, toCall: 4, total: 22.5, antes: 1 }); // 5 + 0.5 + 1 + ante 1
  });
});

describe('range text (X-4)', () => {
  const labels = (t: string) => parseRange(t).flatMap((f, i) => (f > 0 ? [HAND_CLASSES[i].label] : [])).sort();
  it('reads AT+, runs, percentages and random', () => {
    expect(labels('AT+')).toEqual(['AJo', 'AJs', 'AKo', 'AKs', 'AQo', 'AQs', 'ATo', 'ATs'].sort());
    expect(labels('T9s-65s')).toEqual(['65s', '76s', '87s', '98s', 'T9s'].sort());
    expect(labels('J9s-75s')).toEqual(['75s', '86s', '97s', 'J9s', 'T8s'].sort());
    expect(labels('A5s-A2s')).toEqual(['A2s', 'A3s', 'A4s', 'A5s']);
    for (const t of ['random', 'ATC', 'any two', '100%']) expect(rangePercent(parseRange(t))).toBeCloseTo(100);
    expect(rangePercent(parseRange('20%'))).toBeCloseTo(20);
    expect(labels('3%')).toEqual(['99', 'AA', 'JJ', 'KK', 'QQ', 'TT', '88'].sort());
    expect(() => parseRange('T9s-64s')).toThrow();
    expect(() => parseRange('120%')).toThrow();
  });
});

describe('round 2, played by hand (qa/reports/realism-2)', () => {
  const near = (node: PreflopReport['node'], stackBb: number, evs: Parameters<typeof report>[2]) => report(node, stackBb, evs);

  it('a close fold with players behind, or the SB\'s "Không shove", is graded one step milder (D-2, D-3)', () => {
    const s = (lossBb: number) => ({ action: 'fold', best: 'play', lossBb, grade: gradeOf(lossBb, 0) }) as DrillScore;
    const at = (hero: number, action: 'open' | 'call') => ({ node: { action, hero, opener: action === 'open' ? hero : 0 }, stacks: Array<number>(8).fill(10) });
    expect(softFold(s(0.1), at(2, 'call')).grade).toBe('correct');
    expect(softFold(s(0.49), at(2, 'call')).grade).toBe('inaccuracy');
    expect(softFold(s(1.5), at(2, 'call')).grade).toBe('blunder');
    expect(softFold(s(0.1), at(7, 'call')).grade).toBe('inaccuracy'); // the BB closes the action
    expect(softFold(s(0.49), at(6, 'open'), true).grade).toBe('inaccuracy');
    expect(softFold(s(0.49), at(6, 'open')).grade).toBe('mistake'); // the run: a real fold
    expect(softFold(s(0.49), at(5, 'open'), true).grade).toBe('mistake');
  });

  it('offers the all-in over a shove only when it can push somebody out (R-4)', () => {
    const over = (stacks: number[], hero: number, opener: number) => canGoOver({ stacks, ante: { type: 'bb', amount: 1 } }, { action: 'call', hero, opener });
    expect(over([6.5, 10, 10, 10], 1, 0)).toBe(true);
    expect(over([10, 6.5, 10, 10], 1, 0)).toBe(false); // he cannot raise
    expect(over([6.5, 10, 6, 5], 1, 0)).toBe(false); // those behind have no more than the bet
    expect(over([6.5, 10, 10, 10], 3, 0)).toBe(false); // the last to act
    expect(over([0.5, 10, 1, 1.5], 1, 0)).toBe(false); // the bet counts as a full big blind
  });

  it('says beside the buttons that a re-shove and the players behind are missing (D-2)', () => {
    const node = { action: 'call', hero: 3, opener: 2 } as const;
    expect(pushFoldNote([10, 10, 11, 13.5, 10, 10, 10, 10], node, true)).toMatch(/all-in lại/);
    expect(pushFoldNote([10, 10, 11, 9, 10, 10, 10, 10], node)).not.toMatch(/all-in lại/);
    expect(pushFoldNote([10, 10, 11, 9, 10, 10, 10, 10], { ...node, hero: 7 })).toBeNull();
    expect(pushFoldNote(Array(8).fill(10), { action: 'open', hero: 6, opener: 6 })).not.toMatch(/drill preflop/); // that drill starts at 15bb
  });

  it('all-ins nobody makes 40bb deep are not dealt (D-4)', () => {
    const units = pfdUnits(8, defaultPfdConfig(), (stackBb) => ({ ...game, stackBb }));
    const deepest = (kind: string) => Math.max(...units.filter((u) => u.node.kind === kind).map((u) => u.stackBb));
    expect(deepest('vsJam')).toBeLessThanOrEqual(25);
    expect(deepest('vs3betJam')).toBe(30);
    const jam = near({ kind: 'vs3bet', hero: 5, opener: 5, responder: 7 }, 50, { fold: 0, call: 0.6, raise: 0.2, allin: 1 });
    expect(dealable(jam, id('KJs'))).toBe(false);
    expect(dealable(jam, id('AKs'))).toBe(true);
  });

  it('deep all-ins only the model makes are not dealt; the other answer is free when it is close (P-3, P-4)', () => {
    const open = (l: string, bb: number) => dealable(near({ kind: 'vsRaise', hero: 7, opener: 5 }, bb, { fold: 0, call: 0.3, allin: 0.5 }), id(l));
    expect([open('33', 40), open('33', 25), open('A5s', 40)]).toEqual([false, true, true]);
    const jam = near({ kind: 'vs3betJam', hero: 5, opener: 5, responder: 7 }, 25, { fold: 0, call: 0.4 });
    expect([dealable(jam, id('KQo')), scorePreflop(jam, id('KQo'), 0).lossBb]).toEqual([true, 0]);
    const deep = near({ kind: 'vs3bet', hero: 5, opener: 5, responder: 7 }, 30, { fold: 0, call: -0.2, allin: 0.3 });
    expect([dealable(deep, id('KJs')), scorePreflop(deep, id('KJs'), 0).lossBb, dealable(deep, id('A5s'))]).toEqual([false, 0, true]);
  });

  it('no 4-bet all-in deeper than 40bb is dealt (P-2)', () => {
    const units = pfdUnits(8, defaultPfdConfig(), (stackBb) => ({ ...game, stackBb }));
    for (const u of units) if (u.node.kind === 'vs4betJam') expect(u.stackBb).toBeLessThanOrEqual(40);
  });

  it('a hand whose own strategy loses 0.1bb is not dealt (D-11: 66 vs a 3-bet)', () => {
    const r = near({ kind: 'vs3bet', hero: 3, opener: 3, responder: 7 }, 25, { fold: 0, call: -0.23, allin: -0.36 });
    r.freq = [Array(169).fill(0.45), Array(169).fill(0.42), Array(169).fill(0.13)];
    expect(dealable(r, id('66'))).toBe(false);
  });

  it('no call price when no call is offered (D-7)', () => {
    expect(priceText({ pot: 2.5, toCall: 1 }, false, false)).toBe('Pot 2.5bb.');
  });

  it('ranges are written the short way and read back', () => {
    for (const t of ['22+, A2s+, KTs+, QJs', '55-88, A5s-A2s, AJo+, T9s, A9o:0.50', 'random', '72o', '']) expect(parseRange(compactRange(parseRange(t))), t).toEqual(parseRange(t));
    expect(compactRange(parseRange('22+, A2s+, KTs+'))).toBe('22+, A2s+, KTs+');
    expect(compactRange(parseRange('55-88, A5s-A2s'))).toBe('88-55, A5s-A2s');
  });
});

describe('small 3-bets the model never makes', () => {
  const report = (over: object) => ({
    node: { kind: 'vsRaise' as const, hero: 8, opener: 0 }, stackBb: 60, actions: ['fold', 'call', 'raise', 'allin'] as PfAction[],
    evVsFold: [0, 6.4, 6.17, 5.5].map((v) => new Array<number>(169).fill(v)), best: new Array<number>(169).fill(1),
    summary: [51, 48.5, 0.4, 0.1].map((pct, i) => ({ action: (['fold', 'call', 'raise', 'allin'] as PfAction[])[i], size: 0, pct, combos: 0 })), ...over,
  });
  it('KK in the BB vs UTG at 60bb: a 3-bet is no mistake; where the model does 3-bet, the same gap counts', () => {
    const r = report({});
    expect(modelDoubt({ ...r, reach: null, freq: [] }, 0).ok).toEqual(['raise']);
    expect(pfLosses(r, 0).loss[2]).toBe(0);
    const often = report({ summary: r.summary.map((x) => ({ ...x, pct: 25 })) });
    expect(pfLosses(often, idx('99')).loss[2]).toBeCloseTo(0.23, 9); // JJ is a standard 3-bet since realism round 5
  });
  const PREMIUMS = ['AA', 'KK', 'QQ', 'AKs', 'AKo'];
  it('a small 3-bet or squeeze with AA–QQ, AK is never a mistake, however low the model values it (cold-calls P-1)', () => {
    for (const kind of ['vsRaise', 'vsCall'] as const) {
      const r = report({ node: { kind, hero: 8, opener: 0, ...(kind === 'vsCall' ? { caller: 3 } : {}) }, evVsFold: [0, 13, 10.9, 9].map((v) => new Array<number>(169).fill(v)) });
      for (const l of PREMIUMS) expect(pfLosses(r, idx(l)).loss[2], l).toBe(0);
      expect(pfLosses(r, idx('TT')).loss[2]).toBeCloseTo(kind === 'vsCall' ? 0.29 : 2.1, 9); // a squeeze: realism 5, R-4
    }
  });
  it('facing a 3-bet: 4-bet, call and (up to 40bb) all-in are equal for AA, KK, AK when they beat folding; folding a marginal hand is no big mistake (P-2, P-6)', () => {
    const r = report({ node: { kind: 'vs3bet', hero: 6, opener: 6, responder: 8 }, stackBb: 40, evVsFold: [0, 3, 1.5, 1.2].map((v) => new Array<number>(169).fill(v)) });
    for (const l of ['AA', 'KK', 'AKs', 'AKo']) expect(pfLosses(r, idx(l)).loss, l).toEqual([3, 0, 0, 0]);
    const deep = pfLosses({ ...r, stackBb: 60 }, idx('KK'));
    expect([deep.loss[2], deep.loss[3]]).toEqual([0, 1.8]);
    const kjo = pfLosses(r, idx('KJo'));
    expect(kjo.loss[0]).toBeLessThan(GRADE_LIMITS.inaccuracy);
    expect(kjo.soft).toEqual([0]);
  });
  it('an all-in over an open at 40bb that beats the 3-bet by 0.2bb does not make the 3-bet a mistake', () => {
    const r = report({ stackBb: 40, evVsFold: [0, 8.5, 9.1, 9.32].map((v) => new Array<number>(169).fill(v)), best: new Array<number>(169).fill(3), summary: undefined });
    expect(modelDoubt({ ...r, reach: null, freq: [] }, 168).ok).toEqual(['raise']);
  });
});
