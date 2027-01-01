// Exercise "Stack lệch" (BACKLOG B-48b, docs/TRAINER.md §6.3).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { nodeDepth, preflopGameFromSettings, preflopReport } from '../src/lib/preflopStudy';
import { actionLabels, pfdPrice, pfdPrompt, pfdSizes, usableReport } from '../src/lib/drillPreflop';
import { pfdDecision, pfdReplay, pfdSpotKey, pfdTail, readPfdDecision } from '../src/lib/drillPreflopHistory';
import { scorePfd } from '../src/lib/drillPreflopLevel';
import { HAND_BY_LABEL } from '../src/lib/hands';
import { preflopIcmGame } from '../src/lib/preflopIcm';
import { preflopService } from '../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage } from '../src/lib/tournament';
import { bountyOpen, bountyTurned, drawUneven, heroHunted, pickUneven, softBounty, unevenClasses, unevenConfig, unevenSettings, unevenUnits, withBounty } from '../src/lib/unevenStacks';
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
  it('a bounty counts in the call of a shove he covers; elsewhere no hand that chips fold is dealt and a bolder answer costs little', async () => {
    const stacks = [30, 26, 40, 22, 35, 12, 14, 30], t = unevenSettings(pko, stacks, [1, 1, 2, 1, 1, 3, 1, 1]), g = preflopGameFromSettings(t, 0, true);
    const res = await svc.get(g, 5), at = (kind: 'rfi' | 'vsJam', hero: number) => preflopReport(res, { kind, hero, opener: 5 }, res.equities), covers = (hero: number) => (p: number) => stacks[hero] >= stacks[p];
    const chip = at('vsJam', 7), r = withBounty(chip, covers(7), 12), A5 = HAND_BY_LABEL.get('A5o')!.index, call = r.actions.indexOf('call');
    expect(r.evVsFold[call][A5] - chip.evVsFold[call][A5]).toBeCloseTo(12 * chip.equityVsOpener![A5], 9);
    expect(r.summary[0].pct).toBeLessThan(chip.summary[0].pct);
    expect(r.summary.reduce((x, y) => x + y.pct, 0)).toBeCloseTo(100, 6);
    expect(unevenClasses(r, false).filter((h) => bountyTurned(r, chip, h)).length).toBeGreaterThan(5);
    expect(withBounty(chip, () => false, 12)).toBe(chip); // covered by the shover: nothing to win
    const o = at('rfi', 5), open = bountyOpen(o, covers(5));
    expect(open).toBe(false); // 12bb covers nobody behind
  }, 60000);
  it('bounties left out of the answer cost an Inaccuracy at most, a clear fold stays a clear fold', async () => {
    // The CO (40bb) opens; the SB has 12bb and everybody covers him.
    const stacks = [30, 26, 40, 22, 40, 35, 12, 30], t = unevenSettings(pko, stacks), g = preflopGameFromSettings(t, 0, true);
    const res = await svc.get(g, 4), at = (hero: number) => preflopReport(res, { kind: 'vsRaise', hero, opener: 4 }, res.equities), covered = (hero: number) => (p: number) => stacks[p] >= stacks[hero];
    const sb = at(6), a = (r: typeof sb, x: string) => r.actions.indexOf(x as 'fold'), none = { open: false, hunted: false, icm: false, chip: null };
    expect(heroHunted(sb, covered(6))).toBe(true);
    const AA = HAND_BY_LABEL.get('AA')!.index, strong = scorePfd(sb, AA, a(sb, 'fold')).score;
    expect(softBounty(strong, sb, AA, { ...none, hunted: true })).toBe(strong); // not a thin all-in
    // Dealt: what chips play, and the folds a bounty does not change.
    const folds = (open: boolean) => unevenClasses(sb, open).filter((h) => sb.actions[sb.best[h]] === 'fold');
    expect(folds(true)).toContain(HAND_BY_LABEL.get('72o')!.index);
    expect(folds(true).length).toBeLessThan(folds(false).length);
    const trash = HAND_BY_LABEL.get('72o')!.index, wild = scorePfd(sb, trash, a(sb, 'allin')).score;
    expect(softBounty(wild, sb, trash, { ...none, open: true })).toBe(wild);
    const close = sb.best.findIndex((b, h) => sb.actions[b] === 'fold' && -sb.evVsFold[a(sb, 'allin')][h] > 0.35 && -Math.max(sb.evVsFold[a(sb, 'call')][h], sb.evVsFold[a(sb, 'allin')][h]) < 0.5), s = scorePfd(sb, close, a(sb, 'allin')).score;
    expect(softBounty(s, sb, close, none)).toBe(s);
    expect(softBounty(s, sb, close, { ...none, open: true })).toMatchObject({ grade: 'inaccuracy', soft: true, bounty: true });
  }, 60000);
  it('facing a 3-bet only the 3-bettor has a bounty to win: the seats behind have folded', async () => {
    const stacks = [30, 30, 30, 12, 20, 15, 18, 50], t = unevenSettings(pko, stacks), g = preflopGameFromSettings(t, 0, true), covers = (p: number) => stacks[2] >= stacks[p];
    const res = await svc.get(g, 2), at = (responder: number) => preflopReport(res, { kind: 'vs3bet', hero: 2, opener: 2, responder }, res.equities);
    expect(bountyOpen(at(7), covers)).toBe(false); // the 50bb BB covers him
    expect(bountyOpen(preflopReport(res, { kind: 'rfi', hero: 2, opener: 2 }, res.equities), covers)).toBe(true);
  }, 60000);
  it('the decision keeps the table and is drilled again at it', async () => {
    const t = unevenSettings(pko, st, [1, 1, 2, 1, 1, 3, 1, 1]), g = preflopGameFromSettings(t, 0, true), node = { kind: 'vsRaise' as const, hero: 7, opener: 5 };
    const res = await svc.get(g, 5), r = preflopReport(res, node, res.equities), cls = HAND_BY_LABEL.get('A9o')!.index;
    const d = readPfdDecision(JSON.parse(JSON.stringify(pfdDecision({
      sessionId: 'x', node, stackBb: 15, model: 'chipEV', settings: t, cls, hard: false, actions: r.actions, labels: actionLabels(r), title: 'BB vs BTN', score: scorePfd(r, cls, 0).score, level: null,
      table: { stacks: st, bounties: [1, 1, 2, 1, 1, 3, 1, 1] },
    }))))!;
    expect(pfdTail(d)).toBe('12bb, stack lệch · chipEV');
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
