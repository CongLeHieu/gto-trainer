// The hands against the bots in the training plan (T-11e).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BotDecision, botDir, botHands, botLeaks, botSpotLabel, botWorst, BOT_DB_KEEP, BOT_HISTORY_MAX, isMatch, handDecisions, readBotDecision, readBotHistory, setTag, suitText } from '../src/lib/play/botHistory';
import { GTO_BOT, botOf } from '../src/lib/play/bots';
import { drawFlop } from '../src/lib/play/playHand';
import { rng } from '../src/lib/cards';
import type { PlayDecision, PlayView } from '../src/lib/play/playHand';
import { PLAY_SPOTS } from '../src/lib/play/spots';
import { parseCards } from '../src/lib/cards';

const opt = (kind: PlayDecision['options'][number]['kind'], label: string, adds = 0) => ({ kind, label, adds });
const d = (x: Partial<PlayDecision> & Pick<PlayDecision, 'who' | 'street' | 'options' | 'chosen'>): PlayDecision => ({ pot: 6, freq: null, loss: null, grade: null, ...x });
const view = (log: PlayDecision[], bot = GTO_BOT): PlayView => ({
  spot: PLAY_SPOTS[0], opponent: bot, hero: { seat: 8, cards: parseCards('Ah5h') as [number, number] }, board: parseCards('Kh8h5c2s7d'), log,
} as unknown as PlayView);
const open = d({ who: 'bot', street: 'preflop', options: [opt('fold', 'Fold'), opt('raise', 'Raise 2.2bb')], chosen: 1 });
const call = d({ who: 'hero', street: 'preflop', options: [opt('fold', 'Fold'), opt('call', 'Call 1.2bb'), opt('raise', '3-bet 9bb')], chosen: 1, loss: [0.5, 0.1, 0], grade: 'correct', best: 2 });
const flop = d({ who: 'hero', street: 'flop', options: [opt('fold', 'Fold'), opt('call', 'Call 2bb'), opt('allin', 'All-in')], chosen: 0, pot: 8, loss: [2, 0, 1], grade: 'blunder' });
const ungraded = d({ who: 'hero', street: 'turn', options: [opt('check', 'Check'), opt('bet', 'Bet 4bb')], chosen: 0, noGrade: 'thin' });

describe('decisions against the bots', () => {
  it('lists the hands newest first, their decisions in order (B-131)', () => {
    const [pre] = handDecisions(view([open, call, flop]), 'old', false, new Date(2026, 11, 1)), at = new Date(2026, 11, 2).toISOString();
    const rows: BotDecision[] = [{ ...pre, hand_id: 'new', street: 'flop', id: 9, grade: 'mistake', ev_loss_bb: 1, created_at: at }, { ...pre, hand_id: 'new', street: 'flop', id: 8, grade: 'best', ev_loss_bb: 0, created_at: at }, { ...pre, hand_id: 'new', id: 7, created_at: at }, pre];
    expect(botHands(rows).map((h) => [h.id, h.rows.map((r) => r.street), h.worst])).toEqual([['new', ['preflop', 'flop', 'flop'], 'mistake'], ['old', ['preflop'], 'correct']]);
    expect(botHands(rows)[0].rows.map((r) => r.id)).toEqual([7, 8, 9]);
    expect(botHands(rows)[0].lost).toBeCloseTo(1.1);
    expect(suitText('As Kd')).toBe('A♠ K♦');
  });
  it('says what the graded decisions leave out: the other turns, the whole board, the result (realism 15, R-4)', () => {
    const done = { ...view([open, call, flop, ungraded]), result: { net: -12.345 } } as unknown as PlayView, rows = handDecisions(done, 'h', false);
    expect(rows[1].spot.end).toEqual({ asked: 3, net: -12.34, board: 'Kh 8h 5c 2s 7d' });
    expect(readBotHistory(JSON.parse(JSON.stringify(rows)))).toEqual(rows);
    for (const end of [3, { asked: 1.5, net: 0, board: '' }, { asked: 1, net: 1e9, board: '' }, { asked: 1, net: 0 }]) expect(readBotDecision({ ...rows[0], spot: { ...rows[0].spot, end } })).toBeNull();
  });
  it('names a match hand with its own stack, and leaves out a hand the limit may have cut (realism 15, R-3, R-7)', () => {
    const [x] = handDecisions(view([open, call]), 'h', false);
    expect([botSpotLabel(x.spot), isMatch(x.spot)]).toEqual(['BTN – BB, 40bb', false]);
    expect([botSpotLabel({ ...x.spot, spot: 'hu40', stack: 34.84 }), isMatch({ ...x.spot, spot: 'hupf' })]).toEqual(['Giải tay đôi, 34.8bb', true]);
    const rows = Array.from({ length: BOT_HISTORY_MAX }, (_, i) => ({ ...x, hand_id: `h${i >> 1}` }));
    expect(botHands(rows)).toHaveLength(BOT_HISTORY_MAX / 2 - 1);
    expect(botHands(rows.slice(1))).toHaveLength(BOT_HISTORY_MAX / 2);
  });
  it('keeps the graded choices of the player only, with the board of their street', () => {
    const rows = handDecisions(view([open, call, flop, ungraded]), 'h1', false);
    expect(rows.map((r) => [r.street, r.facing, r.action, r.best, r.grade, r.ev_loss_bb])).toEqual([['preflop', true, 'call', 'raise', 'correct', 0.1], ['flop', true, 'fold', 'call', 'blunder', 2]]);
    expect(rows[1]).toMatchObject({ hand: 'A5s', bot: 'gto', pot_bb: 8, spot: { spot: 'btn40', seat: 'BB', pot: 'srp', board: 'Kh 8h 5c', cards: 'Ah 5h', act: 'Fold', bestAct: 'Call 2bb' } });
    expect(rows[0].spot).toMatchObject({ board: '' });
    expect(rows[0].spot.pot).toBeUndefined();
    expect(readBotHistory(JSON.parse(JSON.stringify(rows)))).toEqual(rows);
  });
  it('grades against the exploit of a known weakness, against the solver when the type was hidden', () => {
    const x = { ...flop, exploit: { loss: [0, 1, 3], grade: 'best' as const } };
    expect(handDecisions(view([open, x], botOf('folder')), 'h', false)[0]).toMatchObject({ bot: 'folder', grade: 'best', ev_loss_bb: 0 });
    expect(handDecisions(view([open, x], botOf('folder')), 'h', true)[0]).toMatchObject({ bot: 'hidden', grade: 'blunder', ev_loss_bb: 2 });
  });
  it('a check behind a limp is not an answer to a raise', () => {
    const limp = d({ who: 'bot', street: 'preflop', options: [opt('fold', 'Fold'), opt('call', 'Limp'), opt('raise', 'Raise')], chosen: 1 });
    const check = d({ who: 'hero', street: 'preflop', options: [opt('check', 'Check'), opt('raise', 'Raise 4bb')], chosen: 0, loss: [0, 0.2], grade: 'best' });
    expect(handDecisions(view([limp, check, flop]), 'h', false).map((r) => [r.facing, r.spot.pot])).toEqual([[false, undefined], [true, 'limpPot']]);
  });
  it('keeps what the hand was dealt from, and the same flop comes again (realism 10, U-5)', async () => {
    const again = { seed: 7, opens: true, pot: 'srp' as const, seen: [3, 11], set: setTag };
    const rows = handDecisions(view([open, flop]), 'h', false, new Date(), again);
    expect(readBotHistory(JSON.parse(JSON.stringify(rows)))[0].spot.again).toEqual(again);
    expect(handDecisions(view([open, flop]), 'h', true, new Date(), again)[0].spot.again).toBeUndefined(); // the type stays hidden
    for (const bad of [{ seed: 'x' }, { seen: [1.5] }, { seen: 3 }, { pot: 'x' }]) expect(readBotDecision({ ...rows[0], spot: { ...rows[0].spot, again: { ...again, ...bad } } })).toBeNull();
    // the flop file only has to name its cards here
    const files = ['Kh8h5c', '2c3d4h', 'AcAd7s'], drawn = async (seen: number[]) => {
      const got = await drawFlop({ seen: (_s, _p, i) => seen.includes(i), flop: async (_s, _p, i) => ({ flop: files[i % 3], format: 2 }) }, PLAY_SPOTS[0], 'srp', parseCards('QsQd9c9d'), rng(5));
      return JSON.stringify(got);
    };
    expect(await drawn(again.seen)).toBe(await drawn([...again.seen]));
  });
  const row = (x: Partial<BotDecision>, i = 0): BotDecision => ({ ...handDecisions(view([open, flop]), `h${i}`, false)[0], ...x });
  it('refuses damaged rows', () => {
    expect(readBotDecision(row({}))).not.toBeNull();
    for (const bad of [{ street: 'showdown' }, { hand: 'XX' }, { ev_loss_bb: -1 }, { ev_loss_bb: NaN }, { bot: 'x' }, { created_at: 'soon' }, { spot: null }, { facing: 1 }]) expect(readBotDecision({ ...row({}), ...bad })).toBeNull();
    expect(readBotHistory({})).toEqual([]);
  });
  it('names the direction of a mistake', () => {
    const of = (action: BotDecision['action'], best: BotDecision['best'], grade: BotDecision['grade'] = 'mistake') => botDir({ action, best, grade });
    expect([of('fold', 'call'), of('call', 'fold'), of('check', 'bet'), of('bet', 'check'), of('bet', 'allin'), of('check', 'bet', 'correct')]).toEqual(['tight', 'loose', 'passive', 'aggressive', 'size', null]);
  });
  it('ranks the streets by the EV lost there, one decision capped', () => {
    const many = (n: number, x: Partial<BotDecision>, off: number) => Array.from({ length: n }, (_, i) => row(x, off + i));
    const ok = { grade: 'best' as const, ev_loss_bb: 0 };
    const rows = [
      ...many(6, { ...ok, street: 'river' }, 0), ...many(3, { street: 'river', ev_loss_bb: 2 }, 10),
      ...many(20, { ...ok, street: 'turn' }, 20), ...many(2, { street: 'turn', ev_loss_bb: 1 }, 50),
      ...many(1, { street: 'flop', ev_loss_bb: 40 }, 60), ...many(7, { ...ok, street: 'flop' }, 70), // one cooler: no leak
    ];
    const leaks = botLeaks(rows);
    expect(leaks.map((l) => [l.key, l.n, l.mistakes, l.few, l.dir])).toEqual([['river|facing', 9, 3, true, 'tight'], ['turn|facing', 22, 2, true, 'tight']]);
    expect(leaks[0].share).toBeCloseTo(6 / 13, 9);
    expect(leaks[0].spot).toBe('btn40');
    expect(botWorst(rows, 2).map((r) => r.ev_loss_bb)).toEqual([40, 2]);
    expect(botLeaks([])).toEqual([]);
  });
  it('the schema keeps as many rows as the client says, for their owner only', () => {
    const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
    expect(sql).toContain('alter table public.bot_decisions enable row level security;');
    expect(sql).toContain('grant select, insert, delete on public.bot_decisions to authenticated;');
    expect(sql.split('function public.bot_decisions_trim() returns trigger')[1]).toContain(`offset ${BOT_DB_KEEP - 1} limit 1`);
  });
});
