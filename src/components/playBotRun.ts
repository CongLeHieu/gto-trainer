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
import { fetchGridJson, PreflopGridFileError, PreflopSolution } from '../lib/preflopService';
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
  config: storedConfig(), view: null as PlayView | null, error: '', dealing: false, totals: parseTotals(read(TOTALS_KEY)),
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
    // one more try: a hand in play must not end for a single lost request
    p = fetchGridJson(flopUrl(name)).catch((e) => { if (e instanceof PreflopGridFileError) throw e; return fetchGridJson(flopUrl(name)); });
    files.set(name, p);
    p.catch(() => files.delete(name));
  }
  return p;
}

function deps(signal: AbortSignal): PlayDeps {
  const live = <T>(p: Promise<T>): Promise<T> => p.then((x) => { signal.throwIfAborted(); return x; });
  return {
    preflop: (game, opener) => live(compute<PreflopSolution>({ kind: 'preflop', game, opener })),
    flop: (spot, pot, i) => live(loadFlop(flopFileName(spot, pot, i)).catch((e) => { throw new Error(e instanceof PreflopGridFileError ? 'Trang đã có bản mới: hãy tải lại trang' : 'Không tải được flop: kiểm tra mạng'); })),
    solve: async (config, limits) => {
      const sol = await live(solvePostflopInWorker({ config, ...limits }, { signal }));
      return { sol, actionEv: (node, reach) => live(loadActionEvInWorker(sol.token, node, reach)) };
    },
    choose: () => new Promise((ok, fail) => {
      if (signal.aborted) { fail(signal.reason); return; }
      answer = ok;
      signal.addEventListener('abort', () => fail(signal.reason), { once: true });
    }),
    show: (view) => { if (!signal.aborted) playStore.set({ view, dealing: false }); },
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
  playStore.set({ dealing: true, error: '' }); // the last hand stays on screen until the new one is there
  try {
    const v = await playHand(spot, opens, (Math.random() * 2 ** 32) >>> 0, deps(mine.signal));
    mine.signal.throwIfAborted();
    const totals = addHand(playStore.get().totals, v);
    playStore.set({ totals });
    browserStore.setItem(TOTALS_KEY, JSON.stringify(totals));
  } catch (e) {
    if (!mine.signal.aborted) {
      files.clear(); // a damaged file must not come back
      playStore.set({ error: (e as Error).message, dealing: false });
    }
  }
}
