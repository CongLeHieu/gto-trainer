// QA round B-44b fixes (qa/reports/B-44b/fixer.md): ICM single-raised pots carry stack risk (P-1), the full backward
// ICM chain for the last openers (P-2), cached fold-value chains (R-3), ICM requests fail fast without the grid (R-4),
// and the chipEV ↔ ICM comparison when chipEV never / rarely reaches the node (T-2) or the ranges differ (P-6).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { PreflopGame, PreflopNodeSolution, PreflopOpenerResult, resultProfile, solvePreflopOpener } from '../src/lib/preflop';
import { preflopFoldChainNeed, preflopFoldValue, preflopIcmFullChain, preflopIcmGame, preflopIcmPayoff } from '../src/lib/preflopIcm';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { ICM_GRID_FAILED, preflopService } from '../src/lib/preflopService';
import { icmComparison, IcmComparison, icmComparisonText, icmOffText, icmSituationText, preflopReport } from '../src/lib/preflopStudy';
import { allSeatedMsg } from '../src/lib/tournament';
import { defaultPlayersLeft, defaultSettings, TournamentSettings } from '../src/lib/tournament';
import { m } from './helpers';
import { fmtInt } from '../src/lib/format';

const settingsAt = (patch: Partial<TournamentSettings>): TournamentSettings => {
  const s = { ...defaultSettings(), ...patch };
  return { ...s, playersLeft: defaultPlayersLeft(s) };
};
const icmOf = (s: TournamentSettings, stackBb: number) => {
  const r = preflopIcmGame(s, stackBb);
  if (!('game' in r)) throw new Error(r.reason);
  return r.game;
};
/** % of the 1326 hands that do not fold at a responder node (call + 3-bet + jam). */
const defence = (node: PreflopNodeSolution) =>
  100 - (100 * HAND_CLASSES.reduce((x, h, i) => x + node.freq[node.actions.indexOf('fold')][i] * h.combos.length, 0)) / 1326;

describe('P-1: ICM single-raised pots carry stack risk', () => {
  const s = settingsAt({ tableSize: 9, stage: 'finalTable' });
  // Before the fix the BB defended MORE under ICM than in chipEV at the final table (15bb vs BTN 70.3 → 74.0%, 20bb vs
  // SB 61.6 → 68.3%): a called SRP never risked the chips behind. Equal stacks: total defence must not rise under ICM.
  it.each([[15, 6], [20, 7]])('final table %ibb, opener %i: the BB defends no wider under ICM than in chipEV', (stackBb, k) => {
    const g: PreflopGame = { n: 9, stackBb, ante: s.ante, openBb: s.open.openBb };
    const chip = solvePreflopOpener(m, g, k);
    const pay = preflopIcmPayoff(icmOf(s, stackBb));
    const v = preflopFoldValue(m, g, k, (j) => resultProfile(solvePreflopOpener(m, g, j)), pay);
    const icm = solvePreflopOpener(m, g, k, { payoff: pay, foldValue: v });
    expect(icm.converged).toBe(true);
    expect(defence(icm.vsRaise[8]!)).toBeLessThan(defence(chip.vsRaise[8]!));
  }, 60_000);
});

describe('F-3: unreachable terminals are not evaluated under non-linear payoffs', () => {
  // Code review: the called single-raised pot of a responder who may not flat (flats 'bb': everyone but the BB) was still
  // evaluated (2 utilities per responder, each a new ICM stack multiset), though his call is never played.
  it('no utility of a called SRP won by the opener against a non-BB responder', () => {
    const calls: number[][] = [];
    const pay = { linear: false, util: (st: readonly number[]) => { calls.push([...st]); return Float64Array.from(st); } };
    const g: PreflopGame = { n: 6, stackBb: 20, ante: { type: 'none', amount: 0 }, openBb: 2 };
    solvePreflopOpener(m, g, 0, { payoff: pay, maxIterations: 1 });
    // UTG opens 2 into 1.5 dead, responder j calls, UTG wins the 5.5 pot: UTG 23.5, j 18 (no other terminal gives this).
    const srpWon = (st: number[]) => [1, 2, 3, 4].some((j) => Math.abs(st[0] - 23.5) < 1e-9 && Math.abs(st[j] - 18) < 1e-9);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter(srpWon)).toEqual([]);
  });
});

describe('P-2 / R-3: fold-value chains', () => {
  it('the full ICM chain is used for the last two openers before the SB, and is monotone', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((k) => preflopIcmFullChain(9, k))).toEqual([false, false, false, false, false, true, true, true]);
    expect(preflopIcmFullChain(6, 2)).toBe(true);
    expect(preflopIcmFullChain(6, 1)).toBe(false);
  });

  it('a memo gives the same fold value, stores every opener after k and serves later openers without recomputing', () => {
    const g: PreflopGame = { n: 6, stackBb: 20, ante: { type: 'bb', amount: 1 }, openBb: 2 };
    const pay = preflopIcmPayoff(icmOf(settingsAt({ tableSize: 6, stage: 'bubble' }), 20));
    const prof = new Map<number, ReturnType<typeof resultProfile>>();
    const calls: number[] = [];
    const later = (j: number) => {
      calls.push(j);
      if (!prof.has(j)) prof.set(j, resultProfile(solvePreflopOpener(m, g, j)));
      return prof.get(j)!;
    };
    const memo = new Map<number, Float64Array>();
    expect(preflopFoldChainNeed(6, 1, memo)).toEqual([2, 3, 4]);
    const a = preflopFoldValue(m, g, 1, later, pay, memo);
    const b = preflopFoldValue(m, g, 1, later, pay);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect([...memo.keys()].sort()).toEqual([1, 2, 3, 4]);
    calls.length = 0;
    // Opener 2 at the same table: cached, no later profile needed.
    expect(preflopFoldChainNeed(6, 2, memo)).toEqual([]);
    expect(preflopFoldValue(m, g, 2, later, pay, memo)).toBe(memo.get(2));
    expect(calls).toEqual([]);
    // Opener 0: only opener 1's profile (the chain starts at the cached value of opener 1).
    preflopFoldValue(m, g, 0, later, pay, memo);
    expect(calls).toEqual([1]);
  }, 60_000);

  describe('service', () => {
    const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
    const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), saveData: () => true, warn: () => undefined });
    const s = settingsAt({ tableSize: 6, stage: 'bubble' });
    const g: PreflopGame = { n: 6, stackBb: 20, ante: s.ante, openBb: s.open.openBb };
    const icm = icmOf(s, 20);

    it('BTN: the SB is ICM-solved (full chain, his answer cached on the way); UTG+1: later openers chipEV', async () => {
      const btn = await svc.getIcm(g, 3, icm);
      expect(btn.icm!.chain).toBe('icm');
      const sb = await svc.getIcm(g, 4, icm);
      expect(sb.cached).toBe(true);
      // The BTN's fold value is the SB's ICM answer: the same as a lib chain with the SB ICM-solved.
      const pay = preflopIcmPayoff(icm);
      const walk = preflopFoldValue(m, g, 4, () => { throw new Error('unused'); }, pay);
      const sbSolve = solvePreflopOpener(m, g, 4, { payoff: pay, foldValue: walk });
      const v = preflopFoldValue(m, g, 3, () => resultProfile(sbSolve), pay);
      const btnLib = solvePreflopOpener(m, g, 3, { payoff: pay, foldValue: v });
      expect(maxOpenDiff(btn, btnLib)).toBeLessThan(1e-9);
      const utg1 = await svc.getIcm(g, 1, icm);
      expect(utg1.icm!.chain).toBe('chipEV');
    }, 120_000);
  });

  it('R-4: an ICM request whose grid file cannot be loaded fails fast with a clear message (no silent chipEV solves)', async () => {
    const svc = preflopService({ m, fetchFile: async () => { throw new Error('offline'); }, saveData: () => true, warn: () => undefined });
    const s = settingsAt({ tableSize: 6, stage: 'bubble' });
    const g: PreflopGame = { n: 6, stackBb: 20, ante: s.ante, openBb: s.open.openBb };
    const t0 = performance.now();
    await expect(svc.getIcm(g, 0, icmOf(s, 20))).rejects.toThrow(ICM_GRID_FAILED);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

const maxOpenDiff = (a: PreflopOpenerResult, b: PreflopOpenerResult) => {
  let d = 0;
  a.open.freq.forEach((row, i) => row.forEach((f, h) => (d = Math.max(d, Math.abs(f - b.open.freq[i][h])))));
  return d;
};

describe('T-2 / P-6: comparison text', () => {
  const base: IcmComparison = {
    rows: [{ action: 'fold', icm: 31.1, chip: 0 }, { action: 'call', icm: 68.9, chip: 100 }], moved: [], movedCount: 0, chipFreq: [],
    chipReach: 'ok', chipPct: 1, ownRanges: false,
  };
  it('a rarely reached chipEV node says so instead of percentages over a handful of combos', () => {
    const t = icmComparisonText({ ...base, chipReach: 'rare', chipPct: 0.003 }, 'vs5bet');
    expect(t).toMatch(/chipEV hiếm khi đến tình huống này \(0\.3% tay\)/);
    expect(t).not.toMatch(/100\.0%/);
  });
  it('an unreached chipEV node says chipEV does not reach it', () => {
    expect(icmComparisonText({ ...base, chipReach: 'none', chipPct: 0 }, 'vs5bet')).toMatch(/chipEV không đến được tình huống này/);
  });
  // Code review: chipReach used PREFLOP_REACH_EPS (0.005) for 'none' and chip.rare (RARE_NODE 0.001) for 'rare', so
  // 'rare' was unreachable and a node reached by 0.1–0.5% of hands was called "never reached".
  it('icmComparison: < RARE_NODE is none, below one grid step is rare, else ok', () => {
    const s6 = settingsAt({ tableSize: 6 });
    const g: PreflopGame = { n: 6, stackBb: 20, ante: s6.ante, openBb: s6.open.openBb };
    const node = { kind: 'vsJam' as const, hero: 5, opener: 3 };
    const r = preflopReport(solvePreflopOpener(m, g, 3), node);
    const at = (openerFreq: number) => icmComparison(r, { ...r, openerFreq, rare: openerFreq < 0.001 });
    expect(at(0.0005).chipReach).toBe('none');
    expect(at(0.003).chipReach).toBe('rare');
    expect(at(0.2).chipReach).toBe('ok');
  }, 30_000);
  it('after the hero\'s own action the line says the two reaching ranges differ', () => {
    expect(icmComparisonText({ ...base, ownRanges: true }, 'vs3bet')).toMatch(/range đến được tình huống trong từng mô hình/);
  });
});

describe('T-1 / U-5 / U-7 / P-3: ICM copy', () => {
  it('the off reason has one "ICM không áp dụng:" prefix, and the stack reason names the grid stacks', () => {
    const sat = settingsAt({ eventType: 'satellite', seats: 20, fieldSize: 200 });
    const msg = allSeatedMsg({ ...sat, playersLeft: 15 });
    expect(icmOffText(msg, true)).toBe(msg);
    expect(icmOffText('Không có bảng trả thưởng', true)).toBe('ICM không áp dụng: Không có bảng trả thưởng');
    expect(icmOffText(null, true)).toBeNull();
    expect(icmOffText(null, false)).toBe('ICM chỉ có ở các mức stack tính sẵn — chọn 15, 20, 25, 30, 40, 50 hoặc 60bb.');
  });
  it('the ICM situation names the stage, players left, the uniform table stack and the field\'s average stack', () => {
    const s = settingsAt({ tableSize: 9, stage: 'bubble' });
    const t = icmSituationText(s, 25);
    expect(t).toContain(`còn ${fmtInt(s.playersLeft)}/${fmtInt(s.fieldSize)} người`);
    expect(t).toContain('bàn này stack đều 25bb');
    expect(t).toContain(`stack trung bình ${s.avgStackBb}bb`);
    // Final table: no other tables.
    expect(icmSituationText({ ...s, stage: 'finalTable', playersLeft: 9 }, 25)).not.toContain('bàn khác');
  });
});
