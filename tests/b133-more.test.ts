import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { shippedTieMatrix } from './helpers';

// B-133: when the next hand's solve is not ready, the drill asks at most two more decisions of the sub-game at hand.
const worker = vi.hoisted(() => ({ hold: false, waiting: [] as (() => void)[], answer: null as null | ((msg: { game: never; opener: number }) => Promise<unknown>) }));
vi.mock('../src/lib/compute', () => ({
  compute: async (msg: { game: never; opener: number }) => {
    if (worker.hold) await new Promise<void>((go) => worker.waiting.push(go));
    return worker.answer!(msg);
  },
}));
import { answer, levelStore, showNext, start, store } from '../src/components/preflopDrillRun';
import { defaultPfdConfig } from '../src/lib/drillPreflop';
import { rng } from '../src/lib/cards';
import { defaultSettings } from '../src/lib/tournament';

const SEEDS = [1, 2, 3];
const settings = { ...defaultSettings(), tableSize: 9 as const };
const shown = () => store.get().cur!;

describe('preflop drill: more questions while the next hand is solved', () => {
  beforeAll(() => {
    const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async (n) => JSON.parse(readFileSync(new URL(`../public/preflop/${PREFLOP_GRID_ID}/${n}.json`, import.meta.url), 'utf8')), saveData: () => true });
    worker.answer = (msg) => svc.get(msg.game, msg.opener);
  });
  // Seeded draws: a late opener's sub-game (the SB: two decisions) has fewer questions than these tests need.
  let seed = 0;
  beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(rng(SEEDS[seed++])); worker.hold = false; for (const go of worker.waiting.splice(0)) go(); levelStore.set({ state: { ...levelStore.get().state, level: null } }); });

  /** A run on fresh settings whose first hand is on screen while the second one hangs in the worker. */
  async function held() {
    start({ ...defaultPfdConfig(), kinds: ['rfi', 'vsRaise'], stacks: [30, 40] }, { ...settings });
    worker.hold = true;
    while (store.get().loading) { worker.waiting.shift()?.(); await new Promise((go) => setTimeout(go, 5)); } // a sub-game may have nothing to ask
  }

  it('two more of the same stack and opener, all different, then it waits', async () => {
    await held();
    expect(shown().prompt).not.toMatch(/ở SB|BTN open|SB (open|limp)/);
    const first = shown(), keys = [first.key];
    for (let i = 0; i < 2; i++) {
      answer(0);
      showNext();
      expect(store.get().loading).toBe(false);
      expect(store.get().answer).toBeNull();
      expect(shown().stackBb).toBe(first.stackBb);
      keys.push(shown().key);
    }
    expect(new Set(keys).size).toBe(3);
    expect(shown().r).not.toBe(first.r);
    answer(0);
    showNext();
    expect(store.get().loading).toBe(true);
  });

  it('the open of the sub-game is among them', async () => {
    await held();
    const prompts = [shown().prompt];
    answer(0); showNext();
    prompts.push(shown().prompt);
    expect(prompts.some((p) => !/open \d/.test(p))).toBe(true);
  });

  it('not after a level change: the next hand is for the new level', async () => {
    await held();
    answer(0);
    levelStore.set({ state: { ...levelStore.get().state, level: 2 } });
    showNext();
    expect(store.get().loading).toBe(true);
  });
});
