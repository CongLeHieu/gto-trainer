// T-8: leak profile, spaced repetition and the daily plan (src/lib/leaks.ts, src/lib/dailyPlan.ts), and the account query.
import { describe, expect, it, vi } from 'vitest';
import { rng } from '../src/lib/cards';
import { buildPlan, DailyPlan, focusConfig, focusPfdConfig, FOCUS_HANDS, readPlan, REVIEW_MAX, stepDone, stepHands, stepMarks } from '../src/lib/dailyPlan';
import { drawInBand } from '../src/lib/drillFilter';
import { fieldSpot } from '../src/lib/drillField';
import { effectiveStack } from '../src/lib/study';
import { defaultDrillConfig, drillConfigErrors, DrillGrade, drillRecord, DrillRecord, drillStageSettings, generateSpot, readRecord } from '../src/lib/drill';
import { pfdConfigErrors, PFD_KINDS, PFD_STACKS } from '../src/lib/drillPreflop';
import { icmPrint, pfdReplay, PfdDecision, readPfdDecision } from '../src/lib/drillPreflopHistory';
import { depthBucket, replaySpot, situationText } from '../src/lib/drillReport';
import {
  breakdown, dayOf, dueCards, GROUP_KEYS, handGroup, joinRows, leakProfile, OVERCALL, parseGroup, PFD_BANDS, preflopRow, pushfoldRow, reviewCards, TrainRow, weekly, wholeWeeksFrom,
} from '../src/lib/leaks';
import { overcallErrors } from '../src/lib/overcallDrill';
import { defaultRunConfig } from '../src/lib/tourneyRun';
import { planTag } from '../src/lib/planTag';
import type { PfAction } from '../src/lib/preflop';
import { defaultSettings, sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { idx } from './helpers';

/** Local noon of 1 December 2026 (a Tuesday) + `day` days, `min` minutes later. */
const at = (day: number, min = 0) => new Date(2026, 11, 1 + day, 12, min);
const D0 = dayOf(at(0));
let ms = 0;

const LOSS: Record<DrillGrade, number> = { best: 0, correct: 0.01, inaccuracy: 0.2, mistake: 0.6, blunder: 2 };
interface Opts { hand?: string; grade?: DrillGrade; loss?: number; stacks?: number[]; hero?: number; opener?: number; action?: 'fold' | 'play'; replay?: boolean; timeout?: boolean; drill?: string; others?: number[] }
/** A push/fold decision: BB calls a BTN shove at 8bb by default. */
function pf(day: number, o: Opts = {}, min = 0): TrainRow {
  const stacks = o.stacks ?? [8, 8, 8, 8], hero = o.hero ?? 3, opener = o.opener ?? 1, grade = o.grade ?? 'best', open = hero === opener;
  const action = o.action ?? 'play';
  const rec: DrillRecord = {
    session_id: 's', stage: 'bubble', node: open ? 'open' : 'call', hand: o.hand ?? 'K9o', action: action === 'fold' ? 'fold' : open ? 'shove' : 'call', grade,
    ev_loss_bb: o.loss ?? LOSS[grade], stake_bb: 3, ev_loss_icm: null,
    spot: {
      n: stacks.length, stacks, hero, opener, mode: 'icm', ante: { type: 'bb', amount: 1 }, playersLeft: 40, fieldSize: 200, ms: ++ms,
      ...(o.replay ? { replay: true as const } : {}), ...(o.timeout ? { timeout: true as const } : {}), ...(o.drill ? { drill: o.drill } : {}), ...(o.others ? { others: o.others } : {}),
    },
    created_at: at(day, min).toISOString(),
  };
  return pushfoldRow(readRecord(rec)!)!;
}
/** A preflop decision: BB facing a BTN open at 8-max. */
function pre(day: number, o: { hand?: string; grade?: DrillGrade; action?: PfAction; best?: PfAction; stack?: number; replay?: boolean; model?: 'chipEV' | 'icm' } = {}): TrainRow {
  const grade = o.grade ?? 'best', s = defaultSettings();
  const rec: PfdDecision = {
    session_id: 'p', node: 'vsRaise', stack_bb: o.stack ?? 30, model: o.model ?? 'chipEV', hand: o.hand ?? 'T8s', action: o.action ?? 'call', best: o.best ?? 'call', grade,
    ev_loss_bb: LOSS[grade], stake_bb: 2,
    spot: { n: 8, hero: 7, opener: 5, ante: s.ante, openBb: s.open.openBb, title: 'BB vs BTN', act: 'x', bestAct: 'y', hard: true, ms: ++ms, ...(o.replay ? { replay: true as const } : {}), ...(o.model === 'icm' ? { icm: icmPrint(s) } : {}) },
    created_at: at(day).toISOString(),
  };
  const read = readPfdDecision(rec);
  expect(read).not.toBeNull();
  return preflopRow(read!);
}
const many = (n: number, f: (i: number) => TrainRow) => Array.from({ length: n }, (_, i) => f(i));

describe('exercise "Gặp shove và call" in the plan (R-4)', () => {
  const behind = (day: number, o: Opts = {}) => pf(day, { stacks: [6, 11, 9, 14], hero: 3, opener: 0, others: [1], ...o });
  const bad = (i: number) => behind(-2, { grade: i % 2 ? 'blunder' : 'best' });
  const key = 'pushfold|overcall|≤ 20bb';
  it('is a leak group of its own over every stack, without cards, and the plan drills it', () => {
    const rows = many(12, (i) => (i < 6 ? bad(i) : behind(-2, { stacks: [12, 11, 9, 14], grade: 'mistake' })));
    expect(leakProfile(rows).map((l) => [l.key, l.label])).toEqual([[key, 'Gặp shove và call · ≤ 20bb']]);
    expect(reviewCards(rows).cards).toHaveLength(0);
    const plan = buildPlan(rows, rows, D0), step = plan.steps.find((s) => s.type === 'focus')!;
    expect(step).toMatchObject({ group: key });
    expect(readPlan(JSON.stringify(plan), D0)).toEqual(plan);
    const today = [behind(0, { drill: planTag(key) }), behind(0), pf(0)];
    expect(stepDone(step, today, D0)).toBe(1);
    expect(stepDone({ type: 'free', src: 'pushfold', hands: 15 }, today, D0)).toBe(1); // the push/fold hand only
  });
  it('is named in the report and never replayed with one caller', () => {
    const { rec } = behind(0) as TrainRow & { src: 'pushfold' };
    expect(situationText(rec)).toMatch(/shove và call$/);
    expect(replaySpot(defaultSettings(), rec)).toBeNull();
    expect(situationText((pf(0) as TrainRow & { src: 'pushfold' }).rec)).toMatch(/shove$/);
  });
});

describe('spaced repetition', () => {
  const miss = pf(0, { grade: 'blunder' });
  const again = (day: number, grade: DrillGrade = 'best') => pf(day, { grade, replay: true });
  const due = (rows: TrainRow[]) => reviewCards(rows).cards.map((c) => c.due - D0);

  it('comes back after 1, 3, 7 and 21 days, then is learnt', () => {
    const rows = [miss];
    expect(due(rows)).toEqual([1]);
    for (const [day, next] of [[1, 4], [4, 11], [11, 32]]) {
      rows.push(again(day));
      expect(due(rows)).toEqual([next]);
    }
    rows.push(again(32));
    expect(reviewCards(rows)).toEqual({ cards: [], learnt: 1 });
    // Missed again later: under review again, no longer learnt.
    rows.push(again(40, 'mistake'));
    expect(reviewCards(rows)).toMatchObject({ learnt: 0, cards: [{ step: 0, due: D0 + 41 }] });
  });

  it('a right answer before its day does not count, a late one does; a wrong one starts over', () => {
    expect(due([miss, pf(0, { replay: true }, 5)])).toEqual([1]);
    expect(due([miss, again(6)])).toEqual([9]);
    expect(due([miss, again(1), again(4, 'mistake')])).toEqual([5]);
    // A small slip keeps the step: right on day 5 goes on to the 7-day step.
    expect(due([miss, again(1), again(4, 'inaccuracy')])).toEqual([5]);
    expect(due([miss, again(1), again(4, 'inaccuracy'), again(5)])).toEqual([12]);
  });

  it('a card needs a Mistake or worse that was really answered; the order of the rows does not matter', () => {
    expect(due([pf(0, { grade: 'inaccuracy' }), pf(0, { grade: 'blunder', timeout: true, hand: 'Q2o' })])).toEqual([]);
    expect(due([again(4), again(1), miss])).toEqual([11]);
  });

  it('the costliest due cards come first', () => {
    const rows = [pf(0, { grade: 'mistake', hand: 'A2o' }), pf(0, { grade: 'blunder', hand: 'A3o' }), pf(1, { grade: 'blunder', hand: 'A4o', loss: 5 })];
    const { cards } = reviewCards(rows);
    expect(dueCards(cards, D0 + 1).map((c) => c.row.rec.hand)).toEqual(['A3o', 'A2o']);
    expect(dueCards(cards, D0 + 2).map((c) => c.row.rec.hand)).toEqual(['A4o', 'A3o', 'A2o']);
  });

  it('a replay rebuilt from its record is the same card: push/fold on seeded spots', () => {
    let n = 0;
    for (const s of [sitePreset('gg'), sitePreset('stars')]) {
      for (let seed = 1; seed <= 12; seed++) {
        const sp = generateSpot(s, { ...defaultDrillConfig(s), stage: seed % 2 ? 'bubble' : 'finalTable', stacks: 'random', pko: seed % 3 === 0 && s.eventType === 'pko' }, rng(seed));
        const score = { action: 'fold' as const, best: 'play' as const, evPlay: 0, evFold: 0, freqChosen: 0, lossBb: 1, stakeBb: 1, lossShare: null, grade: 'blunder' as const };
        const rec = JSON.parse(JSON.stringify(drillRecord(sp, sp.candidates[0], idx('A5s'), score, 's', at(0)))) as DrillRecord;
        const it0 = replaySpot(s, rec)!;
        const rec2 = drillRecord(it0.spot, it0.spot.candidates[0], it0.cls, score, 's2', at(1), { replay: true });
        expect(pushfoldRow(rec2)!.card).toBe(pushfoldRow(rec)!.card);
        n++;
      }
    }
    expect(n).toBe(24);
  });

  it('a preflop replay keeps table, ante, open, stack and node; other settings now do not change its card', () => {
    const row = pre(0, { grade: 'mistake' });
    if (row.src !== 'preflop') throw new Error();
    const it0 = pfdReplay({ ...sitePreset('stars'), open: { ...sitePreset('stars').open, openBb: 3 } }, row.rec);
    expect({ n: it0.settings.tableSize, ante: it0.settings.ante, open: it0.settings.open.openBb, bb: it0.stackBb, node: it0.node }).toEqual(
      { n: 8, ante: row.rec.spot.ante, open: row.rec.spot.openBb, bb: 30, node: { kind: 'vsRaise', hero: 7, opener: 5 } });
  });
});

describe('leak profile', () => {
  it('ranks groups by EV lost per hand, not by volume, and names the direction', () => {
    const rows = [
      // 60 hands at 2 × 0.6bb: many decisions, small loss per hand.
      ...many(60, (i) => pf(0, { stacks: [12, 12, 12, 12], ...(i < 6 ? { grade: 'mistake' } : {}) })),
      // 12 hands, half of them folds that cost 2bb.
      ...many(12, (i) => pf(0, i % 2 ? { grade: 'blunder', action: 'fold' } : {})),
    ];
    const p = leakProfile(rows);
    expect(p.map((l) => l.key)).toEqual(['pushfold|call|7–10bb', 'pushfold|call|10–15bb']);
    expect(p[0]).toMatchObject({ mistakes: 6, dir: 'tight', position: 'BB', stage: 'bubble', few: true });
    expect(p[1]).toMatchObject({ dir: 'loose', few: false });
  });

  it('one very expensive hand does not outrank a repeated leak', () => {
    const rows = [
      ...many(20, (i) => pf(0, i === 0 ? { grade: 'blunder', loss: 40 } : i === 1 ? { grade: 'inaccuracy' } : {})),
      ...many(20, (i) => pf(0, { stacks: [12, 12, 12, 12], ...(i < 8 ? { grade: 'mistake' } : {}) })),
    ];
    expect(leakProfile(rows)[0].band).toBe('10–15bb');
  });

  it('a leak in a common preflop spot goes before a larger one in a rare spot', () => {
    const at4bet = (r: TrainRow): TrainRow => ({ ...r, kind: 'vs4bet' });
    const rows = [
      ...many(40, (i) => at4bet(pre(0, i < 16 ? { grade: 'mistake', action: 'fold', stack: 60 } : { stack: 60 }))),
      ...many(40, (i) => pre(0, i < 10 ? { grade: 'mistake', action: 'fold', stack: 60 } : { stack: 60 })),
    ];
    expect(leakProfile(rows).map((l) => l.kind)).toEqual(['vsRaise', 'vs4bet']);
  });

  it('two small slips in few hands name no leak; a followed RNG roll is no mistake', () => {
    const slips = (k: number) => many(8, (i) => pf(0, i < k ? { grade: 'inaccuracy' } : {}));
    expect(leakProfile(slips(2))).toEqual([]);
    expect(leakProfile(slips(3))).toHaveLength(1);
    const r = pf(0);
    if (r.src !== 'pushfold') throw new Error();
    const rolled = pushfoldRow({ ...r.rec, grade: 'inaccuracy', ev_loss_bb: 0.1, spot: { ...r.rec.spot, rng: { roll: 5, threshold: 40, mixed: true, followed: true } as never } })!;
    expect(rolled.dir).toBeNull();
  });

  it('leaves replays and timeouts out, needs enough hands and mistakes, forgets old ones', () => {
    expect(leakProfile(many(20, () => pf(0, { grade: 'blunder', replay: true })))).toEqual([]);
    expect(leakProfile(many(20, () => pf(0, { grade: 'blunder', timeout: true })))).toEqual([]);
    expect(leakProfile(many(7, () => pf(0, { grade: 'blunder' })))).toEqual([]);
    expect(leakProfile([...many(20, () => pf(0)), pf(0, { grade: 'blunder' })])).toEqual([]);
    expect(leakProfile([...many(30, () => pf(0, { grade: 'blunder' })), ...many(100, () => pf(5))])).toEqual([]);
  });

  it('preflop directions', () => {
    const dir = (action: PfAction, best: PfAction) => pre(0, { grade: 'mistake', action, best }).dir;
    expect([dir('fold', 'call'), dir('call', 'fold'), dir('call', 'allin'), dir('raise', 'call'), dir('raise', 'allin')]).toEqual(['tight', 'loose', 'passive', 'aggressive', 'size']);
    expect(pre(0).dir).toBeNull();
  });

  it('every group a row can fall in is a known key; the preflop bands cover the drill stacks once', () => {
    expect(GROUP_KEYS.size).toBe(2 * 4 + 1 + PFD_KINDS.length * 3);
    expect(PFD_BANDS.flatMap((b) => b.stacks)).toEqual(PFD_STACKS);
  });

  it('breakdowns count every decision once; hand groups', () => {
    const rows = [pf(0), pf(0, { hand: 'A5s' }), pf(0, { hand: 'QTo', stacks: [5, 5, 5, 5] }), pf(0, { replay: true }), pre(0)];
    for (const g of breakdown(rows, 'pushfold')) expect(g.rows.reduce((a, r) => a + r.stats.n, 0), g.title).toBe(3);
    expect(breakdown(rows, 'preflop').some((g) => g.title === 'Theo giai đoạn')).toBe(false);
    expect(['77', 'A5s', 'A5o', 'QTo', '97s', '97o'].map(handGroup)).toEqual(['Đôi', 'Ax cùng chất', 'Ax khác chất', 'Hai lá hình / T', 'Cùng chất khác', 'Khác chất khác']);
  });

  it('weeks start on Monday; the cut week of a full history is left out', () => {
    const rows = [pf(0), pf(5), pf(6, { grade: 'mistake' }), pre(6)]; // Tue 1/12, Sun 6/12, Mon 7/12
    const w = weekly(rows);
    expect(w.map((x) => [x.start - D0, x.pushfold?.n, x.preflop?.n])).toEqual([[6, 1, 1], [-1, 2, undefined]]);
    expect(wholeWeeksFrom(rows, 5)).toBeUndefined();
    expect(weekly(rows, 6, { pushfold: wholeWeeksFrom(rows, 4) })).toHaveLength(1);
  });

  it('a decision loaded back from the account is not counted twice', () => {
    const a = pf(0, { grade: 'mistake' });
    if (a.src !== 'pushfold') throw new Error();
    const saved = pushfoldRow({ ...a.rec, ev_loss_bb: 0.60000002, created_at: at(0, 1).toISOString() })!;
    expect(joinRows([saved], [a, pf(0)])).toHaveLength(2);
  });
});

describe('daily plan', () => {
  const leaky = [
    ...many(20, (i) => pf(0, { hand: 'Q9o', ...(i < 8 ? { grade: 'inaccuracy' as const, loss: 0.29 } : {}) })),
    ...many(20, (i) => pre(0, i < 8 ? { grade: 'inaccuracy', action: 'fold' } : {})),
  ];

  it('without history: free hands in both drills', () => {
    expect(buildPlan([], [], D0).steps).toEqual([{ type: 'free', src: 'pushfold', hands: 15 }, { type: 'free', src: 'preflop', hands: 15 }]);
  });

  it('due cards first, then the two biggest leaks; today does not change it', () => {
    const rows = [...leaky, pf(0, { grade: 'blunder', hand: 'K2o' }), pre(0, { grade: 'mistake', hand: 'J5s', action: 'call', best: 'fold' })];
    const p = buildPlan(rows, rows, D0 + 1);
    expect(p.steps.map((s) => s.type)).toEqual(['review', 'review', 'focus', 'focus']);
    const today = [...rows, ...many(30, () => pf(1, { grade: 'blunder', stacks: [5, 5, 5, 5] }))];
    expect(buildPlan(today, today, D0 + 1)).toEqual(p);
  });

  it('caps the review and leaves out cards that cannot be rebuilt', () => {
    const rows = many(20, (i) => pf(0, { grade: 'mistake', loss: 0.5 + i / 100, stacks: [8, 8, 8, 8 + i / 2] }));
    const step = buildPlan([], rows, D0 + 1).steps[0];
    expect(stepHands(step)).toBe(REVIEW_MAX);
    const none = buildPlan([], rows, D0 + 1, { card: () => false, group: () => false });
    expect(none.steps.every((s) => s.type === 'free')).toBe(true);
  });

  it('keeps places for the cards waiting longest', () => {
    const old = many(4, (i) => pf(0, { grade: 'mistake', loss: 0.3 + i / 100, stacks: [8, 8, 8, 3 + i] }));
    const rows = [...old, ...many(20, (i) => pf(5, { grade: 'blunder', stacks: [8, 8, 8, 8 + i / 2] }))];
    const step = buildPlan([], rows, D0 + 6).steps[0];
    expect(step.type === 'review' && old.every((r) => step.cards.includes(r.card))).toBe(true);
  });

  it('a push/fold leak drill deals its own effective-stack band', () => {
    const s = sitePreset('gg'), rand = rng(7);
    for (const g of [...GROUP_KEYS].filter((k) => k.startsWith('pushfold') && parseGroup(k).kind !== OVERCALL)) {
      const c = focusConfig(s, g, 'bubble')!;
      for (let i = 0; i < 40; i++) {
        const stage = drillStageSettings(s, c);
        const spot = drawInBand(c.effBb, () => fieldSpot(s, c, stage, rand));
        for (const x of spot.candidates) expect(`pushfold|${x.action}|${depthBucket(effectiveStack(spot.game.stacks, x))}`).toBe(g);
      }
    }
    expect(focusConfig(s, 'pushfold|open|7–10bb', null, true)).toMatchObject({ heroSeats: 'btnSb', hardShare: 0.3 });
  });

  it('progress: replayed or skipped cards, tagged hands of a leak, untagged free hands, of today only', () => {
    const a = pf(0, { grade: 'blunder' }), b = pf(0, { grade: 'blunder', hand: 'K2o' });
    const review = { type: 'review' as const, src: 'pushfold' as const, cards: [a.card, b.card] };
    expect(stepDone(review, [a, b], D0)).toBe(0);
    expect(stepDone(review, [a, b, pf(1, { grade: 'blunder', replay: true })], D0 + 1)).toBe(1);
    expect(stepDone(review, [a, b, pf(1, { replay: true })], D0 + 1, new Set([b.card]))).toBe(2);
    const group = 'pushfold|call|7–10bb', focus = { type: 'focus' as const, group, hands: FOCUS_HANDS }, free = { type: 'free' as const, src: 'pushfold' as const, hands: 15 };
    const rows = [pf(0, { drill: planTag(group) }), pf(1, { drill: planTag(group) }), pf(1), pf(1), pf(1, { drill: planTag(group), replay: true }), pre(1)];
    expect(stepDone(focus, rows, D0 + 1)).toBe(1);
    expect(stepDone(free, rows, D0 + 1)).toBe(2);
    // A step begun before midnight goes on after it.
    expect(stepDone(free, [pf(1), pf(2)], D0 + 1)).toBe(2);
    expect(stepDone(focus, many(40, () => pf(1, { drill: planTag(group) })), D0 + 1)).toBe(FOCUS_HANDS);
  });

  it('the petals: the grades in the order played, a card by its last answer, a skipped one without a grade', () => {
    const at = (r: TrainRow, min: number): TrainRow => ({ ...r, at: new Date(Date.parse(r.at) + min * 6e4).toISOString() });
    const free = { type: 'free' as const, src: 'pushfold' as const, hands: 15 };
    expect(stepMarks(free, [at(pf(1, { grade: 'blunder' }), 2), pf(1)], D0 + 1)).toEqual(['best', 'blunder']);
    const a = pf(0, { grade: 'blunder' }), b = pf(0, { grade: 'blunder', hand: 'K2o' });
    const review = { type: 'review' as const, src: 'pushfold' as const, cards: [b.card, a.card] };
    const again = [pf(1, { grade: 'mistake', replay: true }), at(pf(1, { replay: true }), 3)];
    expect(stepMarks(review, [a, b, ...again], D0 + 1, new Set([b.card]))).toEqual(['best', null]);
  });

  it('a stored plan is read back for its day only, and rejected when malformed', () => {
    const p = buildPlan(leaky, [pf(0, { grade: 'blunder' })], D0 + 1);
    const raw = JSON.stringify(p);
    expect(readPlan(raw, D0 + 1)).toEqual(p);
    expect(readPlan(raw, D0 + 2)).toBeNull();
    const bad = (steps: unknown) => readPlan(JSON.stringify({ day: 1, steps } as unknown as DailyPlan), 1);
    for (const x of ['{', null, 'null', '[]']) expect(readPlan(x, 1)).toBeNull();
    for (const s of [[], [null], [{ type: 'focus', group: 'pushfold|call|99bb', hands: 5 }], [{ type: 'free', src: 'x', hands: 5 }], [{ type: 'free', src: 'preflop', hands: 1e9 }], [{ type: 'review', src: 'preflop', cards: [] }]]) expect(bad(s)).toBeNull();
  });

  it('every leak group has a valid drill on the usual events', () => {
    const events = [sitePreset('gg'), sitePreset('stars'), withEventType(sitePreset('stars'), 'freezeout'), withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100)];
    for (const g of GROUP_KEYS) {
      if (parseGroup(g).kind === OVERCALL) { expect(overcallErrors(events[0], { ...defaultRunConfig(events[0]), start: 'mid' })).toEqual([]); continue; }
      if (g.startsWith('preflop')) { expect(pfdConfigErrors(focusPfdConfig(g, 'chipEV', true))).toEqual([]); continue; }
      for (const s of events) {
        const c = focusConfig(s, g, 'finalTable');
        expect(c, g).not.toBeNull();
        expect(drillConfigErrors(c!, s)).toEqual([]);
        if (s.eventType !== 'satellite') expect(c!.stage).toBe('finalTable');
      }
    }
  });
});

const calls: [string, unknown[]][] = [];
let rows: unknown[] = [];
vi.mock('@supabase/supabase-js', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['from', 'select', 'or', 'order']) q[m] = (...a: unknown[]) => { calls.push([m, a]); return q; };
  q.limit = (...a: unknown[]) => { calls.push(['limit', a]); return Promise.resolve({ data: rows, error: null }); };
  return { createClient: () => q };
});

it('loadTrainingRows: the newest rows, and the mistakes and replays further back, every row validated', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.invalid');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  const { loadTrainingRows, TRAINING_ROWS } = await import('../src/lib/db');
  const good = pf(0).rec;
  rows = [good, { ...good, grade: 'perfect' }, null];
  expect(await loadTrainingRows('pushfold', readRecord)).toEqual({ recent: [good], review: [good], full: false });
  expect(calls.filter(([m]) => m === 'from')).toEqual([['from', ['drill_decisions']], ['from', ['drill_decisions']]]);
  expect(calls.filter(([m]) => m === 'or')).toEqual([['or', ['grade.in.(mistake,blunder),spot->>replay.eq.true']]]);
  expect(calls.filter(([m]) => m === 'limit').every(([, a]) => a[0] === TRAINING_ROWS)).toBe(true);
  vi.unstubAllEnvs();
});
