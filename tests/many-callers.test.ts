// Push/fold with few bb and any number of callers (src/lib/manyCallers.ts, B-136).
import { describe, expect, it } from 'vitest';
import { pushFoldNote, softFold, type DrillScore } from '../src/lib/drill';
import { explainDecision } from '../src/lib/drillExplain';
import { HAND_CLASSES } from '../src/lib/hands';
import { manyCallers, settledRows, shortStrategy } from '../src/lib/manyCallers';
import { solveMultiPushFold, type MultiGame } from '../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy } from '../src/lib/shortRanges';
import { studyReport, type StudyNode } from '../src/lib/study';
import { shippedTieMatrix } from './helpers';

const m = shippedTieMatrix(), cls = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const table = (stacks: number[], more: Partial<MultiGame> = {}): MultiGame => ({ stacks, ante: { type: 'bb', amount: 1 }, mode: 'chipEV', ...more });
const open = (p: number): StudyNode => ({ action: 'open', hero: p, opener: p }), call = (hero: number, opener: number): StudyNode => ({ action: 'call', hero, opener });
const gap = (a: number[], b: ArrayLike<number>) => a.reduce((s, x, h) => s + Math.abs(x - b[h]), 0) / a.length;

describe('the played-out node', () => {
  it('gives the solver\'s own EVs where only one player can call (heads-up, chips, prize money and bounties)', () => {
    const games: [MultiGame, number][] = [
      [table([6, 9]), 1],
      [table([6, 9], { mode: 'icm', payouts: [0.5, 0.3, 0.2], field: [{ count: 1, stack: 8 }] }), 0.01],
      [table([6, 9], { mode: 'icm', payouts: [0.5, 0.3, 0.2], field: [{ count: 1, stack: 8 }], bounty: { units: [1, 2], share: 0.5, progressive: 0.5, buyIn: 0.02 } }), 0.01],
    ];
    for (const [g, unit] of games) {
      const res = solveMultiPushFold(m, g, { evs: true }), ev = res.evs!;
      const shove = manyCallers(g, res, open(0), 6000)!, bb = manyCallers(g, res, call(1, 0), 6000)!;
      expect(gap(shove.ev, ev.push[0])).toBeLessThan(0.16 * unit);
      expect(gap(bb.ev, ev.call[0][1])).toBeLessThan(0.15 * unit);
      if (g.mode === 'icm') expect(Math.abs(shove.fold! - ev.pushFold[0])).toBeLessThan(0.002);
    }
  });
  it('3bb: the first seat shoves about a third, not 90 %, and the same game gives the same numbers', () => {
    const g = table(Array(8).fill(3)), res = solveMultiPushFold(m, g, { evs: true }), r = studyReport(m, g, res, open(0));
    expect(rangeWidth(res.push[0])).toBeGreaterThan(80);
    expect(r.many).toBe(true);
    expect(rangeWidth(r.freq)).toBeGreaterThan(20);
    expect(rangeWidth(r.freq)).toBeLessThan(36);
    expect(r.diffBb[cls('AA')]).toBeGreaterThan(3);
    expect(r.diffBb[cls('72o')]).toBeLessThan(-0.5);
    expect(studyReport(m, g, res, open(0)).evAction).toEqual(r.evAction);
    const bb = studyReport(m, g, res, call(6, 0));
    expect(bb.rare).toBe(false);
    expect(bb.breakEven).toBeNaN();
    expect(rangeWidth(bb.freq)).toBeLessThan(70);
  });
  it('10bb and heads-up keep the solver\'s numbers; the run asks for them at any depth', () => {
    const deep = table(Array(8).fill(10)), res = solveMultiPushFold(m, deep, { evs: true });
    expect(studyReport(m, deep, res, open(0)).many).toBeUndefined();
    const hu = table([3, 3]);
    expect(studyReport(m, hu, solveMultiPushFold(m, hu, { evs: true }), open(0)).many).toBeUndefined();
    const g = table(Array(8).fill(3)), low = solveMultiPushFold(m, g, { evs: true });
    expect(studyReport(m, g, low, open(0), { many: false }).freq).toEqual(Array.from(low.push[0]));
  });
});

describe('settled ranges', () => {
  const width = (g: MultiGame, k: number) => { const res = solveMultiPushFold(m, g, { evs: false }), s = settledRows(g, realStrategy(g, res), k); return { res, push: rangeWidth(s.push), call: s.call.map(rangeWidth) }; };
  it('5bb: near the reference with any number of callers (26 % shove, first calls 18-23 %)', () => {
    const { push, call } = width(table(Array(8).fill(5)), 0);
    expect(push).toBeGreaterThan(21);
    expect(push).toBeLessThan(30);
    for (const w of call.slice(1, 6)) { expect(w).toBeGreaterThan(11); expect(w).toBeLessThan(24); }
  });
  it('big bounties keep the shove wide: no chip widths there', () => {
    const g = table(Array(6).fill(5), { bounty: { units: Array(6).fill(1), share: 0.5, progressive: 0.5, buyIn: 20 } } as never), { res, push } = width(table(Array(6).fill(5)), 0), pko = solveMultiPushFold(m, g, { evs: false });
    expect(rangeWidth(realStrategy(g, pko).push[0])).toBeCloseTo(rangeWidth(pko.push[0]), 6);
    expect(rangeWidth(settledRows(g, pko, 0).push)).toBeGreaterThan(push + 15);
    expect(rangeWidth(res.push[0])).toBeGreaterThan(push);
  });
  it('a deep caller answers the real shove: 25bb behind a 12bb shove over short stacks', () => {
    const g = table([5, 12, 3, 25, 6, 9]), { res, call } = width(g, 1);
    expect(rangeWidth(res.call[1][3])).toBeGreaterThan(45);
    expect(call[3]).toBeLessThan(25);
    expect(rangeWidth(realStrategy(g, res).call[1][3])).toBeLessThan(30);
  });
  it('keeps the rows of the solve (no row for the big blind, who never opens), and nothing where one caller is the story', () => {
    const g = table(Array(8).fill(3)), res = solveMultiPushFold(m, g, { evs: false });
    expect(realStrategy(g, res).push).toHaveLength(7);
    expect(shortStrategy(g, res, 0)!.push).toHaveLength(7);
    expect(shortStrategy(g, res, 0)).toBe(shortStrategy(g, res, 0));
    const deep = table(Array(8).fill(14));
    expect(shortStrategy(deep, solveMultiPushFold(m, deep, { evs: false }), 0)).toBeNull();
  });
});

describe('a call with players behind', () => {
  it('ICM and bounties: the share needed is there too, marked as chips only', () => {
    const g = table(Array(6).fill(4), { bounty: { units: Array(6).fill(1), share: 0.5, progressive: 0.5, buyIn: 20 } } as never), r = studyReport(m, g, solveMultiPushFold(m, g, { evs: true }), call(2, 0));
    expect(explainDecision(r, cls('K9s'), g.bounty!.units, 2).join(' ')).toMatch(/cần [\d.]+% để hoà vốn nếu chỉ tính chip \(nhiều người vào/);
  });
  it('8bb: the seats behind cost the first caller more than they cost the shover (one caller: A9o and 44 look fine)', () => {
    const g = table(Array(8).fill(8)), res = solveMultiPushFold(m, g, { evs: true }), r = studyReport(m, g, res, call(1, 0)), one = studyReport(m, g, res, call(1, 0), { many: false });
    for (const h of ['A9o', '44']) { expect(one.diffBb[cls(h)]).toBeGreaterThan(0.2); expect(r.diffBb[cls(h)]).toBeLessThan(-0.1); }
    expect(studyReport(m, g, res, open(0)).many).toBeUndefined();
  });
  it('the share of the pots and the share needed give the verdict of the EV', () => {
    const g = table(Array(8).fill(4)), r = studyReport(m, g, solveMultiPushFold(m, g, { evs: true }), call(3, 0));
    for (let h = 0; h < 169; h++) if (Math.abs(r.diffBb[h]) > 0.01) expect(r.equity[h] > r.needShare![h]).toBe(r.diffBb[h] > 0);
    expect(r.vsShove![cls('AA')]).toBeGreaterThan(r.equity[cls('AA')]);
  });
  it('with bounties a second caller comes in at 8bb too: the shover meets more hands', () => {
    const g = table(Array(8).fill(8), { bounty: { units: Array(8).fill(1), share: 0.5, progressive: 0.5, buyIn: 20 } } as never), res = solveMultiPushFold(m, g, { evs: false });
    const pko = manyCallers(g, res, open(0), 3000)!, plain = manyCallers({ ...g, bounty: undefined }, res, open(0), 3000)!;
    expect(pko.equity[cls('AA')]).toBeLessThan(plain.equity[cls('AA')] - 0.02);
  });
});

describe('a fold with players behind', () => {
  const s = { action: 'fold', best: 'play', grade: 'mistake' } as DrillScore, r = { node: call(2, 0), stacks: [4, 4, 4, 4, 4] };
  it('is not graded milder when those players were counted', () => {
    expect(softFold(s, r).grade).toBe('inaccuracy');
    expect(softFold(s, { ...r, many: true }).grade).toBe('mistake');
  });
  it('has no note then', () => {
    expect(pushFoldNote(r.stacks, r.node)).toMatch(/fold hết/);
    expect(pushFoldNote(r.stacks, r.node, false, true)).toBeNull();
    expect(pushFoldNote(r.stacks, r.node, true, true)).toMatch(/all-in lại/);
  });
});
