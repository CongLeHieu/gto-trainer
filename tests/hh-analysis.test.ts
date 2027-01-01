// Phase 7 part 2: hero preflop decisions of parsed hands mapped to the push/fold and preflop models, scored by EV loss.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heroPreflopSpots, parseHand } from '../src/lib/handHistory';
import { actionText, analyzeSpot, BOUNTY_NOTE, HhSolvers, planSpot, PreflopPlan, PushFoldPlan, situationLabel, summarize } from '../src/lib/hhAnalysis';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { studyReport } from '../src/lib/study';
import { m, solve } from './helpers';

const fx = (f: string) => readFileSync(new URL(`./fixtures/hh/${f}`, import.meta.url), 'utf8');
const BBA = fx('ps-bbante.txt');
const PKO = fx('ps-pko.txt');
const GG = fx('gg-bounty.txt');
const spots = (t: string) => { const h = parseHand(t); return { h, s: heroPreflopSpots(h) }; };
const plan1 = (t: string) => { const { h, s } = spots(t); return planSpot(h, s[0]); };

const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), warn: () => undefined });
const solvers: HhSolvers = {
  pushFold: async (g, node) => studyReport(m, g, solve(g), node),
  preflop: (g, k) => svc.get(g, k),
};

const SHOVE = BBA.replace('Hero: raises 1200 to 2400', 'Hero: raises 20400 to 21600 and is all-in');
const SHORT = BBA.replace('Seat 5: Hero (21600 in chips)', 'Seat 5: Hero (12000 in chips)').replace('Hero: raises 1200 to 2400', 'Hero: raises 10800 to 12000 and is all-in');
const VS_SHOVE = BBA.replace('Seat 1: p1 (30000 in chips)', 'Seat 1: p1 (12000 in chips)')
  .replace('p1: folds\np3: folds\nHero: raises 1200 to 2400', 'p1: raises 10800 to 12000 and is all-in\np3: folds\nHero: calls 12000');
const VS_RAISE = BBA.replace('p3: folds\nHero: raises 1200 to 2400', 'p3: raises 1200 to 2400\nHero: calls 2400');

describe('planSpot', () => {
  it('a BTN min-raise at 18bb, 5-handed, BB ante: preflop RFI at the 20bb 6-max grid game, with notes', () => {
    const p = plan1(BBA) as PreflopPlan;
    expect(p).toMatchObject({
      model: 'preflop', situation: 'rfi', action: 'raise',
      game: { n: 6, stackBb: 20, ante: { type: 'bb', amount: 1 }, openBb: 2 }, node: { kind: 'rfi', hero: 3, opener: 3 },
    });
    expect(p.notes).toEqual(['Stack hiệu dụng 18bb → lời giải 20bb, mọi stack bằng nhau', 'Bàn 5 người: dùng lời giải 6-max, coi các ghế đầu đã fold']);
  });
  it('first in, the model follows the stack, not the action: an 18bb BTN shove uses the grid (all-in), a 10bb one push/fold', () => {
    expect(plan1(SHOVE)).toMatchObject({ model: 'preflop', action: 'allin', modelLabel: 'Preflop 20bb · 6-max · BB ante 1bb' });
    const p = plan1(SHORT) as PushFoldPlan;
    expect(p).toMatchObject({
      model: 'pushfold', situation: 'rfi', action: 'play', node: { action: 'open', hero: 2, opener: 2 }, game: { ante: { type: 'bb', amount: 1 }, mode: 'chipEV' },
      modelLabel: 'Push/fold · stack thật · BB ante 1bb',
    });
    expect(p.game.stacks.map((x) => +x.toFixed(2))).toEqual([25, 20.83, 10, 11.67, 33.33]);
  });
  it('a call of a 10bb shove: push/fold call node', () => {
    expect(plan1(VS_SHOVE)).toMatchObject({ model: 'pushfold', situation: 'vsJam', action: 'play', node: { action: 'call', hero: 2, opener: 0 } });
  });
  it('facing an open raise: preflop vsRaise with the opener seat', () => {
    expect(plan1(VS_RAISE)).toMatchObject({ model: 'preflop', situation: 'vsRaise', action: 'call', node: { kind: 'vsRaise', hero: 3, opener: 2 } });
  });
  it('limped pots, 3-bets and short re-shoves are reported as not covered', () => {
    const { h, s } = spots(PKO);
    expect(planSpot(h, s[0])).toEqual({ model: null, reason: 'Pot đã có người limp: chỉ chấm BB gặp SB limp' });
    expect(planSpot(h, s[1]).model).toBeNull();
    expect((planSpot(h, s[1]) as { reason: string }).reason).toMatch(/đã có người limp/);
    expect((plan1(GG.replace('202,758', '182,758')) as { reason: string }).reason).toMatch(/^Gặp open raise ở 9\.1bb/);
  });
});

describe('poker-critic hh-2 regressions', () => {
  it('P-1: no SB posted (dead blind) is not scored', () => {
    expect(plan1(BBA.replace('p7: posts small blind 600\n', '').replace('Hero collected 4200', 'Hero collected 3600').replace('Total pot 4200', 'Total pot 3600')))
      .toEqual({ model: null, reason: 'Bàn có dead blind (không ai post SB): thứ tự vị trí khác mô hình, chưa chấm' });
  });
  it('P-2: an SB open to 3bb is the model SB open of openBb 2 (+1), with no note', () => {
    const t = BBA.replace('Seat 7: p7 (14000 in chips)', 'Seat 7: p7 (30000 in chips)').replace('Dealt to Hero [7s 7c]', 'Dealt to p7 [7s 7c]').replace('Hero: raises 1200 to 2400\np7: folds', 'Hero: folds\np7: raises 2400 to 3600');
    const p = plan1(t) as PreflopPlan;
    expect(p).toMatchObject({ model: 'preflop', game: { openBb: 2 }, node: { kind: 'rfi', hero: 4 }, action: 'raise' });
    expect(p.notes.some((x) => /open/.test(x))).toBe(false);
  });
  it('P-3: an open far from the grid sizes is not scored; a raise of most of the stack counts as a shove', () => {
    expect((plan1(VS_RAISE.replace('p3: raises 1200 to 2400', 'p3: raises 4800 to 6000')) as { reason: string }).reason).toMatch(/^Cỡ open 5bb/);
    const jam = VS_RAISE.replace('Seat 3: p3 (25000 in chips)', 'Seat 3: p3 (16000 in chips)').replace('p3: raises 1200 to 2400', 'p3: raises 13200 to 14400');
    expect(plan1(jam)).toMatchObject({ situation: 'vsJam', model: 'pushfold', node: { action: 'call', opener: 1 } });
  });
  it('P-7: bounty events carry the chipEV note; D-2: every decision has a situation label', () => {
    expect((plan1(BBA.replace('$10+$1 USD', '$4.40+$5+$0.60 USD')) as PreflopPlan).notes).toContain(BOUNTY_NOTE);
    const { s } = spots(PKO);
    expect(s.map(situationLabel)).toEqual(['Có người limp', 'Gặp 3-bet shove 14.9bb của SB']);
  });
});

describe('the size of the hero\'s own 3-bet (cold-calls R-4)', () => {
  const at = (to: number) => plan1(VS_RAISE.replace('Hero: calls 2400', `Hero: raises ${to - 2400} to ${to}`).replace('Seat 5: Hero (21600 in chips)', 'Seat 5: Hero (48000 in chips)').replace('Seat 3: p3 (25000 in chips)', 'Seat 3: p3 (48000 in chips)'));
  it('is compared with the solution\'s: near it scored (with a note), far from it not', () => {
    expect(at(7200)).toMatchObject({ situation: 'vsRaise', action: 'raise' });
    const near = at(8400) as PreflopPlan;
    expect(near.notes.some((x) => /^Bạn 3-bet 7bb → lời giải 3-bet/.test(x))).toBe(true);
    for (const to of [4800, 18000]) expect((at(to) as { reason: string }).reason).toMatch(/^Bạn 3-bet lên .*bb: lời giải chỉ có cỡ/);
  });
});

describe('facing a 3-bet after an open (realism-2 D-6)', () => {
  const threeBet = (by: 'p9' | 'p7', to: number, hero: string) => BBA.replace('Seat 5: Hero (21600 in chips)', 'Seat 5: Hero (36000 in chips)').replace('Seat 7: p7 (14000 in chips)', 'Seat 7: p7 (36000 in chips)')
    .replace('p7: folds\np9: folds\n', `${by === 'p7' ? '' : 'p7: folds\n'}${by}: raises ${to - 2400} to ${to}\n${by === 'p7' ? 'p9: folds\n' : ''}Hero: ${hero}\n`);
  const second = (t: string) => { const { h, s } = spots(t); return { h, s: s[1], p: planSpot(h, s[1]) }; };
  it('the BB\'s 3-bet is scored at its node', async () => {
    const { h, s, p } = second(threeBet('p9', 9600, 'folds'));
    expect(situationLabel(s)).toBe('Gặp 3-bet 8bb của BB');
    expect(p).toMatchObject({ model: 'preflop', situation: 'vs3bet', action: 'fold', game: { n: 6, stackBb: 30, openBb: 2 }, node: { kind: 'vs3bet', hero: 3, opener: 3, responder: 5 } });
    const r = await analyzeSpot(h, s, solvers);
    expect(r.result).toMatchObject({ chosen: 'Fold' });
  });
  it('the hero\'s own 4-bet is compared with the solution\'s size too (QA cold-calls R2-3)', () => {
    const four = (to: number) => second(threeBet('p9', 9600, `raises ${to - 9600} to ${to}`).replace(/(Hero|p9) \((\d+) in chips\)/g, '$1 (60000 in chips)')).p;
    expect(four(21600)).toMatchObject({ situation: 'vs3bet', action: 'raise' });
    expect((four(36000) as { reason: string }).reason).toMatch(/^Bạn 4-bet lên 30bb: lời giải chỉ có cỡ/);
  });
  it('an all-in 3-bet is a call or a fold; another size is not guessed, and the row says what was done', () => {
    expect(second(threeBet('p9', 36000, 'calls 33600 and is all-in')).p).toMatchObject({ situation: 'vs3betJam', action: 'call', node: { kind: 'vs3betJam' } });
    expect(second(threeBet('p9', 15600, 'folds')).p).toMatchObject({ model: null, reason: '3-bet lên 13bb: lời giải chỉ có cỡ 8bb' });
    const deep = second(threeBet('p9', 72000, 'folds').replace(/(Hero|p9) \((\d+) in chips\)/g, '$1 (72000 in chips)'));
    expect(deep.p).toMatchObject({ model: null, reason: expect.stringMatching(/Gặp all-in ở/) }); // critic P-2
    const sb = second(threeBet('p7', 9600, 'calls 7200'));
    expect(sb.p).toMatchObject({ model: 'preflop', situation: 'vs3bet', action: 'call', node: { kind: 'vs3bet', hero: 3, opener: 3, responder: 4 } }); // graded since B-47
    expect(situationLabel(sb.s)).toBe('Gặp 3-bet 8bb của SB');
    expect(actionText(sb.s)).toBe('call 6bb');
  });
});

describe('analyzeSpot (real solves)', () => {
  const run = async (t: string) => { const { h, s } = spots(t); return analyzeSpot(h, s[0], solvers); };
  it('push/fold: 77 shove BTN 10bb is the best play, 72o is not', async () => {
    const good = await run(SHORT);
    expect(good.result).toMatchObject({ chosen: 'Shove', best: 'Shove', grade: 'best', lossBb: 0 });
    const bad = await run(SHORT.replace('[7s 7c]', '[3s 2c]'));
    expect(bad.result).toMatchObject({ chosen: 'Shove', best: 'Fold' });
    expect((bad.result as { lossBb: number }).lossBb).toBeGreaterThan(0.3);
  });
  it('preflop grid: 77 BTN raise is fine, 72o raise loses EV vs fold', async () => {
    const good = await run(BBA);
    expect(good.result).toMatchObject({ chosen: 'Raise' });
    expect((good.result as { lossBb: number }).lossBb).toBeLessThan(0.3);
    const bad = await run(BBA.replace('[7s 7c]', '[7s 2c]'));
    expect(bad.result).toMatchObject({ chosen: 'Raise', best: 'Fold' });
    expect((bad.result as { lossBb: number }).lossBb).toBeGreaterThan(0);
  });
  it('an error is checked again at the stacks of the hand, at its own table (B-48)', async () => {
    const seen: (readonly number[] | undefined)[] = [];
    const spy: HhSolvers = { ...solvers, preflop: (g, k) => { seen.push(g.stacks); return solvers.preflop(g, k); } };
    const go = async (t: string) => { const { h, s } = spots(t); seen.length = 0; return analyzeSpot(h, s[0], spy); };
    const bad = await go(BBA.replace('[7s 7c]', '[7s 2c]'));
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBeUndefined();
    expect(seen[1]!.map((x) => +x.toFixed(1))).toEqual([25, 20.8, 18, 11.7, 33.3]);
    expect(bad.plan).toMatchObject({ node: { hero: 2, opener: 2 }, game: { n: 5 }, modelLabel: 'Preflop · stack thật · 5 người · BB ante 1bb · open 2bb' });
    expect(bad.result).toMatchObject({ best: 'Fold', notes: [] });
    await go(BBA); // no error: one solve
    expect(seen).toHaveLength(1);
    // A blind with less than the solver's shortest stack does not leave the uniform answer standing.
    await go(BBA.replace('[7s 7c]', '[7s 2c]').replace('p7 (14000 in chips)', 'p7 (1800 in chips)'));
    expect(seen).toHaveLength(2);
    expect(Math.min(...seen[1]!)).toBe(2);
    // Everybody about even: the uniform solution already is the hand.
    await go(BBA.replace('[7s 7c]', '[7s 2c]').replace(/(Seat \d: \w+) \(\d+ in chips\)/g, '$1 (24000 in chips)'));
    expect(seen).toHaveLength(1);
  });
  it('a BTN flat of an open is graded (B-47)', async () => {
    const r = (await run(VS_RAISE)).result as { chosen: string; lossBb: number };
    expect(r.chosen).toBe('Call');
    expect(r.lossBb).toBeLessThan(0.3);
  });
  it('a failed solve becomes a not-covered result; summarize counts only scores', async () => {
    const { h, s } = spots(SHORT);
    const r = await analyzeSpot(h, s[0], { ...solvers, pushFold: async () => { throw new Error('boom'); } });
    expect(r.result).toEqual({ model: null, reason: 'Lỗi khi giải: boom' });
    const ok = await run(SHORT);
    expect(summarize([r.result, ok.result])).toMatchObject({ decisions: 2, scored: 1, totalLossBb: 0, byGrade: { best: 1 } });
  });
});
