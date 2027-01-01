// The run of the mini-tournament (T-11d): the state (lib/play/miniTourney.ts) in localStorage after every finished hand, and the hand
// on the table. Lives in the module, so a hand survives a switch of view or tab; after a reload the same hand is dealt again.
import { saveBotHand } from './botHistoryRun';
import { playTable } from './playBotRun';
import { dayOf } from '../lib/leaks';
import { addMiniHand, FORCED_BB, forcedHand, MiniConfig, MiniHand, miniHand, MiniState, nextRound, parseMini, parseMiniConfig, roundWon, shortAsk, shortFold, startMini } from '../lib/play/miniTourney';
import { countHand } from '../lib/play/handsToday';
import type { PlayView } from '../lib/play/playHand';
import { browserStore, readJson } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

const STATE_KEY = 'gto.miniTourney', CONFIG_KEY = 'gto.miniTourneyConfig';

export const miniStore = moduleStore({
  config: parseMiniConfig(readJson(CONFIG_KEY)),
  state: parseMini(readJson(STATE_KEY)),
  /** The hand on the table, and what it was dealt from (its own blinds and stacks, also once `state` has moved on). */
  view: null as PlayView | null,
  hand: null as MiniHand | null,
  error: '',
  dealing: false,
});

const table = playTable();
export const actMini = table.act;

function save(state: MiniState | null): void {
  miniStore.set({ state });
  if (state) browserStore.setItem(STATE_KEY, JSON.stringify(state));
  else browserStore.removeItem(STATE_KEY);
}

export const setMiniConfig = (over: Partial<MiniConfig>) => {
  const config = { ...miniStore.get().config, ...over };
  miniStore.set({ config });
  browserStore.setItem(CONFIG_KEY, JSON.stringify(config));
};

/** Deals the next hand of the match; after a won match, the first one against the next opponent. */
export async function dealMini(): Promise<void> {
  let { state } = miniStore.get();
  if (!state || state.done) return;
  if (roundWon(state)) save((state = nextRound(state)));
  const hand = miniHand(state);
  miniStore.set({ dealing: true, error: '' }); // the last hand stays on screen until the new one is there
  try {
    const forced = hand.stackBb <= FORCED_BB;
    const show = (view: PlayView) => miniStore.set({ view, hand, dealing: false });
    const v = forced ? await table.short(shortAsk(hand), forcedHand(hand), shortFold(hand), show) : await table.play(hand.spot, hand.heroOpens, hand.seed, hand.bot, show);
    if (!v) return;
    if (!forced) { countHand(dayOf(new Date())); saveBotHand(v); }
    miniStore.set({ view: v, hand, dealing: false });
    save(addMiniHand(state, hand, v));
  } catch (e) {
    miniStore.set({ error: (e as Error).message, dealing: false });
  }
}

export function startMiniRun(): void {
  save(startMini(miniStore.get().config, (Math.random() * 2 ** 32) >>> 0));
  miniStore.set({ view: null, hand: null });
  void dealMini();
}

/** Leaves the tournament: back to its settings. */
export function quitMini(): void {
  table.drop();
  save(null);
  miniStore.set({ view: null, hand: null, error: '', dealing: false });
}
