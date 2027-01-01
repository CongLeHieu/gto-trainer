// The "Đấu bot" run (T-11a): the hand being played (lib/play/playHand.ts), the session's totals and the loaders. Lives in the
// module, so a hand survives a switch of view or tab.
import { compute, ComputeRequest } from '../lib/compute';
import { dayOf } from '../lib/leaks';
import { lazy, lru } from '../lib/lru';
import { isObject } from '../lib/num';
import { Bot, BotId, botOf, botPlays, GTO_BOT, Solution } from '../lib/play/bots';
import { flopFileName } from '../lib/play/flopSet';
import { countHand } from '../lib/play/handsToday';
import { addHiddenHand, hideType, HiddenSession, newSession, parseRecord, parseSession, storeSession } from '../lib/play/hidden';
import { Choice, playHand, PlayDeps, PlayView, SolveLimits } from '../lib/play/playHand';
import { BotDecision, potOf, setTag } from '../lib/play/botHistory';
import { addHand, noTotals, parseTotals, PlayTotals } from '../lib/play/review';
import { flopsOf, PLAY_SPOTS, PlaySpot, Seat } from '../lib/play/spots';
import type { CalledPot } from '../lib/preflop';
import type { PreflopSolution } from '../lib/preflopService';
import { browserStore, readJson } from '../lib/settingsStorage';
import { saveBotHand } from './botHistoryRun';
import { dropFlops, loadFlop } from './flopFiles';
import { liveSolve } from './liveSolve';
import { moduleStore } from './moduleStore';

/** The opponent whose type is drawn at random and guessed (T-11c, lib/play/hidden.ts). */
export const HIDDEN = 'hidden';
export interface PlayConfig { spot: string; seat: Seat; bot: BotId | typeof HIDDEN }

const CONFIG_KEY = 'gto.playBot', TOTALS_KEY = 'gto.playBotTotals', SESSION_KEY = 'gto.playBotHidden', RECORD_KEY = 'gto.playBotGuesses';

function storedConfig(): PlayConfig {
  const x = readJson(CONFIG_KEY), o = isObject(x) ? x : {};
  return fit({
    spot: PLAY_SPOTS.some((s) => s.id === o.spot) ? (o.spot as string) : PLAY_SPOTS[0].id,
    seat: o.seat === 'opener' || o.seat === 'bb' ? o.seat : 'random',
    bot: o.bot === HIDDEN ? HIDDEN : botOf(o.bot).id,
  });
}
/** The seat in force: some weaknesses only show from the BB. The player's own choice stays stored. */
const seatOf = (c: PlayConfig): Seat => (botOf(c.bot).opensOnly ? 'bb' : c.seat);
export const spotsOf = (bot: Bot): readonly PlaySpot[] => PLAY_SPOTS.filter((s) => botPlays(bot, s));
/** The nearest settings in which the bot's weakness can show. */
function fit(c: PlayConfig): PlayConfig {
  const spots = spotsOf(botOf(c.bot));
  return spots.some((s) => s.id === c.spot) ? c : { ...c, spot: spots[0].id };
}

/** Each opponent has its own totals: the GTO bot's keep the key they had before the others came. */
const totalsKey = (bot: BotId) => (bot === GTO_BOT.id ? TOTALS_KEY : `${TOTALS_KEY}.${bot}`);
/** Totals changed since the page opened: they go on counting when the browser storage is blocked or full. */
const changed = new Map<BotId, PlayTotals>();
const storedTotals = (bot: BotId) => changed.get(bot) ?? parseTotals(readJson(totalsKey(bot)));
function saveTotals(bot: BotId, totals: PlayTotals): void {
  changed.set(bot, totals);
  browserStore.setItem(totalsKey(bot), JSON.stringify(totals));
  if (playStore.get().config.bot === bot) playStore.set({ totals });
}
const firstConfig = storedConfig();
export const playStore = moduleStore({
  config: firstConfig, view: null as PlayView | null,
  /** `view` is a hand against the unnamed opponent. */
  unnamed: false, error: '', dealing: false, totals: storedTotals(botOf(firstConfig.bot).id),
  /** How many times the hand on the table was dealt again (repeatHand); 0: a new hand. */
  repeat: 0,
  session: parseSession(readJson(SESSION_KEY)), record: parseRecord(readJson(RECORD_KEY)),
});
type PlayState = ReturnType<typeof playStore.get>;

/** The session against the unnamed opponent that is still open. */
export const openSession = (st: PlayState): HiddenSession | null => (st.config.bot === HIDDEN && st.session && !st.session.revealed ? st.session : null);
/** Its type has just been shown: the next hand begins a new session. */
export const sessionOver = (st: PlayState): boolean => st.config.bot === HIDDEN && !!st.session?.revealed;
/** The table and seat in force: an open session keeps those it began with, as they decide which types are possible. */
export const settingsOf = (st: PlayState): Pick<PlayConfig, 'spot' | 'seat'> => openSession(st) ?? { spot: st.config.spot, seat: seatOf(st.config) };
/** A hand is on the table and not over. */
export const inPlay = (st: PlayState): boolean => st.dealing || (!!st.view && st.view.status !== 'done' && !st.error);

function setSession(session: HiddenSession): void {
  playStore.set({ session });
  browserStore.setItem(SESSION_KEY, JSON.stringify(storeSession(session)));
}

export const setConfig = (over: Partial<PlayConfig>) => {
  const config = fit({ ...playStore.get().config, ...over });
  playStore.set({ config, totals: storedTotals(botOf(config.bot).id) });
  browserStore.setItem(CONFIG_KEY, JSON.stringify(config));
};
export const resetTotals = () => saveTotals(botOf(playStore.get().config.bot).id, noTotals());

/** The preflop exploits of a bot, the last few: a match (T-11d) has another stack almost every hand. */
const exploits = lru<string, () => Promise<Solution>>(12);
function loadExploit(req: ComputeRequest): Promise<Solution> {
  const key = JSON.stringify(req);
  let load = exploits.get(key);
  if (!load) exploits.set(key, (load = lazy(() => compute<Solution>(req))));
  return load();
}

/** Solved flops of the last hands, newest last, per table and pot: a flop comes back once two thirds of the set have been seen. */
const lately = new Map<string, number[]>();
/** `lately` before the hand on the table: the same hand dealt again draws the same flop. */
let latelyBefore = new Map<string, number[]>();
const flopKey = (spot: PlaySpot, pot: CalledPot) => `${spot.id} ${pot}`;
/** Time (ms) between the streets when both are all-in. */
const RUNOUT_MS = 1100;

/** A table where one hand at a time is played: the player's answers, the loaders, and dropping the hand for a new one. */
export function playTable(fresh = false) {
  /** Answers the question on screen. */
  let answer: ((i: Choice) => void) | null = null;
  /** Stops the hand being played: its question is dropped and a solve is ended. */
  let stop: AbortController | null = null;
  const deps = (signal: AbortSignal, show: (v: PlayView) => void): PlayDeps => {
    const live = <T>(p: Promise<T>): Promise<T> => p.then((x) => { signal.throwIfAborted(); return x; });
    return {
      preflop: (game, opener) => live(compute<PreflopSolution>({ kind: 'preflop', game, opener })),
      exploit: (game, opener, bot, botOpens) => live(loadExploit({ kind: 'preflopExploit', game, opener, bot: bot.id, botOpens })),
      pause: () => live(new Promise((ok) => { setTimeout(ok, RUNOUT_MS); })),
      // a match (T-11d) deals from its seed: the same hand comes again after a reload
      ...(fresh ? { seen: (spot: PlaySpot, pot: CalledPot, i: number) => {
        const key = flopKey(spot, pot), list = lately.get(key) ?? [];
        if (list.includes(i)) return true;
        lately.set(key, [...list, i].slice(-Math.floor((2 * flopsOf(pot)) / 3)));
        return false;
      } } : {}),
      flop: (spot, pot, i) => live(loadFlop(flopFileName(spot, pot, i))),
      solve: (config, limits) => liveSolve(config, limits, signal),
      choose: () => new Promise((ok, fail) => {
        if (signal.aborted) { fail(signal.reason); return; }
        answer = ok;
        signal.addEventListener('abort', () => fail(signal.reason), { once: true });
      }),
      show: (view) => { if (!signal.aborted) show(view); },
    };
  };
  const drop = () => { stop?.abort(); answer = null; };
  return {
    act(i: Choice): void {
      const a = answer;
      answer = null;
      a?.(i);
    },
    /** Drops the hand in play, which does not count. */
    drop,
    /** A hand where the chips are in, or go in with one last choice (`ask`), with the board street by street; null when it was dropped. */
    async short(ask: PlayView | null, end: PlayView, folded: PlayView, show: (v: PlayView) => void): Promise<PlayView | null> {
      drop();
      const mine = (stop = new AbortController()), d = deps(mine.signal, show);
      try {
        if (ask) {
          d.show(ask);
          if ((await d.choose(ask)) === 0) return folded;
        }
        for (const n of [0, 3, 4]) {
          d.show({ ...end, board: end.board.slice(0, n), street: (['preflop', 'flop', 'turn'] as const)[Math.max(0, n - 2)], status: 'think', runout: true, result: null });
          await d.pause!();
        }
        return end;
      } catch (e) {
        if (mine.signal.aborted) return null;
        throw e;
      }
    },
    /** Plays a hand to its end; null when it was dropped for another one. */
    async play(spot: PlaySpot, opens: boolean, seed: number, bot: Bot, show: (v: PlayView) => void): Promise<PlayView | null> {
      drop();
      const mine = (stop = new AbortController());
      try {
        const v = await playHand(spot, opens, seed, deps(mine.signal, show), bot);
        return mine.signal.aborted ? null : v;
      } catch (e) {
        if (mine.signal.aborted) return null;
        dropFlops();
        throw e;
      }
    },
  };
}

const table = playTable(true);
export const act = table.act;

/** What the last hand was dealt from; null: none yet, or against the unnamed opponent. */
let last: { spot: PlaySpot; opens: boolean; seed: number; bot: Bot } | null = null;
/** The hand on the table, over and against a named bot, can be played again. */
export const canRepeat = (st: PlayState): boolean => st.view?.status === 'done' && !st.unnamed && !st.dealing && last?.seed === st.view.seed;

/** Deals the finished hand once more, with the same cards: practice, so it counts nowhere. */
export async function repeatHand(): Promise<void> {
  if (canRepeat(playStore.get())) await dealAgain(playStore.get().repeat + 1);
}
async function dealAgain(repeat: number): Promise<void> {
  const { spot, opens, seed, bot } = last!;
  lately.clear();
  latelyBefore.forEach((x, k) => lately.set(k, x));
  playStore.set({ dealing: true, error: '' });
  try {
    await table.play(spot, opens, seed, bot, (view) => playStore.set({ view, unnamed: false, dealing: false, repeat }));
  } catch (e) {
    playStore.set({ error: (e as Error).message, dealing: false });
  }
}

/** Whether a stored decision's hand can be dealt again: same flops as then, one of the tables of this page. */
export const canReplay = ({ bot, spot: s }: BotDecision): boolean => bot !== HIDDEN && s.again?.set === setTag && PLAY_SPOTS.some((x) => x.id === s.spot);
/** Deals the hand of a stored decision again, with the same cards and flop (repeatHand). False while another hand is being played. */
export function replayHand({ bot: id, spot: s }: BotDecision): boolean {
  const st = playStore.get(), spot = PLAY_SPOTS.find((x) => x.id === s.spot), { again } = s;
  if (!spot || !again || inPlay(st)) return false;
  const bot = botOf(id);
  if (!openSession(st)) setConfig({ bot: bot.id, spot: spot.id });
  last = { spot, opens: again.opens, seed: again.seed, bot };
  latelyBefore = new Map([[flopKey(spot, again.pot), again.seen]]);
  void dealAgain(1);
  return true;
}

/** Deals a new hand (dropping the one in play, which does not count). */
export async function dealHand(): Promise<void> {
  const st = playStore.get(), { spot: spotId, seat } = settingsOf(st);
  const spot: PlaySpot = PLAY_SPOTS.find((s) => s.id === spotId)!;
  const session = st.config.bot === HIDDEN ? openSession(st) ?? newSession(spot, seat, Math.random) : null;
  const bot = botOf(session?.bot ?? st.config.bot);
  const opens = seat === 'random' ? Math.random() < 0.5 : seat === 'opener';
  playStore.set({ dealing: true, error: '', ...(session ? { session } : {}) }); // the last hand stays on screen until the new one is there
  try {
    const show = (v: PlayView) => playStore.set({ view: session ? hideType(v) : v, unnamed: !!session, dealing: false, repeat: 0 });
    const seed = (Math.random() * 2 ** 32) >>> 0;
    latelyBefore = new Map(lately);
    last = session ? null : { spot, opens, seed, bot };
    const v = await table.play(spot, opens, seed, bot, show);
    if (!v) return;
    countHand(dayOf(new Date()));
    const pot = potOf(v.log);
    saveBotHand(v, !!session, { seed, opens, pot, seen: latelyBefore.get(flopKey(spot, pot)) ?? [], set: setTag });
    if (session) {
      lastHidden = v;
      setSession(addHiddenHand(session, v));
    } else saveTotals(bot.id, addHand(storedTotals(bot.id), v));
  } catch (e) {
    // a session without a finished hand is not one yet: its table can still be changed
    playStore.set({ error: (e as Error).message, dealing: false, ...(session && !session.totals.hands ? { session: null } : {}) });
  }
}

/** The last finished hand of the session as it was really played. */
let lastHidden: PlayView | null = null;

/** Ends the session with a guess (null: without one) and shows the type; the hand on screen gets its exploit grades. */
export function reveal(guess: BotId | null): void {
  const st = playStore.get(), session = openSession(st);
  if (!session?.totals.hands || inPlay(st)) return;
  setSession({ ...session, revealed: true, guess });
  if (lastHidden && st.view?.seed === lastHidden.seed) playStore.set({ view: lastHidden });
  if (guess) {
    const record = { guesses: st.record.guesses + 1, right: st.record.right + (guess === session.bot ? 1 : 0) };
    playStore.set({ record });
    browserStore.setItem(RECORD_KEY, JSON.stringify(record));
  }
}
