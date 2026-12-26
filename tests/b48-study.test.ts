// B-48: the settings' stacks and bounties in the preflop Study.
import { describe, expect, it } from 'vitest';
import { preflopIcmGame, preflopIcmGameErrors, preflopIcmPayoff, preflopModelName } from '../src/lib/preflopIcm';
import { onPreflopGridFamily, preflopGridRef } from '../src/lib/preflopGrid';
import { preflopService } from '../src/lib/preflopService';
import { icmSituationText, nodeDepth, nodeTitle, preflopGameFromSettings, preflopNode, type PreflopNodeKind, preflopReport } from '../src/lib/preflopStudy';
import { preflopGameErrors } from '../src/lib/preflop';
import { defaultSettings, type TournamentSettings } from '../src/lib/tournament';
import { shippedTieMatrix } from './helpers';

const svc = preflopService({ m: shippedTieMatrix(), fetchFile: () => Promise.reject(new Error('no grid here')) });
// Button in seat 4: seats 1–6 are UTG … BB.
const s = (stacks: number[], more: Partial<TournamentSettings> = {}): TournamentSettings => ({
  ...defaultSettings(), tableSize: 9, stacks, buttonSeat: stacks.length - 2, stage: 'mid', fieldSize: 1000, playersLeft: 300, avgStackBb: 30, ...more,
});
const pko = (stacks: number[]) => s(stacks, { eventType: 'pko', bounty: { share: 0.5, progressive: 0.5 } });
const at = (n: number, kind: PreflopNodeKind, hero: number, opener = hero) =>
  preflopNode(n, { kind, heroFromBb: n - 1 - hero, openerFromBb: n - 1 - opener }, hero);
const pct = (r: ReturnType<typeof preflopReport>, a: string) => r.summary.find((x) => x.action === a)?.pct ?? 0;
const six = [25, 40, 12, 60, 18, 30];

describe('stacks of the settings in the preflop Study', () => {
  it('seats them from the button and never looks for them in the grid', () => {
    const g = preflopGameFromSettings({ ...s(six), buttonSeat: 1 }, 25, true);
    expect(g.stacks).toEqual([60, 18, 30, 25, 40, 12]); // seat 4 is first to act, seat 1 the button
    expect(g).toMatchObject({ n: 6, stackBb: 40 });
    expect(onPreflopGridFamily(g)).toBe(false);
    expect(preflopGridRef(g, 0)).toBeNull();
    expect(preflopGameFromSettings(s(six), 25).stacks).toBeUndefined();
    expect(preflopGameFromSettings({ ...s(six), stacks: undefined }, 25, true)).toMatchObject({ n: 9, stackBb: 25 });
  });
  it('allows a table of 3–5 and one stack above 100bb, not two', () => {
    expect(preflopGameErrors(preflopGameFromSettings(s([30, 20, 25, 40]), 0, true))).toEqual([]);
    expect(preflopGameErrors(preflopGameFromSettings(s([30, 220, 25]), 0, true))).toEqual([]);
    expect(preflopGameErrors(preflopGameFromSettings(s([130, 220, 25]), 0, true)).join()).toMatch(/hai người trên 100bb/);
  });
  it('names both stacks and measures a spot by the chips at stake', async () => {
    const g = preflopGameFromSettings(s(six), 0, true), res = await svc.get(g, 3), node = at(6, 'vsRaise', 4, 3), r = preflopReport(res, node);
    expect(nodeDepth(g, node)).toBe(18);
    expect(nodeDepth(g, at(6, 'rfi', 3))).toBe(30);
    expect(r.stackBb).toBe(18);
    expect(nodeTitle(r)).toBe('SB vs BTN open 2bb — SB 18bb, BTN 60bb — chipEV');
  });
  it('ICM on uneven stacks: the big stack attacks more, the middle one that he covers calls less', async () => {
    const st = s(six, { stage: 'finalTable', playersLeft: 6, avgStackBb: 185 / 6 }), g = preflopGameFromSettings(st, 0, true), ig = preflopIcmGame(st, 0, true);
    if (!('game' in ig)) throw new Error(ig.reason);
    expect(preflopIcmGameErrors(g, ig.game)).toEqual([]);
    const icm = await svc.getIcm(g, 3, ig.game), open = at(6, 'rfi', 3), bb = at(6, 'vsRaise', 5, 3);
    expect(pct(preflopReport(icm, open), 'fold')).toBeLessThan(pct(preflopReport(icm.icm!.chipEv, open), 'fold') - 5);
    expect(pct(preflopReport(icm, bb), 'fold')).toBeGreaterThan(pct(preflopReport(icm.icm!.chipEv, bb), 'fold'));
    expect(icmSituationText(st, 0, true)).toMatch(/theo stack từng ghế$/);
  });
  it('bounties count only with own stacks: whoever covers plays more hands', async () => {
    const st = pko(six), B = { icm: false, bounty: true }, g = preflopGameFromSettings(st, 0, true), ig = preflopIcmGame(st, 0, true, B), even = preflopIcmGame(st, 25, false, B);
    if (!('game' in ig) || !('game' in even)) throw new Error('no game');
    expect(even.game.bounty).toBeUndefined();
    const pay = preflopIcmPayoff(ig.game);
    expect(pay.linear).toBe(false);
    expect(pay.bounty!(2)).toBeGreaterThan(5);
    // The bounty in bb is what the winner of the last chips gets on top of them.
    const out = [25, 53.5, 0, 60, 17.5, 29];
    expect(pay.util(out, 1, 2)[1] - pay.util(out)[1]).toBeCloseTo(pay.bounty!(2), 9);
    const r = await svc.getIcm(g, 3, ig.game), open = at(6, 'rfi', 3);
    expect(pct(preflopReport(r, open), 'fold')).toBeLessThan(pct(preflopReport(r.icm!.chipEv, open), 'fold') - 10);
    expect(preflopModelName(B)).toBe('chipEV + bounty');
  });
});
