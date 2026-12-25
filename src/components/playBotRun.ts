// The "Đấu bot" run (T-11a): the hand being played (lib/play/playHand.ts), the session's totals and the loaders. Lives in the
// module, so a hand survives a switch of view or tab.
import { compute } from '../lib/compute';
import { isObject } from '../lib/num';
import { flopFileName } from '../lib/play/flopSet';
import { FLOP_SET_ID } from '../lib/play/flopSetId';
import { playHand, PlayDeps, PlayView } from '../lib/play/playHand';
import { addHand, noTotals, parseTotals } from '../lib/play/review';
import { PLAY_SPOTS, PlaySpot } from '../lib/play/spots';
import { loadActionEvInWorker, solvePostflopInWorker } from '../lib/postflop/postflopClient';
import { fetchGridJson, PreflopSolution } from '../lib/preflopService';
import { browserStore } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

export type Seat = 'opener' | 'bb' | 'random';
export interface PlayConfig { spot: string; seat: Seat }

const CONFIG_KEY = 'gto.playBot', TOTALS_KEY = 'gto.playBotTotals';
const read = (key: string): unknown => { try { return JSON.parse(browserStore.getItem(key) ?? 'null'); } catch { return null; } };

function storedConfig(): PlayConfig {
  const x = read(CONFIG_KEY), o = isObject(x) ? x : {};
  return {
    spot: PLAY_SPOTS.some((s) => s.id === o.spot) ? (o.spot as string) : PLAY_SPOTS[0].id,
    seat: o.seat === 'opener' || o.seat === 'bb' ? o.seat : 'random',
  };
}
export const playStore = moduleStore({
  config: storedConfig(), view: null as PlayView | null, error: '', totals: parseTotals(read(TOTALS_KEY)),
});

export const setConfig = (over: Partial<PlayConfig>) => {
  const config = { ...playStore.get().config, ...over };
  playStore.set({ config });
  browserStore.setItem(CONFIG_KEY, JSON.stringify(config));
};
export const resetTotals = () => { playStore.set({ totals: noTotals() }); browserStore.setItem(TOTALS_KEY, JSON.stringify(noTotals())); };

/** Answers the question on screen. */
let answer: ((i: number) => void) | null = null;
/** Stops the hand being played: its question is dropped and a solve is ended. */
let stop: AbortController | null = null;

export function act(i: number): void {
  const a = answer;
  answer = null;
  a?.(i);
}

const flopUrl = (name: string) => `${import.meta.env.BASE_URL}flops/${FLOP_SET_ID}/${name}.json`;
const files = new Map<string, Promise<unknown>>();
/** A flop file, kept once loaded; a failed load is tried again by the next hand. */
function loadFlop(name: string): Promise<unknown> {
  let p = files.get(name);
  if (!p) {
    p = fetchGridJson(flopUrl(name));
    files.set(name, p);
    p.catch(() => files.delete(name));
  }
  return p;
}

function deps(signal: AbortSignal): PlayDeps {
  const live = <T>(p: Promise<T>): Promise<T> => p.then((x) => { signal.throwIfAborted(); return x; });
  return {
    preflop: (game, opener) => live(compute<PreflopSolution>({ kind: 'preflop', game, opener })),
    flop: (spot, pot, i) => live(loadFlop(flopFileName(spot, pot, i)).catch(() => { throw new Error('Không tải được flop: kiểm tra mạng rồi chia lại'); })),
    solve: async (config, limits) => {
      const sol = await live(solvePostflopInWorker({ config, ...limits }, { signal }));
      return { sol, actionEv: (node, reach) => loadActionEvInWorker(sol.token, node, reach) };
    },
    choose: () => new Promise((ok, fail) => {
      answer = ok;
      signal.addEventListener('abort', () => fail(signal.reason), { once: true });
    }),
    show: (view) => { if (!signal.aborted) playStore.set({ view }); },
  };
}

/** Deals a new hand (dropping the one in play, which does not count). */
export async function dealHand(): Promise<void> {
  stop?.abort();
  answer = null;
  const mine = (stop = new AbortController());
  const { config } = playStore.get();
  const spot: PlaySpot = PLAY_SPOTS.find((s) => s.id === config.spot)!;
  const opens = config.seat === 'random' ? Math.random() < 0.5 : config.seat === 'opener';
  playStore.set({ view: null, error: '' });
  try {
    const v = await playHand(spot, opens, (Math.random() * 2 ** 32) >>> 0, deps(mine.signal));
    const totals = addHand(playStore.get().totals, v);
    playStore.set({ totals });
    browserStore.setItem(TOTALS_KEY, JSON.stringify(totals));
  } catch (e) {
    if (!mine.signal.aborted) playStore.set({ error: (e as Error).message });
  }
}
