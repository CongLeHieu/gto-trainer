// B-58 "Bàn của tôi": the push/fold node rule, degenerate nodes, the table plan, table spots, records and replays.
import { describe, expect, it } from 'vitest';
import { openShoveOk, pushFoldNodeOk, pushFoldSkip } from '../src/lib/drill';
import { isDegenerate, pickDrillNodes, StudyNode } from '../src/lib/study';

const open = (hero: number): StudyNode => ({ action: 'open', hero, opener: hero });
const call = (hero: number, opener: number): StudyNode => ({ action: 'call', hero, opener });

describe('pushFoldNodeOk (AC 4 open-rule fixture, call rule)', () => {
  const t = [15, 30, 20, 45, 12, 8]; // 6-max, action order UTG HJ CO BTN SB BB
  it('BTN 45bb with 12 / 8 behind: open allowed (BTN exception, eff 12)', () => {
    expect(pushFoldSkip(t, open(3))).toBeNull();
  });
  it('CO 20bb with the 45bb BTN behind: eff 20 > 12 → openDepth', () => {
    expect(pushFoldSkip(t, open(2))).toBe('openDepth');
  });
  it('the same table with the CO at 30bb: heroDeep', () => {
    expect(pushFoldSkip([15, 30, 30, 45, 12, 8], open(2))).toBe('heroDeep');
  });
  it('UTG 15bb: openDepth (eff 15 > 12)', () => {
    expect(pushFoldSkip(t, open(0))).toBe('openDepth');
  });
  it('an effective stack over 20bb excludes even the BTN / SB (heroDeep)', () => {
    expect(pushFoldSkip([10, 10, 10, 45, 30, 8], open(3))).toBe('heroDeep');
  });
  it('call nodes: the shover must be ≤ 20bb; the hero may be deeper', () => {
    expect(pushFoldNodeOk(t, call(3, 0))).toBe(true); // 45bb BTN vs a 15bb UTG
    expect(pushFoldSkip(t, call(5, 3))).toBe('deep'); // vs the 45bb BTN
    expect(pushFoldSkip(t, call(5, 1))).toBe('deep'); // vs the 30bb HJ
  });
  it('with every stack ≤ 20bb it agrees with openShoveOk (random drill unchanged)', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2000; i++) {
      const n = [2, 6, 7, 8, 9][i % 5];
      const st = Array.from({ length: n }, () => 2 + Math.round(rand() * 36) / 2);
      for (let h = 0; h < n - 1; h++) expect(pushFoldNodeOk(st, open(h))).toBe(openShoveOk(st, h));
      for (let h = 1; h < n; h++) for (let k = 0; k < h; k++) expect(pushFoldNodeOk(st, call(h, k))).toBe(true);
    }
  });
});

describe('isDegenerate / pickDrillNodes(…, skipDegenerate)', () => {
  const rep = (f: number, mode: 'chipEV' | 'icm') => ({ rare: false, forced: false, freq: new Array<number>(169).fill(f), mode });
  const mixed = (mode: 'chipEV' | 'icm') => ({ ...rep(0, mode), freq: Array.from({ length: 169 }, (_, h) => (h < 20 ? 1 : 0)) });
  it('all-play is degenerate in both modes; all-fold only in chipEV', () => {
    expect(isDegenerate(rep(1, 'chipEV'))).toBe(true);
    expect(isDegenerate(rep(0.996, 'icm'))).toBe(true);
    expect(isDegenerate(rep(0, 'chipEV'))).toBe(true);
    expect(isDegenerate(rep(0.004, 'icm'))).toBe(false);
    expect(isDegenerate(mixed('chipEV'))).toBe(false);
    expect(isDegenerate({})).toBe(false);
  });
  it('an all-fold ICM report is kept, an all-fold chipEV report skipped (only with the flag)', () => {
    const nodes = [call(5, 0), call(5, 1), call(5, 2)];
    const chipFold = rep(0, 'chipEV'), icmFold = rep(0, 'icm'), allIn = rep(1, 'icm');
    const reps = [chipFold, allIn, icmFold];
    expect(pickDrillNodes(nodes, (n) => reps[n.opener], 3, true)).toEqual([icmFold]);
    expect(pickDrillNodes(nodes, (n) => reps[n.opener], 3)).toEqual(reps);
  });
});
