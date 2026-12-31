// Realism round 5 (qa/reports/realism-5/player.md): standard 3-bets and folds, the bubble's length, the resteal exercise, the way from an import into Study.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { modelDoubt, pfdUnits, scorePreflop, usableReport } from '../src/lib/drillPreflop';
import { scorePreflop as scoreImport, studyChoice, type PreflopPlan } from '../src/lib/hhAnalysis';
import type { PreflopGame } from '../src/lib/preflop';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { callNode, type PreflopNode, preflopReport } from '../src/lib/preflopStudy';
import { restealClasses, restealConfig, restealSide } from '../src/lib/resteal';
import { rng } from '../src/lib/cards';
import { bustRate, fieldBustRate } from '../src/lib/tourneyRun';
import { idx, shippedTieMatrix } from './helpers';

const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as unknown as Parameters<typeof preflopService>[0]);
const game = (stackBb: number): PreflopGame => ({ n: 8, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2 });
const at = async (stackBb: number, node: PreflopNode) => { const res = await service.get(game(stackBb), node.opener); return preflopReport(res, node, res.equities); };

describe('standard plays of strong players', () => {
  it('3-betting AQs, KQs, AJs, JJ, TT small over an open is right from 25 to 60bb (P-1)', async () => {
    const bad: string[] = [];
    for (const s of [25, 30, 40, 50, 60]) for (const [k, j] of [[0, 1], [2, 3], [2, 5], [4, 5], [5, 6], [5, 7]]) {
      const r = await at(s, { kind: 'vsRaise', hero: j, opener: k }), i = r.actions.indexOf('raise');
      for (const l of ['AQs', 'KQs', 'AJs', 'JJ', 'TT']) if (!['best', 'correct'].includes(scorePreflop(r, idx(l), i).grade)) bad.push(`${s} ${k}-${j} ${l}`);
    }
    expect(bad).toEqual([]);
  });
  it('folding AJs to a 30bb squeeze costs an Inaccuracy at most, folding TT does not get off so lightly (P-2)', async () => {
    const r = await at(30, callNode('callVsSqueezeJam', 3, 5, 6)), fold = r.actions.indexOf('fold');
    expect(scorePreflop(r, idx('AJs'), fold)).toMatchObject({ grade: 'inaccuracy', soft: true });
    expect(scorePreflop(r, idx('TT'), fold).grade).toBe('blunder');
  });
  it('names the play the solution makes best at 30bb: 77 in the SB goes all-in 97 % (P-8)', async () => {
    const r = await at(30, { kind: 'vsRaise', hero: 6, opener: 3 }), h = idx('77');
    expect(r.freq[r.best[h]][h]).toBeGreaterThan(0.5);
  });
  it('a hand the solution folds is no 3-bet because nobody 3-bets there (P-10)', async () => {
    const r = await at(20, { kind: 'vsRaise', hero: 6, opener: 4 });
    expect(modelDoubt(r, idx('K5o')).ok).not.toContain('raise');
  });
});

describe('imported hands', () => {
  const plan = (g: PreflopGame, node: PreflopNode, l: string, action: PreflopPlan['action']): PreflopPlan => ({ model: 'preflop', situation: 'vsRaise', cls: idx(l), notes: [], modelLabel: '', game: g, node, action });
  it('grades a call of an all-in also with a hand the solution would have shoved before (P-3)', async () => {
    const node = callNode('callVsSqueezeJam', 3, 5, 6), s = scoreImport(plan(game(20), node, 'TT', 'fold'), await at(20, node));
    expect(s).toMatchObject({ grade: 'blunder', best: 'Call' });
    expect((s as { options: unknown[] }).options).toHaveLength(2);
  });
  it('opens the same spot in Study only when the settings are the same game (P-7)', () => {
    const p = plan({ ...game(40), n: 6 }, { kind: 'vsRaise', hero: 4, opener: 2 }, 'AQs', 'call');
    expect(studyChoice(p, game(40))).toMatchObject({ stackBb: 40, kind: 'vsRaise', heroFromBb: 1, openerFromBb: 3 });
    expect(studyChoice(p, { ...game(40), openBb: 2.5 })).toBeNull();
    expect(studyChoice(p, { ...game(40), ante: { type: 'none', amount: 0 } })).toBeNull();
    expect(studyChoice(p, { ...game(40), n: 3 })).toBeNull();
    expect(studyChoice({ ...p, game: { ...p.game, stacks: [40, 40, 40, 40, 40, 40] } }, game(40))).toBeNull();
  });
});

it('the last places before the money take several hands (P-5)', () => {
  const tables = 18;
  expect(tables * fieldBustRate(10, 151, 150, tables)).toBeCloseTo(0.3, 9);
  expect(tables * fieldBustRate(10, 165, 150, tables)).toBeCloseTo(3, 9);
  expect(fieldBustRate(10, 500, 150, 60)).toBe(bustRate(10));
  expect(fieldBustRate(10, 150, 150, tables)).toBe(bustRate(10));
  expect(fieldBustRate(20, 151, 150, 1)).toBeLessThanOrEqual(bustRate(20));
});

describe('resteal exercise (R-4)', () => {
  it('deals all-ins and near misses, with every option of the solution', async () => {
    const units = pfdUnits(8, restealConfig('chipEV'), game);
    let spots = 0;
    for (const u of units.filter((x) => x.node.opener >= 3)) {
      const res = await service.get(game(u.stackBb), u.node.opener), x = usableReport(res, u.node, res.equities), c = x && restealClasses(x.r);
      if (!x || !c) continue;
      spots++;
      expect(x.r.actions).toEqual(expect.arrayContaining(['fold', 'call', 'allin']));
      const jam = x.r.actions.indexOf('allin');
      expect(c.jams.every((h) => x.r.best[h] === jam)).toBe(true);
      expect(c.others.some((h) => x.r.best[h] === jam)).toBe(false);
    }
    expect(spots).toBeGreaterThan(20);
    const rand = rng(1), side = Array.from({ length: 400 }, () => restealSide({ jams: [1], others: [2] }, rand)[0]);
    expect(side.filter((x) => x === 1).length).toBeGreaterThan(160);
  }, 60000);
});
