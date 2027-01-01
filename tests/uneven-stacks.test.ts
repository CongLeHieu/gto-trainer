// Exercise "Stack lệch" (BACKLOG B-48b, docs/TRAINER.md §6.3).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { nodeDepth, preflopGameFromSettings, preflopReport, type PreflopNode, type PreflopReport } from '../src/lib/preflopStudy';
import { actionLabels, modelDoubt, pfdPrice, pfdPrompt, pfdSizes, usableReport } from '../src/lib/drillPreflop';
import { pfdDecision, pfdReplay, pfdSpotKey, pfdTail, readPfdDecision } from '../src/lib/drillPreflopHistory';
import { scorePfd } from '../src/lib/drillPreflopLevel';
import { HAND_BY_LABEL, HAND_CLASSES } from '../src/lib/hands';
import { preflopIcmGame } from '../src/lib/preflopIcm';
import { preflopService } from '../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage } from '../src/lib/tournament';
import { bountyOpen, bountyToCall, bountyTurned, drawUneven, oneAnswer, pickUneven, rareOpen, softBounty, softUneven, unevenClasses, unevenConfig, unevenSettings, unevenUnits } from '../src/lib/unevenStacks';
import { bountyPayoff } from '../src/lib/pushfoldMulti';
import { shippedTieMatrix } from './helpers';

const base = withStage(withFieldSize(sitePreset('gg'), 1000), 'mid'), freeze = withEventType(base, 'freezeout'), pko = withEventType(base, 'pko');
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: () => Promise.reject(new Error('no grid here')) });
const { kinds } = unevenConfig('chipEV');

describe('tables', () => {
  it('keep the seats in action order, with bounties only in a bounty event', () => {
    const st = [30, 12, 40, 25, 18, 50, 9, 22], t = unevenSettings(pko, st, [1, 2, 3, 4, 5, 6, 7, 8]);
    expect(preflopGameFromSettings(t, 0, true).stacks).toEqual(st);
    const g = preflopIcmGame(t, 0, true, { icm: false, bounty: true });
    expect('game' in g && g.game.bounty!.units).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(unevenSettings(freeze, st, [1, 2, 3, 4, 5, 6, 7, 8]).bounties).toBeUndefined();
  });
  it('a final table has the players left, not the seats of the table', () => {
    expect(drawUneven({ ...freeze, playersLeft: 5 }, rng(1)).stacks).toHaveLength(5);
  });
  it('every question has uneven stacks and real depths', () => {
    for (let i = 1; i <= 60; i++) {
      const t = drawUneven(freeze, rng(i)), g = preflopGameFromSettings(t, 0, true);
      for (const { node } of unevenUnits(t, kinds, false)) {
        const d = nodeDepth(g, node);
        expect(g.stacks![node.hero]).toBeGreaterThanOrEqual(10);
        expect(d).toBeLessThanOrEqual(60);
        if (node.kind === 'vsJam') expect(g.stacks![node.opener]).toBeLessThanOrEqual(15);
        else expect(d).toBeGreaterThanOrEqual(10);
      }
      expect(unevenUnits(t, kinds, true).every((u) => u.node.opener >= t.stacks!.length - 4)).toBe(true);
    }
    expect(pickUneven([], rng(1))).toBeNull();
  });
});

describe('questions', () => {
  // BTN opens from 40bb, the BB has 12bb: the re-shove of 10–14bb that the even-stack drill does not reach.
  const st = [30, 26, 40, 22, 35, 40, 18, 12];
  it('a 12bb BB re-shoves over an open; the price and the all-in are his own stack', async () => {
    const t = unevenSettings(freeze, st), g = preflopGameFromSettings(t, 0, true), node = { kind: 'vsRaise' as const, hero: 7, opener: 5 };
    const res = await svc.get(g, 5), x = usableReport(res, node, res.equities)!;
    expect(x.r.stackBb).toBe(12);
    expect(actionLabels(x.r)).toContain('All-in 11bb');
    expect(x.r.actions[x.r.best[HAND_BY_LABEL.get('A9o')!.index]]).toBe('allin');
    expect(pfdPrompt(8, node, pfdSizes(res, node), 12)).toContain('BB (12bb)');
    expect(pfdPrice(g, node, pfdSizes(res, node)).toCall).toBeCloseTo(1);
  }, 60000);
  it('over a short shove a bigger stack may go all-in again, and the prompt asks openly', async () => {
    const t = unevenSettings(freeze, [30, 26, 40, 8, 35, 30, 28, 25]), g = preflopGameFromSettings(t, 0, true), node = { kind: 'vsJam' as const, hero: 5, opener: 3 };
    const res = await svc.get(g, 3), r = preflopReport(res, node, res.equities);
    expect(r.actions).toEqual(['fold', 'call', 'allin']);
    expect(pfdPrompt(8, node, pfdSizes(res, node), 30, true)).toMatch(/bạn làm gì\?$/);
  }, 60000);
  /** The opener's sub-game on chips and with bounties, and what each seat's bounty is worth. */
  const both = async (stacks: number[], units: number[], opener: number) => {
    const t = unevenSettings(pko, stacks, units), g = preflopGameFromSettings(t, 0, true), pay = preflopIcmGame(t, 0, true, { icm: false, bounty: true });
    if ('reason' in pay) throw new Error(pay.reason);
    const chips = await svc.get(g, opener), res = await svc.getIcm(g, opener, pay.game, undefined, true);
    const at = (x: typeof res, kind: PreflopNode['kind'], hero: number) => preflopReport(x, { kind, hero, opener }, x.equities);
    return { chips, res, at, paid: pay.game.bounty!.units.map((u) => bountyPayoff(pay.game, u)), covers: (hero: number) => (p: number) => stacks[hero] >= stacks[p] };
  };
  const played = (r: PreflopReport) => 100 - r.summary[r.actions.indexOf('fold')].pct;
  it('the bounty of a shove he covers is in the answer, and the screen can say which calls it makes', async () => {
    const { chips, res, at, paid, covers } = await both([30, 26, 40, 22, 35, 12, 14, 30], [1, 1, 2, 1, 1, 1, 1, 1], 5), chip = at(chips, 'vsJam', 7), r = at(res, 'vsJam', 7), bb = bountyToCall(r, covers(7), paid);
    expect(bb).toBeCloseTo(paid[5], 9);
    expect(played(r)).toBeGreaterThan(played(chip) + 5);
    const turned = unevenClasses(r).filter((h) => bountyTurned(r, bb, h));
    expect(turned.length).toBeGreaterThan(5);
    expect(turned).not.toContain(HAND_BY_LABEL.get('AA')!.index);
    expect(bountyToCall(r, () => false, paid)).toBe(0); // covered by the shover: nothing to win
    expect(bountyOpen(r, covers(7), paid)).toBe(0); // no pot to play on
    expect(bountyOpen(at(res, 'rfi', 5), covers(5), paid)).toBe(0); // 12bb covers nobody behind
  }, 60000);
  it('whoever covers opens and defends wider, by about as much as published PKO ranges (GTO Wizard, 75 % of the field left)', async () => {
    // Opens of UTG+1 (25bb): 18 % without bounties, 21.8 % with; the HJ (53bb) plays 10.9 % and 19.7 % of his hands against them.
    const { chips, res, at } = await both([18.125, 25.125, 16.125, 53.125, 20.125, 37.125, 19.125, 12.125], [1, 1, 1, 1.5, 1, 1.5, 1, 1], 1);
    const open = [chips, res].map((x) => played(at(x, 'rfi', 1))), hj = [chips, res].map((x) => played(at(x, 'vsRaise', 3)));
    expect(open[1]).toBeGreaterThan(open[0] + 1);
    expect(open[1]).toBeLessThan(25);
    expect(hj[1]).toBeGreaterThan(hj[0] + 2);
    expect(hj[1]).toBeLessThan(25);
  }, 60000);
  it('the bounties he can win in a pot played on: everybody he covers who is in or still to act', () => {
    const stacks = [30, 30, 30, 12, 20, 15, 18, 50], paid = [1, 2, 3, 4, 5, 6, 7, 8], labels = stacks.map(String), covers = (p: number) => stacks[2] >= stacks[p];
    expect(bountyOpen({ node: { kind: 'vs3bet', hero: 2, opener: 2, responder: 7 }, labels }, covers, paid)).toBe(0); // the 50bb BB covers him, the others have folded
    expect(bountyOpen({ node: { kind: 'vs3bet', hero: 2, opener: 2, responder: 5 }, labels }, covers, paid)).toBe(6);
    expect(bountyOpen({ node: { kind: 'rfi', hero: 2, opener: 2 }, labels }, covers, paid)).toBe(7);
  });
  it('the decision keeps the table and is drilled again at it', async () => {
    const t = unevenSettings(pko, st, [1, 1, 2, 1, 1, 3, 1, 1]), g = preflopGameFromSettings(t, 0, true), node = { kind: 'vsRaise' as const, hero: 7, opener: 5 };
    const res = await svc.get(g, 5), r = preflopReport(res, node, res.equities), cls = HAND_BY_LABEL.get('A9o')!.index;
    const d = readPfdDecision(JSON.parse(JSON.stringify(pfdDecision({
      sessionId: 'x', node, stackBb: 15, model: 'chipEV', settings: t, cls, hard: false, actions: r.actions, labels: actionLabels(r), title: 'BB vs BTN', score: scorePfd(r, cls, 0).score, level: null,
      table: { stacks: st, bounties: [1, 1, 2, 1, 1, 3, 1, 1] },
    }))))!;
    expect(pfdTail(d)).toBe('12bb, stack lệch · chipEV + bounty');
    expect(JSON.stringify(d.spot).length).toBeLessThan(2000);
    const again = pfdReplay(pko, d);
    expect(again.changed).toBe(false);
    expect(again.uneven).toEqual({ bounty: true });
    expect(preflopGameFromSettings(again.settings, 0, true)).toEqual(g);
    expect(pfdReplay(freeze, d).changed).toBe(true);
    expect(pfdSpotKey(d)).not.toBe(pfdSpotKey({ ...d, spot: { ...d.spot, stacks: [...st.slice(0, 7), 13] } }));
    expect(readPfdDecision({ ...d, spot: { ...d.spot, stacks: [1, 2] } })).toBeNull();
  }, 60000);
});

describe('grades at the limits', () => {
  const A5 = HAND_BY_LABEL.get('A5o')!.index, J8 = HAND_BY_LABEL.get('J8s')!.index;
  /** A node where every hand has these EVs (bb, against fold). */
  const flat = (node: PreflopNode, actions: PreflopReport['actions'], ev: number[], stackBb = 30): PreflopReport => {
    const top = ev.indexOf(Math.max(...ev)), all = (x: number) => HAND_CLASSES.map(() => x);
    return { node, actions, stackBb, base: 'fold', labels: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'], evVsFold: ev.map(all), best: all(top), freq: ev.map((_, i) => all(+(i === top))),
      reach: null, equityVsOpener: null, summary: actions.map((action, i) => ({ action, combos: 0, pct: i === top ? 100 : 0 })) } as unknown as PreflopReport;
  };
  const grade = (r: PreflopReport, i: number, bounty: number) => softBounty(scorePfd(r, J8, i).score, r, bounty);
  const open: PreflopNode = { kind: 'rfi', hero: 4, opener: 4 }, face: PreflopNode = { kind: 'vsRaise', hero: 5, opener: 4 }, last: PreflopNode = { kind: 'vsJam', hero: 7, opener: 4 };
  it('a bounty to win after the flop makes a close fold or play an Inaccuracy, nothing more', () => {
    const r = flat(face, ['fold', 'call', 'raise', 'allin'], [0, -0.4, -0.7, -3]);
    expect(grade(r, 1, 6)).toMatchObject({ grade: 'inaccuracy', soft: true, bounty: true });
    expect(grade(r, 1, 0).bounty).toBeUndefined();
    expect(grade(r, 2, 6).bounty).toBeUndefined();
    expect(grade(r, 3, 6)).toMatchObject({ grade: 'blunder' });
    expect(grade(flat(face, ['fold', 'call', 'allin'], [0, 0.4, -1]), 0, 6)).toMatchObject({ grade: 'inaccuracy' });
    // Both play on: the bounty is not what decides. AA shoved for 40bb instead of raised stays what it is.
    expect(grade(flat(open, ['fold', 'raise', 'allin'], [0, 4, 3.5]), 2, 6).bounty).toBeUndefined();
  });
  it('an open that is a small part of what the opener plays is not asked about', () => {
    const open = (raise: number, allin: number) => ({ open: { actions: ['fold', 'raise', 'allin'], freq: [1 - raise - allin, raise, allin].map((x) => HAND_CLASSES.map(() => x)) } }) as unknown as Parameters<typeof rareOpen>[0];
    expect(rareOpen(open(0.08, 0.41), { kind: 'vsRaise', hero: 7, opener: 5 })).toBe(true);
    expect(rareOpen(open(0.3, 0.1), { kind: 'vsRaise', hero: 7, opener: 5 })).toBe(false);
    expect(rareOpen(open(0.08, 0.41), { kind: 'vsJam', hero: 7, opener: 5 })).toBe(false);
    expect(rareOpen(open(0.08, 0.41), { kind: 'vs3bet', hero: 5, opener: 5, responder: 7 })).toBe(true);
    expect(rareOpen(open(0.08, 0.41), { kind: 'rfi', hero: 5, opener: 5 })).toBe(false);
  });
  it('the small raise where the model shoves, and a thin fold in the SB, cost an Inaccuracy at most', () => {
    const labels = ['BTN', 'SB', 'BB'], ev = (...x: number[]) => x.map((v) => HAND_CLASSES.map(() => v)), score = (chosen: number, best: number, lossBb: number) => ({ chosen, best, ev: [], freq: [], lossBb, losses: [lossBb, lossBb, lossBb], stakeBb: 2, grade: 'mistake' as const });
    const open = { actions: ['fold', 'raise', 'allin'] as const, node: { kind: 'rfi' as const, hero: 1, opener: 1 }, labels };
    expect(softUneven(score(1, 2, 0.86), { ...open, actions: [...open.actions], evVsFold: ev(0, 0.4, 1.26) }, 0)).toMatchObject({ grade: 'inaccuracy', soft: true });
    expect(softUneven(score(1, 2, 0.86), { ...open, actions: [...open.actions], evVsFold: ev(0, -0.1, 0.76) }, 0).grade).toBe('mistake');
    const sb = { actions: ['fold' as const, 'call' as const], node: { kind: 'vsRaise' as const, hero: 1, opener: 0 }, labels };
    expect(softUneven(score(0, 1, 0.73), { ...sb, evVsFold: ev(0, 0.73) }, 0).grade).toBe('inaccuracy');
    const bb = { actions: ['fold' as const, 'call' as const], node: { kind: 'vsCall' as const, hero: 2, opener: 0, caller: 1 }, labels };
    expect(softUneven(score(1, 0, 0.4), { ...bb, evVsFold: ev(0, -0.4) }, 0).grade).toBe('inaccuracy');
    expect(softUneven(score(1, 0, 0.9), { ...bb, evVsFold: ev(0, -0.9) }, 0).grade).toBe('mistake');
    expect(softUneven(score(0, 1, 1.4), { ...sb, evVsFold: ev(0, 1.4) }, 0).grade).toBe('mistake');
  });
  it('a node with one answer is not asked', () => {
    const r = flat(last, ['fold', 'call', 'allin'], [0, 1, 0]), split = (a: number, b: number, c: number) => ({ ...r, summary: [a, b, c].map((pct, i) => ({ ...r.summary[i], pct })) });
    expect(oneAnswer(r)).toBe(true);
    expect(oneAnswer(split(1, 52, 47))).toBe(true); // nobody folds to the shove
    expect(oneAnswer(split(10, 50, 40))).toBe(false);
    expect(oneAnswer({ ...split(1, 52, 47), node: open })).toBe(false);
  });
  it('short blinds facing an open: the SB may fold a thin call, the BB may defend', () => {
    const at = (hero: number, ev: number, stackBb: number) => modelDoubt(flat({ kind: 'vsRaise', hero, opener: 4 }, ['fold', 'call', 'allin'], [0, ev, -2], stackBb), J8).ok;
    expect(at(6, 0.2, 11)).toContain('fold');
    expect(at(6, 0.3, 11)).not.toContain('fold');
    expect(at(6, 0.2, 30)).not.toContain('fold');
    expect(at(7, -0.45, 14)).toContain('call');
    expect(at(7, -0.55, 14)).not.toContain('call');
    expect(at(7, -0.45, 20)).not.toContain('call');
  });
});
