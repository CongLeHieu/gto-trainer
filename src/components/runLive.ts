// A hand of the tournament run with small raises while it is played (lib/play/tableHand.ts): the loaders, the hero's answers, and the choices
// kept in the browser, so that a reload in the middle of a hand comes back to the same turn.
import { compute } from '../lib/compute';
import { isObject } from '../lib/num';
import { Choice, fits } from '../lib/play/playHand';
import { playTable, TableDeps, TableRules, TableView } from '../lib/play/tableHand';
import type { PreflopSolution } from '../lib/preflopService';
import { browserStore, readJson } from '../lib/settingsStorage';
import type { HandPlan, HeroAct, SideStart } from '../lib/tourneyRun';
import { liveSolve } from './liveSolve';

const KEY = 'gto.tourneyRunHand';
/** Time (ms) between the streets when nobody can bet any more. */
export const RUNOUT_MS = 1100;
/** A choice and the question it answered. */
interface Answer { q: string; c: Choice }
/** `id`: which hand of which run. */
interface Kept { id: string; choices: Answer[]; /** His answers to the shove (and to an all-in over it), when the hand went on after them. */ pre?: HeroAct[] }
/** The question in words: a villain can act otherwise when the street is solved again, and then the old answer does not count. */
const question = (v: TableView): string => { const a = v.ask!; return [a.street, a.pot.toFixed(2), a.toCall.toFixed(2), ...v.acts.map((x) => `${x.seat}${x.text}`), ...a.options.map((o) => o.label)].join('|'); };

const isChoice = (x: unknown): x is Choice => (typeof x === 'number' ? Number.isInteger(x) : isObject(x) && Number.isFinite(x.to));
function keptChoices(id: string): Answer[] {
  const x = readJson(KEY);
  return isObject(x) && x.id === id && Array.isArray(x.choices) && x.choices.every((y) => isObject(y) && typeof y.q === 'string' && isChoice(y.c)) ? [...x.choices] : [];
}
/** His answers to the shove of hand `id`, which goes on: after the flop, or with an all-in over his call. */
export const keepPre = (id: string, pre: HeroAct[]) => { if (keptPre(id).join() !== pre.join()) browserStore.setItem(KEY, JSON.stringify({ id, choices: [], pre } satisfies Kept)); };
export const keptPre = (id: string): HeroAct[] => {
  const x = readJson(KEY), pre = isObject(x) && x.id === id ? [x.pre].flat() : [];
  return pre.every((y) => ['play', 'over', 'fold'].includes(y as string)) ? pre as HeroAct[] : [];
};
export const dropKept = () => browserStore.removeItem(KEY);

/** Aborts with the first of the two (AbortSignal.any is missing in browsers still in use). */
function either(a: AbortSignal, b: AbortSignal): AbortSignal {
  const ctl = new AbortController();
  for (const x of [a, b]) {
    if (x.aborted) ctl.abort(x.reason);
    x.addEventListener('abort', () => ctl.abort(x.reason), { once: true });
  }
  return ctl.signal;
}

export interface LiveHand {
  view: TableView | null;
  /** The hand is on screen: `f` gets every view from now on. A run-out waits for this. */
  watch(f: (v: TableView) => void): void;
  /** The rest of a run-out at once. */
  skip(): void;
  /** The first turn of the hero, or the end of the hand when he has none. */
  ready: Promise<TableView>;
  done: Promise<TableView>;
  act(c: Choice): void;
  stop(): void;
}

export function startLive(id: string, plan: HandPlan, rules: TableRules, from?: SideStart): LiveHand {
  const ctl = new AbortController(), { signal } = ctl;
  const live = <T>(p: Promise<T>): Promise<T> => p.then((x) => { signal.throwIfAborted(); return x; });
  const kept = keptChoices(id), pre = keptPre(id), choices: Answer[] = [];
  let answer: ((c: Choice) => void) | null = null, isReady: (v: TableView) => void = () => {}, failed: (e: unknown) => void = () => {};
  const ready = new Promise<TableView>((ok, no) => { isReady = ok; failed = no; });
  let onView: ((v: TableView) => void) | null = null, seen: () => void = () => {}, hurry: () => void = () => {};
  const onScreen = new Promise<void>((ok) => { seen = ok; }), hurried = new Promise<void>((ok) => { hurry = ok; });
  const deps: TableDeps = {
    preflop: (game, opener, icm) => live(compute<PreflopSolution>({ kind: 'preflop', game, opener, ...(icm ? { icm, lean: true } : {}) }, { signal })),
    solve: (config, limits, ahead) => liveSolve(config, limits, ahead ? either(signal, ahead) : signal),
    show: (v) => { if (signal.aborted) return; hand.view = v; onView?.(v); if (v.runout) isReady(v); },
    pause: () => live(onScreen.then(() => Promise.race([hurried, new Promise<void>((ok) => { setTimeout(ok, RUNOUT_MS); })]))),
    choose: (v) => {
      signal.throwIfAborted();
      const old = kept.shift(), again = old?.q === question(v) ? old.c : undefined, { options, size } = v.ask!;
      if (again !== undefined && fits(again, options, size)) {
        choices.push(old!);
        return Promise.resolve(again);
      }
      kept.length = 0; // a choice that does not fit here: the rest does not either
      isReady(v);
      return new Promise((ok, no) => { answer = ok; signal.addEventListener('abort', () => no(signal.reason), { once: true }); });
    },
  };
  const hand: LiveHand = {
    view: null, ready,
    watch(f) { onView = f; seen(); },
    skip: () => hurry(), done: null as unknown as Promise<TableView>,
    act(c) {
      const a = answer;
      if (!a) return;
      answer = null;
      choices.push({ q: question(hand.view!), c });
      browserStore.setItem(KEY, JSON.stringify({ id, choices, ...(pre ? { pre } : {}) } satisfies Kept));
      a(c);
    },
    stop: () => ctl.abort(),
  };
  hand.done = playTable(plan, rules, deps, from);
  hand.done.then(isReady, failed);
  ready.catch(() => {});
  return hand;
}
