// Soi hand with payouts and bounties (B-100): lib/hhSetup.ts and the setup of analyzeSpot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heroPreflopSpots, parseHand } from '../src/lib/handHistory';
import { analyzeSpot, type HhScore, type HhSolvers } from '../src/lib/hhAnalysis';
import { handBounties, handSettings, type HhSetup, isBountyHand, levelsOf, setupErrors, setupGame, setupModel } from '../src/lib/hhSetup';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { studyReport } from '../src/lib/study';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { m, solve } from './helpers';

const fx = (f: string) => readFileSync(new URL(`./fixtures/hh/${f}`, import.meta.url), 'utf8');
const BBA = fx('ps-bbante.txt'), PKO = fx('ps-pko.txt'), GG = fx('gg-bounty.txt');
const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), warn: () => undefined });
const solvers: HhSolvers = {
  pushFold: async (g, node) => studyReport(m, g, solve(g), node),
  preflop: (g, k, icm) => (icm ? svc.getIcm(g, k, icm, undefined, true) : svc.get(g, k)),
};
const base = withEventType(withFieldSize(sitePreset('stars'), 1000), 'freezeout');
const near: HhSetup = { settings: { ...base, avgStackBb: 20 }, playersLeft: base.payouts.length + 3, icm: true, fromBb: 0 };
const run = async (t: string, u?: HhSetup) => { const h = parseHand(t); return analyzeSpot(h, heroPreflopSpots(h)[0], solvers, u); };

const SHOVED = BBA.replace('$10+$1 USD', '$5+$5+$1 USD').replace(/in chips\)/g, 'in chips, $5 bounty)').replace('Seat 1: p1 (30000', 'Seat 1: p1 (9000').replace('$5 bounty', '$10 bounty')
  .replace('p1: folds\np3: folds\nHero: raises 1200 to 2400', 'p1: raises 7800 to 9000 and is all-in\np3: folds\nHero: calls 9000');

describe('the setup of a hand', () => {
  it('takes stacks, ante and bounties from the hand, the payouts and the players left from the player', () => {
    const h = parseHand(SHOVED), stacks = heroPreflopSpots(h)[0].stacksBb, s = handSettings(near, h, stacks);
    expect(handBounties(h)).toEqual([2, 1, 1, 1, 1]); // $10 against a start of $5
    expect(s).toMatchObject({ eventType: 'pko', playersLeft: near.playersLeft, bounty: { share: 0.5 }, ante: { type: 'bb', amount: 1 } });
    const g = setupGame(near, h, stacks, { icm: true, bounty: true });
    if ('reason' in g) throw new Error(g.reason);
    expect(g.game.stacks).toEqual(stacks); // action order kept
    expect(g.game.bounty!.units).toEqual([2, 1, 1, 1, 1]);
    expect(g.game.mode).toBe('icm');
  });
  it('knows a bounty event by its name, and then uses the stage\'s mean bounty', () => {
    const h = parseHand(GG);
    expect(isBountyHand(h)).toBe(true);
    expect(handBounties(h)).toBeNull();
    const g = setupGame({ ...near, icm: false }, h, heroPreflopSpots(h)[0].stacksBb, { icm: false, bounty: true });
    if ('reason' in g) throw new Error(g.reason);
    expect(new Set(g.game.bounty!.units).size).toBe(1);
    expect(g.game.bounty!.units[0]).toBeGreaterThan(1);
  });
  it('applies from the blinds the player names, and only where it changes something', () => {
    const h = parseHand(BBA), pko = parseHand(PKO);
    expect(setupModel(near, h)).toEqual({ icm: true, bounty: false });
    expect(setupModel({ ...near, fromBb: h.bb + 1 }, h)).toBeNull();
    expect(setupModel({ ...near, icm: false }, h)).toBeNull();
    expect(setupModel({ ...near, icm: false }, pko)).toEqual({ icm: false, bounty: true });
    expect(levelsOf([h, pko, h]).map((x) => x.bb)).toEqual([...new Set([h.bb, pko.bb])].sort((a, b) => a - b));
    expect(setupErrors(near)).toEqual([]);
    expect(setupErrors({ ...near, playersLeft: 1001 })).toHaveLength(1);
  });
  it('the stacks and bounties of the settings\' own table do not limit the players left', () => {
    const n = base.tableSize, pko = withEventType(base, 'pko');
    const own = { ...pko, stacks: Array<number>(n).fill(20), bounties: Array<number>(n).fill(1), buttonSeat: n, heroSeat: n };
    expect(setupErrors({ ...near, settings: own, playersLeft: 4 })).toEqual([]);
  });
});

describe('analyzeSpot with a setup', () => {
  const score = async (t: string, u?: HhSetup) => { const r = await run(t, u); expect(r.result).toHaveProperty('grade'); return { ...(r.result as HhScore), label: (r.plan as { modelLabel: string }).modelLabel }; };
  it('near the money a thin call of a shove is a fold, in chips it is fine, and a bounty pays for more', async () => {
    const t = SHOVED.replace('[7s 7c]', '[Ah 4h]'), chips = await score(t), icm = await score(t, near), bounty = await score(t, { ...near, icm: false });
    expect(chips.best).toBe('Call');
    expect(icm).toMatchObject({ best: 'Fold', icm: true });
    expect(icm.label).toContain('ICM + bounty, còn 153 người');
    expect(bounty.best).toBe('Call');
    expect(bounty.notes.join()).not.toContain('chưa tính giá trị bounty');
    const weak = t.replace('[Ah 4h]', '[Jh 8h]');
    expect((await run(weak)).result).toMatchObject({ model: null }); // chips say fold, the bounty may say call: not called an error
    expect(['Call', 'Fold']).toContain((await score(weak, { ...near, icm: false })).best); // with the bounty in it there is an answer
  });
  it('an open is solved at the hand\'s stacks with ICM: worth less than in chips', async () => {
    const ev = (r: HhScore) => r.options!.find((o) => o.label.startsWith('Raise'))!.ev, chips = await score(BBA), icm = await score(BBA, near);
    expect(icm.label).toMatch(/stack thật · 5 người .* ICM, còn 153 người$/);
    expect(ev(icm)).toBeLessThan(ev(chips));
  });
  it('a re-shove and a min-raise at 10–13bb are graded at the hand\'s stacks (were not covered)', async () => {
    const jj = await score(GG); // SB, 10bb, facing a 2.2bb open
    expect(jj).toMatchObject({ chosen: 'All-in', best: 'All-in', grade: 'best' });
    const raise = await score(BBA.replace('Hero (21600', 'Hero (14000'));
    expect(raise.label).toMatch(/stack thật/);
    expect(raise.chosen).toBe('Raise');
  });
});
