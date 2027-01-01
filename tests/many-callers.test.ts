// Push/fold with few bb and any number of callers (src/lib/manyCallers.ts, B-136).
import { describe, expect, it } from 'vitest';
import { pushFoldNote, softFold, type DrillScore } from '../src/lib/drill';
import { HAND_CLASSES } from '../src/lib/hands';
import { manyCallers } from '../src/lib/manyCallers';
import { solveMultiPushFold, type MultiGame } from '../src/lib/pushfoldMulti';
import { rangeWidth } from '../src/lib/shortRanges';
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
      expect(gap(shove.ev, ev.push[0])).toBeLessThan(0.12 * unit);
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
