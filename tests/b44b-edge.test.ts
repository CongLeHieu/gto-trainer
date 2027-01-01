// B-44b edge cases (QA round B-44b, tester): ICM payoff invariants, the fold-value chain under ICM, getIcm edge inputs,
// and the chipEV ↔ ICM comparison when the chipEV answer never reaches the node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PreflopGame, PreflopOpenerResult, preflopWalkValue, resultProfile, solvePreflopOpener } from '../src/lib/preflop';
import { preflopFoldValue, preflopIcmGame, preflopIcmPayoff } from '../src/lib/preflopIcm';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { icmComparison, icmComparisonText, nodeSolution, preflopReport, PreflopNode } from '../src/lib/preflopStudy';
import { gameUtility, MultiGame } from '../src/lib/pushfoldMulti';
import { defaultPlayersLeft, defaultSettings, TournamentSettings } from '../src/lib/tournament';
import { m } from './helpers';

const settingsAt = (patch: Partial<TournamentSettings>): TournamentSettings => {
  const s = { ...defaultSettings(), ...patch };
  return { ...s, playersLeft: defaultPlayersLeft(s) };
};
const icmOf = (s: TournamentSettings, stackBb: number): MultiGame => {
  const r = preflopIcmGame(s, stackBb);
  if (!('game' in r)) throw new Error(r.reason);
  return r.game;
};
const sum = (a: ArrayLike<number>) => Array.from(a).reduce((x, y) => x + y, 0);
const maxDiff = (a: PreflopOpenerResult, b: PreflopOpenerResult) => {
  let d = 0;
  a.open.freq.forEach((row, i) => row.forEach((f, h) => (d = Math.max(d, Math.abs(f - b.open.freq[i][h])))));
  return d;
};

describe('gameUtility (ICM payoffs in bb-equivalents)', () => {
  const s = settingsAt({ tableSize: 6, stage: 'bubble' });
  const icm = icmOf(s, 20);

  it('at the table\'s own stacks the bb-equivalents add up to the chips on the table (chipValue = average chip value)', () => {
    const u = gameUtility(icm);
    expect(u.chipValue).toBeGreaterThan(0);
    expect(sum(u.util(icm.stacks))).toBeCloseTo(sum(icm.stacks), 6);
    // Equal stacks: every seat is worth its stack.
    for (const x of u.util(icm.stacks)) expect(x).toBeCloseTo(20, 6);
  });

  it('is increasing in a player\'s own stack and concave (a chip won is worth less than a chip lost)', () => {
    const u = gameUtility(icm);
    const base = icm.stacks.slice();
    const up = base.slice(); up[0] += 10; up[1] -= 10;
    const down = base.slice(); down[0] -= 10; down[1] += 10;
    const v0 = u.util(base)[0], vUp = u.util(up)[0], vDown = u.util(down)[0];
    expect(vUp).toBeGreaterThan(v0);
    expect(vDown).toBeLessThan(v0);
    expect(vUp - v0).toBeLessThan(v0 - vDown);
  });

  it('chipEV mode: utility is the stacks, chipValue 1, linear payoff', () => {
    const chip = { ...icm, mode: 'chipEV' as const };
    const u = gameUtility(chip);
    expect(u.chipValue).toBe(1);
    const st = [30, 10, 20, 20, 25, 15];
    expect(Array.from(u.util(st))).toEqual(st);
    expect(preflopIcmPayoff(chip).linear).toBe(true);
  });

  it('busting a player: his utility is 0 (he finishes out of the money on the bubble)', () => {
    const u = gameUtility(icm);
    const st = [40, 0, 20, 20, 20, 20];
    expect(u.util(st, 0, 1)[1]).toBeCloseTo(0, 9);
  });
});

describe('fold-value chain under ICM', () => {
  const g6: PreflopGame = { n: 6, stackBb: 20, ante: { type: 'bb', amount: 1 }, openBb: 2 };
  const s = settingsAt({ tableSize: 6, stage: 'finalTable', fieldSize: 6 });
  const pay = preflopIcmPayoff(icmOf(s, 20));
  const chip = new Map<number, PreflopOpenerResult>();
  const later = (k: number) => {
    if (!chip.has(k)) chip.set(k, solvePreflopOpener(m, g6, k));
    return resultProfile(chip.get(k)!);
  };

  it('the SB opener\'s fold value is the BB walk (no later opener)', () => {
    const v = preflopFoldValue(m, g6, g6.n - 2, later, pay);
    expect(Array.from(v)).toEqual(Array.from(preflopWalkValue(g6, pay)));
  });

  it('ICM fold values are finite, and the table\'s total is below the chips in play (ICM is concave: gambles lose value)', () => {
    for (const k of [0, 2, 3]) {
      const v = preflopFoldValue(m, g6, k, later, pay);
      for (const x of v) expect(Number.isFinite(x)).toBe(true);
      // Final table, nobody outside: Σ utility of any outcome ≤ total chips in bb-equivalents (equal at the start).
      expect(sum(v)).toBeLessThanOrEqual(6 * 20 + 1e-6);
      expect(sum(v)).toBeGreaterThan(6 * 20 - 3);
    }
  }, 60_000);
});

describe('service getIcm: edge inputs', () => {
  const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), saveData: () => true, warn: () => undefined });
  const s = settingsAt({ tableSize: 6, stage: 'bubble' });
  const g: PreflopGame = { n: 6, stackBb: 20, ante: s.ante, openBb: s.open.openBb };

  it('rejects the BB as opener (no sub-game) and a seat count mismatch', async () => {
    await expect(svc.getIcm(g, 5, icmOf(s, 20))).rejects.toThrow();
    await expect(svc.getIcm(g, 3, icmOf(settingsAt({ tableSize: 8, stage: 'bubble' }), 20))).rejects.toThrow(/stack/);
  });

  it('an equal ICM game passed as a new object is served from the cache (key by content, not identity)', async () => {
    const a = await svc.getIcm(g, 4, icmOf(s, 20));
    const b = await svc.getIcm(g, 4, JSON.parse(JSON.stringify(icmOf(s, 20))));
    expect(a.cached).toBe(false);
    expect(b.cached).toBe(true);
  }, 60_000);

  it('an ICM request in chipEV mode lands near the chipEV answer (linear payoff through the ICM path)', async () => {
    const r = await svc.getIcm(g, 3, { ...icmOf(s, 20), mode: 'chipEV' });
    expect(r.icm!.chipValue).toBe(1);
    expect(maxDiff(r, solvePreflopOpener(m, g, 3))).toBeLessThan(0.05);
  }, 60_000);
});

describe('icmComparison when the chipEV answer never reaches the node', () => {
  // QA B-44b: 8-max, mid stage (default settings), 40bb, LJ opens, BTN 3-bets, LJ 4-bets small, BTN 5-bet shoves.
  // On the first grid LJ never 4-bet small vs BTN at 40bb in chipEV; now he does a little, so the test takes those 4-bets out.
  const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), saveData: () => true, warn: () => undefined });
  const s = settingsAt({});
  const g: PreflopGame = { n: 8, stackBb: 40, ante: s.ante, openBb: s.open.openBb };
  const node: PreflopNode = { kind: 'vs5bet', hero: 2, opener: 2, responder: 5 };

  it('does not present an unreached chipEV node as "chipEV 0.0%" for every action', async () => {
    const res = await svc.getIcm(g, 2, icmOf(s, 40));
    const chip = structuredClone(res.icm!.chipEv!);
    const vs3 = chip.vs3bet[5]!, up = vs3.actions.indexOf('raise');
    vs3.freq[up].forEach((f, h) => { vs3.freq[0][h] += f; vs3.freq[up][h] = 0; });
    expect(nodeSolution(res, node)).not.toBeNull();
    expect(nodeSolution(chip, node)).not.toBeNull();
    const ri = preflopReport(res, node), rc = preflopReport(chip, node);
    // Preconditions of the scenario: reached under ICM, unreached under chipEV.
    expect(ri.rare).toBe(false);
    expect(rc.reachFreq).toBeLessThan(1e-6);
    const cmp = icmComparison(ri, rc);
    const chipTotal = sum(cmp.rows.map((r) => r.chip));
    const text = icmComparisonText(cmp, node.kind);
    // The chipEV percentages of a node's actions are shares of the hands reaching it: they add up to 100%, or the line
    // must say chipEV does not reach the node. Actual: "Fold 27.1% (chipEV 0.0%, +27.1) · Call 72.9% (chipEV 0.0%, +72.9)".
    const saysUnreached = /không đến|chipEV không/.test(text);
    expect(saysUnreached || Math.abs(chipTotal - 100) < 0.5, `${text} (Σ chipEV = ${chipTotal.toFixed(1)}%)`).toBe(true);
  }, 120_000);
});
