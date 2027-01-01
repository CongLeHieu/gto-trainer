// B-48: the settings' stacks and bounties in the preflop Study.
import { describe, expect, it } from 'vitest';
import { preflopIcmFullChain, preflopIcmGame, preflopIcmGameErrors, preflopIcmPayoff, preflopModelName } from '../src/lib/preflopIcm';
import { onPreflopGridFamily, preflopGridRef } from '../src/lib/preflopGrid';
import { preflopService } from '../src/lib/preflopService';
import { modelDoubt } from '../src/lib/drillPreflop';
import { HAND_CLASSES } from '../src/lib/hands';
import { shovesForShort, besideSeat, besideText, rareText, icmSituationText, missingNodeText, nodeDepth, nodeSolution, nodeTitle, preflopGameFromSettings, preflopNode, type PreflopNodeKind, preflopReport, sbText, shortSeats, villainOf } from '../src/lib/preflopStudy';
import { preflopGameErrors, preflopSizes, solvePreflopOpener } from '../src/lib/preflop';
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
  it('two stacks left at a 9-seat table: the SB is the button and raises to the open size', () => {
    const st = s([30, 40], { buttonSeat: 1 }), g = preflopGameFromSettings(st, 0, true);
    expect(preflopSizes(g, 0).open).toBe(st.open.openBb);
    expect(sbText(st, g.n)).toMatch(new RegExp(`^SB/BTN .* ${st.open.openBb}bb$`));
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
    expect(pct(preflopReport(icm, open), 'fold')).toBeLessThan(pct(preflopReport(icm.icm!.chipEv!, open), 'fold') - 5);
    expect(pct(preflopReport(icm, bb), 'fold')).toBeGreaterThan(pct(preflopReport(icm.icm!.chipEv!, bb), 'fold'));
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
    expect(pct(preflopReport(r, open), 'fold')).toBeLessThan(pct(preflopReport(r.icm!.chipEv!, open), 'fold') - 10);
    expect(preflopModelName(B)).toBe('chipEV + bounty');
  });
});

describe('a spot that short stacks rule out', () => {
  it('names the short seat and leads to a spot that exists', async () => {
    const kinds: PreflopNodeKind[] = ['vsRaise', 'vs3bet', 'vs3betJam', 'vs4bet', 'vs4betJam', 'vs5bet', 'vsCall', 'vsSqueeze', 'vsSqueezeJam', 'callVsSqueeze', 'callVsSqueezeJam', 'squeezeVsJam', 'squeezeVsCallJam', 'cold3bet', 'coldJam', 'vsIso', 'vsLimpJam', 'vsLimpRaise'];
    let missing = 0;
    for (const stacks of [[30, 30, 30, 3, 30, 2], [30, 30, 7, 30, 3, 30], [30, 30, 30, 30, 30, 6]]) {
      const st = { ...s(stacks), open: { ...defaultSettings().open, sb: 'limpRaise' as const } }, g = preflopGameFromSettings(st, 0, true);
      for (const k of [2, 3, 4]) {
        const res = solvePreflopOpener(shippedTieMatrix(), g, k, { target: 0, maxIterations: 1 });
        for (const kind of kinds) {
          const pick = (x: PreflopNodeKind, hero: number) => preflopNode(6, { kind: x, heroFromBb: 5 - hero, openerFromBb: 5 - k }, hero);
          for (let hero = 0; hero < 6; hero++) {
            const seen = new Set<PreflopNodeKind>();
            let node = pick(kind, hero);
            while (node.opener === k && !nodeSolution(res, node)) {
              missing++;
              expect(seen.has(node.kind), `${stacks} ${kind} k${k} hero ${hero}`).toBe(false);
              seen.add(node.kind);
              const t = missingNodeText({ kind: node.kind, stackBb: nodeDepth(g, node), hero: res.labels[node.hero], villain: res.labels[villainOf(node)], threeBet: !!res.vs3bet[node.responder ?? node.hero], players: 6, line: shortSeats(res, node) });
              expect(t.text).not.toMatch(/Thiết lập giải đang để SB chỉ raise/);
              node = pick(t.target, node.hero);
            }
          }
        }
      }
    }
    expect(missing).toBeGreaterThan(0);
  });
  it('later openers solved roughly for an early seat give the ranges of full solves', async () => {
    const st = pko([25, 40, 12, 18, 30]), g = preflopGameFromSettings(st, 0, true), ig = preflopIcmGame(st, 0, true, { icm: true, bounty: true });
    if (!('game' in ig)) throw new Error(ig.reason);
    const fresh = () => preflopService({ m: shippedTieMatrix(), fetchFile: () => Promise.reject(new Error('no grid here')) });
    const full = fresh();
    expect(preflopIcmFullChain(5, 0)).toBe(false);
    for (let j = 1; j < 4; j++) await full.get(g, j); // cached: used as they are
    const a = preflopReport(await fresh().getIcm(g, 0, ig.game), at(5, 'rfi', 0)), b = preflopReport(await full.getIcm(g, 0, ig.game), at(5, 'rfi', 0));
    for (const x of ['fold', 'raise', 'allin']) expect(Math.abs(pct(a, x) - pct(b, x))).toBeLessThan(1);
  });
  it('a big blind all-in from posting: the opener still answers a 3-bet and a shove, beside him (QA R4-2, R4-4)', async () => {
    const r = await svc.get(preflopGameFromSettings(s([30, 30, 2]), 30, true), 0), n3 = (kind: PreflopNodeKind, v = 1) => ({ ...at(3, kind, 0), responder: v });
    for (const kind of ['vs3bet', 'vs3betJam'] as const) {
      const rep = preflopReport(r, n3(kind), r.equities);
      expect(rep.beside).toBe(2);
      expect(pct(rep, 'fold')).toBeGreaterThan(25);
      expect(rep.evVsFold[1][0]).toBeGreaterThan(5); // AA
      if (kind === 'vs3bet') expect(rep.rare).toBe(false); // the SB 3-bets small here
    }
    expect(besideText(r, 2)).toContain('BB chỉ có 2bb');
    const none = missingNodeText({ kind: 'vs3bet', stackBb: 2, hero: 'BTN', villain: 'BB', threeBet: false, players: 3, line: shortSeats(r, n3('vs3bet', 2)) });
    expect(none).toMatchObject({ target: 'rfi' });
    expect(none.text).toContain('không lớn hơn cỡ open');
    expect(rareText({ node: at(3, 'vsRaise', 2, 0), labels: r.labels, stackBb: 2, stacks: [30, 30, 2], openerFreq: 0, reachFreq: 1 })).toContain('BTN gần như không open raise với stack 30bb');
  });
  it('a big blind whose all-in the open covers once the ante is paid: said at once, no link to another dead end', async () => {
    const bb = { ante: { type: 'bb' as const, amount: 1 } }, st = s([30, 30, 3], { ...bb, open: { ...defaultSettings().open, sb: 'limpRaise' } });
    const r = await svc.get(preflopGameFromSettings(st, 0, true), 0), node: ReturnType<typeof at> = { ...at(3, 'vs3bet', 0), responder: 2 };
    expect(nodeSolution(r, node)).toBeNull();
    expect(missingNodeText({ kind: 'vs3bet', stackBb: 3, hero: 'BTN', villain: 'BB', threeBet: false, players: 3, line: shortSeats(r, node) }).target).toBe('rfi');
    const sb = await svc.get(preflopGameFromSettings({ ...st, stacks: [30, 30, 2] }, 0, true), 1), jam = at(3, 'vsLimpJam', 1);
    expect(nodeSolution(sb, jam)).toBeNull();
    expect(missingNodeText({ kind: 'vsLimpJam', stackBb: 2, hero: 'SB', villain: 'BB', threeBet: false, players: 3, line: shortSeats(sb, jam) }).target).toBe('rfi');
  });
  it('a 3bb big blind who nearly always shoves is counted in; the solver profile keeps the line without him', async () => {
    const r = await svc.get(preflopGameFromSettings(s([40, 40, 40, 40, 40, 3]), 40, true), 3);
    expect(besideSeat(r, { kind: 'vs3bet', hero: 3, opener: 3, responder: 4 })).toBe(5);
    expect(r.vs3bet[4]).toBe(r.extra!['vs3bet+5:4']);
    expect(r.extra!['vs3bet:4']).toBeTruthy();
    const eq = await svc.get(preflopGameFromSettings(s([40, 40, 40, 40, 40, 40]), 40, true), 3);
    expect(besideSeat(eq, { kind: 'vs3bet', hero: 3, opener: 3, responder: 4 })).toBeNull();
    // The 4-bet all-in wins the folded 3-bet in full, so it is played, no more than at equal stacks.
    const jam = (x: typeof r) => pct(preflopReport(x, { kind: 'vs3bet', hero: 3, opener: 3, responder: 4 }, x.equities), 'allin');
    expect(jam(r)).toBeGreaterThan(5);
    expect(jam(r)).toBeLessThan(jam(eq));
  });
  it('a deep first-in shove is not called fine because of a short stack behind (QA R5-1)', async () => {
    const r = await svc.get(preflopGameFromSettings(s([30, 30, 8]), 30, true), 0), rep = preflopReport(r, at(3, 'rfi', 0), r.equities);
    expect(shovesForShort(rep)).toBe(true);
    HAND_CLASSES.forEach((_, h) => { if (rep.actions[rep.best[h]] !== 'allin') expect(modelDoubt(rep, h).ok).not.toContain('allin'); });
    const even = await svc.get(preflopGameFromSettings(s([30, 30, 30]), 30, true), 0);
    expect(shovesForShort(preflopReport(even, at(3, 'rfi', 0), even.equities))).toBe(false);
  });
});
