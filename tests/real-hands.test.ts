import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../src/lib/dailyPlan';
import { heroPreflopSpots, parseHand } from '../src/lib/handHistory';
import { planSpot, type HhResult, type HhScore } from '../src/lib/hhAnalysis';
import { GROUP_KEYS } from '../src/lib/leaks';
import { joinReal, playedAt, readRealHands, type RealDecision, realDecisions, realLeaks, realWorst, SHORT_BAND } from '../src/lib/realHands';

const fx = (f: string) => readFileSync(new URL(`fixtures/hh/${f}`, import.meta.url), 'utf8').trim();
const result = (text: string, score: Partial<HhScore>): HhResult[] => {
  const hand = parseHand(text);
  return heroPreflopSpots(hand).map((spot) => {
    const plan = planSpot(hand, spot);
    return { hand, spot, plan, result: plan.model === null ? plan : { lossBb: 0, freqChosen: 1, grade: 'best', chosen: 'Raise', best: 'Raise', bestAction: 'raise', notes: [], ...score } };
  });
};
const row = (p: Partial<RealDecision> & { i: number }): RealDecision => {
  const { i, ...rest } = p;
  return {
    hand_no: `h${i}`, seq: 0, played_at: new Date(Date.UTC(2027, 0, 1, 0, i)).toISOString(), src: 'preflop', kind: 'vsRaise', band: '25–30bb', hand: 'KTo', action: 'call', best: 'fold', grade: 'mistake', ev_loss_bb: 0.5, model: 'chip',
    spot: { position: 'BTN', players: 8, stack: 27, cards: 'Kh Td', act: 'Call', bestAct: 'Fold', tournament: 't' }, created_at: '2027-01-01T05:00:00.000Z', ...rest,
  };
};

describe('real hands in the training plan (T-8b)', () => {
  it('keeps the scored decisions only, without opponents, and reads them back', () => {
    const text = fx('ps-bbante.txt'), rows = realDecisions([...result(text, { icm: true }), ...result(fx('ps-pko.txt'), {})]);
    expect(rows).toHaveLength(1); // the limped pot is not scored
    expect(rows[0]).toMatchObject({ hand_no: parseHand(text).handId, seq: 0, src: 'preflop', kind: 'rfi', band: '15–20bb', action: 'raise', best: 'raise', model: 'icm', played_at: '2024-03-11T22:00:01.000Z' });
    expect(JSON.stringify(rows)).not.toContain('p1');
    expect(readRealHands(JSON.parse(JSON.stringify(rows)))).toEqual(rows);
    expect(readRealHands([{ ...rows[0], grade: 'x' }, { ...rows[0], ev_loss_bb: -1 }, { ...rows[0], kind: 'toString' }, null, { ...rows[0], band: '<b>' }])).toEqual([]);
    expect(realDecisions(result(fx('gg-bounty.txt'), { bestAction: 'allin' }))[0].band).toBe(SHORT_BAND);
  });
  it('reads the header clock, and a decision imported twice counts once, as scored last', () => {
    expect(playedAt('2024/3/1 5:07:09 ET')).toBe('2024-03-01T05:07:09.000Z');
    expect(playedAt('hôm qua')).toBeNull();
    const a = row({ i: 1 }), b = row({ i: 2 }), again = { ...a, model: 'icm' as const, ev_loss_bb: 0 };
    expect(joinReal([a, b], [again])).toEqual([b, again]);
    expect(joinReal([a], [b], 1)).toEqual([b]);
  });
  it('names a repeated mistake, and the drill for it leads the day', () => {
    const good = (i: number) => row({ i, kind: 'rfi', grade: 'best', best: 'call', ev_loss_bb: 0 });
    const rows = [1, 2, 3, 4, 5, 6].map((i) => row({ i, ...(i > 3 ? { grade: 'best', best: 'call', ev_loss_bb: 0 } : {}) })).concat([7, 8, 9, 10, 11].map(good));
    const [l, ...rest] = realLeaks(rows);
    expect(rest).toEqual([]);
    expect(l).toMatchObject({ key: 'preflop|vsRaise|25–30bb', group: 'preflop|vsRaise|25–30bb', n: 6, mistakes: 3, dir: 'loose', share: 1, few: true });
    expect(GROUP_KEYS.has(l.group!)).toBe(true);
    expect(realWorst(rows)).toHaveLength(3);
    const push = [1, 2, 3, 4, 5].map((i) => row({ i, src: 'pushfold', kind: 'vsJam', band: '7–10bb', action: 'fold', best: 'call' }));
    expect(realLeaks(push)[0]).toMatchObject({ group: 'pushfold|call|7–10bb', dir: 'tight' });
    expect(realLeaks(push.map((r) => ({ ...r, src: 'preflop' as const, kind: 'vsRaise' as const, band: SHORT_BAND })))[0].group).toBeNull(); // no drill deals it
    expect(buildPlan([], [], 20000, {}, [l.group!]).steps.map((s) => (s.type === 'focus' ? s.group : s.type))).toEqual([l.group, 'free']);
    expect(buildPlan([], [], 20000, { group: () => false }, [l.group!]).steps.every((s) => s.type === 'free')).toBe(true);
  });
});
