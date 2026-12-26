// B-48: a stack per seat in the preflop solver.
import { describe, expect, it } from 'vitest';
import { type PreflopGame, preflopGameErrors, preflopKey, preflopSeatValues, preflopWalkValue, resultProfile, tableDepth, solvePreflopOpener } from '../src/lib/preflop';
import { pctOf } from './helpers-b48';
import { HAND_CLASSES } from '../src/lib/hands';
import { shippedTieMatrix } from './helpers';

const m = shippedTieMatrix();
const g = (stacks: number[], more: Partial<PreflopGame> = {}): PreflopGame => ({ n: stacks.length, stackBb: tableDepth(stacks), stacks, ante: { type: 'bb', amount: 1 }, openBb: 2, ...more });
const uniform = (n: number, stackBb: number): PreflopGame => ({ n, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2 });
const fixed = { target: 0, maxIterations: 200 };

describe('a stack per seat', () => {
  it('equal stacks are the usual game, but for the 1bb side pot beside a big blind who paid the ante', () => {
    const a = solvePreflopOpener(m, g(new Array(6).fill(25)), 3), b = solvePreflopOpener(m, uniform(6, 25), 3);
    for (const i of [0, 1, 2]) expect(Math.abs(pctOf(a.open, i) - pctOf(b.open, i))).toBeLessThan(2);
  });
  it('heads-up only the shorter stack counts: 40bb against 16bb is played like 16bb each, the rest is never at risk', () => {
    const a = solvePreflopOpener(m, g([40, 16], { ante: { type: 'classic', amount: 0.125 } }), 0, fixed), b = solvePreflopOpener(m, { ...uniform(2, 16), ante: { type: 'classic', amount: 0.125 } }, 0, fixed);
    let d = 0;
    a.open.freq.forEach((f, i) => f.forEach((x, h) => { d = Math.max(d, Math.abs(x - b.open.freq[i][h]), Math.abs(a.open.ev[i][h] - 24 - b.open.ev[i][h])); }));
    expect(d).toBeLessThan(1e-6);
  });
  it('nobody wins or loses chips the others do not, side pots included', () => {
    const game = g([30, 8, 45, 20, 5, 12]);
    for (const k of [0, 2, 4]) {
      const r = solvePreflopOpener(m, game, k, { target: 0, maxIterations: 20 });
      const v = preflopSeatValues(m, game, k, resultProfile(r), { foldValue: preflopWalkValue(game) });
      expect(v.reduce((x, y) => x + y, 0)).toBeCloseTo(120, 6);
      expect(Math.min(...v)).toBeGreaterThan(0);
    }
  });
  it('a short SB does not shut the BB out of a shove (QA PB-1, R3-1)', () => {
    const r = solvePreflopOpener(m, g([30, 30, 30, 30, 2, 30]), 3), h = HAND_CLASSES.findIndex((c) => c.label === '72o'), jam = r.open.actions.indexOf('allin');
    expect(r.open.ev[jam][h] - r.open.ev[0][h]).toBeLessThan(-2);
    expect(100 - pctOf(r.open, 0)).toBeLessThan(55);
    expect(r.extra!['vsJamCall:4:5'].actions).toEqual(['fold', 'call']);
  });
  it('the call of a short all-in costs the all-in, no more (QA PB-2, R3-2)', () => {
    const r = solvePreflopOpener(m, g([30, 30, 30, 30, 2, 30]), 3), bb = r.calls.coldJam[4][5]!;
    expect(bb.actions).toEqual(['fold', 'call', 'allin']); // or over it, to play the button alone
    expect(pctOf(bb, 0)).toBeLessThan(15);
    expect(r.calls.vsColdCall[4][5]).toBeNull(); // the opener's 2bb already match it
  });
  it('a big blind whose last chips are posted has nothing to decide (QA PB-7)', () => {
    const r = solvePreflopOpener(m, g([30, 30, 30, 30, 30, 2]), 3);
    expect(r.vsJam[5]!.actions).toEqual(['call']);
    expect(r.vsRaise[5]!.actions).toEqual(['allin']);
  });
  it('a short BB is attacked with fewer weak hands and answers an open all-in or not at all', () => {
    const deep = solvePreflopOpener(m, uniform(6, 30), 3), short = solvePreflopOpener(m, g([30, 30, 30, 30, 30, 4]), 3);
    expect(short.vsRaise[5]!.actions).toEqual(['fold', 'allin']);
    expect(short.converged).toBe(true);
    expect(pctOf(short.open, 0)).toBeGreaterThan(pctOf(deep.open, 0) - 25);
    expect(pctOf(short.vsRaise[5]!, 1)).toBeGreaterThan(40);
  });
  it('a stack below the raise never makes the opener fold to it', () => {
    const r = solvePreflopOpener(m, g([30, 30, 30, 30, 30, 2.5]), 3, { target: 0, maxIterations: 60 });
    expect(r.vsResponderJam[5]).toBeNull();
  });
  it('is part of the key and checked', () => {
    expect(preflopKey(g([20, 30]), 0)).not.toBe(preflopKey(uniform(2, 30), 0));
    expect(preflopGameErrors({ ...uniform(6, 20), stacks: [20, 20] })).toEqual(['Cần stack của từng ghế']);
    expect(preflopGameErrors(g([20, 20, 20, 20, 20, 1]))).toHaveLength(1);
  });
});
