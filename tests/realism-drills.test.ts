// Realism review, round 2: the drills offer and grade what a player really has (qa/reports/realism-1).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, generateSpot, pushFoldNote, pushFoldPrice, realShove } from '../src/lib/drill';
import { fieldDraw } from '../src/lib/drillField';
import { LEVEL_POLICY } from '../src/lib/drillLevel';
import { dealable, defaultPfdConfig, pfdPrice, pfdUnits, realOptions, scorePreflop } from '../src/lib/drillPreflop';
import { HAND_BY_LABEL, HAND_CLASSES, parseRange, rangePercent } from '../src/lib/hands';
import { priceText } from '../src/lib/pots';
import type { PreflopGame } from '../src/lib/preflop';
import type { PreflopReport } from '../src/lib/preflopStudy';
import { defaultSettings } from '../src/lib/tournament';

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
  it('only the BB faces an open or 3-bets: any other seat could flat at a real table (P-4)', () => {
    const units = pfdUnits(8, defaultPfdConfig(), (stackBb) => ({ ...game, stackBb }));
    expect(units.some((u) => u.node.kind === 'vsRaise')).toBe(true);
    for (const { node } of units) if (node.kind !== 'rfi' && node.kind !== 'vsJam') expect(node.kind === 'vsRaise' ? node.hero : node.responder ?? 7).toBe(7);
    expect(units.some((u) => u.node.kind === 'vsJam' && u.node.hero < 7)).toBe(true);
    expect(realOptions(8, { kind: 'vsRaise', hero: 5, opener: 0 })).toBe(false);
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

  it('does not deal folds inside the model\'s error', () => {
    const rfi = report({ kind: 'rfi', hero: 0, opener: 0 }, 40, { fold: 0, raise: -0.2, allin: -9 });
    expect(dealable(rfi, id('76s'))).toBe(false);
    expect(dealable(rfi, id('A2s'))).toBe(true);
    expect(dealable(rfi, id('J8o'))).toBe(true);
    const bb = (stackBb: number, call: number) => report({ kind: 'vsRaise', hero: 7, opener: 5 }, stackBb, { fold: 0, call, raise: -1 });
    expect(dealable(bb(30, -0.1), 5)).toBe(false);
    expect(dealable(bb(15, -0.1), 5)).toBe(true);
    expect(dealable(bb(30, -0.4), 5)).toBe(true);
  });

  it('pot and price at each kind of node', () => {
    const z = { open: 2, threeBet: 7, fourBet: 16, openerAllIn: 40, responderAllIn: 39, iso: 3 };
    const at = (node: Parameters<typeof pfdPrice>[1]) => pfdPrice(game, node, z);
    expect(at({ kind: 'rfi', hero: 0, opener: 0 })).toEqual({ pot: 2.5, toCall: 1 });
    expect(at({ kind: 'vsRaise', hero: 7, opener: 5 })).toEqual({ pot: 4.5, toCall: 1 });
    expect(at({ kind: 'vs3bet', hero: 5, opener: 5, responder: 7 })).toEqual({ pot: 10.5, toCall: 5 });
    expect(at({ kind: 'vsJam', hero: 7, opener: 5 })).toEqual({ pot: 41.5, toCall: 38 }); // the BB has 39 left after his ante
    expect(at({ kind: 'vsLimp', hero: 7, opener: 6 })).toEqual({ pot: 3, toCall: 0 });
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
    expect(pushFoldPrice(g, { action: 'call', hero: 2, opener: 0 })).toEqual({ pot: 7.5, toCall: 4 }); // 5 + 0.5 + 1 + ante 1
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
