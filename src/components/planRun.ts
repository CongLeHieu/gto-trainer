// Training plan (T-8) without UI: loads the history of both drills (account or this browser), keeps the plan of the day
// and starts its steps in the drill views. Maths in lib/leaks.ts and lib/dailyPlan.ts.
import { decisionLog, logSkipped } from './decisionLog';
import { moduleStore } from './moduleStore';
import { planBar, setView } from './trainerView';
import { buildPlan, DailyPlan, focusConfig, focusPfdConfig, PlanStep, readPlan, stepDone, stepHands, stepTitle } from '../lib/dailyPlan';
import { loadTrainingRows } from '../lib/db';
import { LOCAL_HISTORY_KEY, LOCAL_HISTORY_MAX, parseLocalHistory, readRecord } from '../lib/drill';
import { parsePfdHistory, pfdReplay, PfdReplay, PFD_HISTORY_MAX, PFD_LOCAL_KEY, readPfdDecision } from '../lib/drillPreflopHistory';
import { pfdIcmOffText } from '../lib/drillPreflop';
import { ReplayItem, replayGroups, replaySpot } from '../lib/drillReport';
import { dayOf, groupLabel, joinRows, leakProfile, parseGroup, preflopRow, pushfoldRow, ReviewCard, reviewCards, TrainRow, TrainSrc, wholeWeeksFrom } from '../lib/leaks';
import { isInt, isObject } from '../lib/num';
import { planTag } from '../lib/planTag';
import { preflopGameErrors } from '../lib/preflop';
import { preflopIcmGame } from '../lib/preflopIcm';
import { preflopGameFromSettings } from '../lib/preflopStudy';
import { browserStore } from '../lib/settingsStorage';
import type { TournamentSettings } from '../lib/tournament';

/** `recent`: the newest decisions (leaks, weeks); `review`: older mistakes and their replays too (cards only). */
interface Loaded { recent: TrainRow[]; review: TrainRow[]; from: Partial<Record<TrainSrc, number>> }
export const planStore = moduleStore({
  /** Whose history is loaded or loading ('' signed out). */
  uid: null as string | null,
  loaded: null as Loaded | null,
  err: '',
  plan: null as DailyPlan | null,
});

const rowsOf = <T,>(xs: readonly T[], row: (x: T) => TrainRow | null): TrainRow[] => xs.map(row).filter((r): r is TrainRow => r !== null);

function localRows(): Loaded {
  const pf = rowsOf(parseLocalHistory(browserStore.getItem(LOCAL_HISTORY_KEY)), pushfoldRow);
  const pre = rowsOf(parsePfdHistory(browserStore.getItem(PFD_LOCAL_KEY)), preflopRow);
  return { recent: [...pf, ...pre], review: [], from: { pushfold: wholeWeeksFrom(pf, LOCAL_HISTORY_MAX), preflop: wholeWeeksFrom(pre, PFD_HISTORY_MAX) } };
}

async function accountRows(): Promise<Loaded> {
  const [pf, pre] = await Promise.all([loadTrainingRows('pushfold', readRecord), loadTrainingRows('preflop', readPfdDecision)]);
  const a = rowsOf(pf.recent, pushfoldRow), b = rowsOf(pre.recent, preflopRow);
  return {
    recent: [...a, ...b], review: [...rowsOf(pf.review, pushfoldRow), ...rowsOf(pre.review, preflopRow)],
    from: { pushfold: pf.full ? wholeWeeksFrom(a, 0) : undefined, preflop: pre.full ? wholeWeeksFrom(b, 0) : undefined },
  };
}

/** Loads the history of `uid` ('' signed out) when it is not the loaded one; this page's own answers come from decisionLog. */
export function load(uid: string) {
  const st = planStore.get();
  if (st.uid !== uid) {
    planBar.set({ step: null });
    playing = null;
    planStore.set({ uid, loaded: null, err: '', plan: null });
  } else if (uid && (st.loaded || !st.err)) return; // loaded or loading
  if (!uid) { planStore.set({ loaded: localRows() }); return; }
  planStore.set({ err: '' });
  accountRows().then(
    (loaded) => { if (planStore.get().uid === uid) planStore.set({ loaded }); },
    (e: Error) => { if (planStore.get().uid === uid) planStore.set({ err: `Không tải được lịch sử: ${e.message}` }); },
  );
}

/** The loaded rows with this page's answers: `recent` for the leaks, `history` for the cards. */
export function trainRows(): { recent: TrainRow[]; history: TrainRow[] } {
  const { uid, loaded } = planStore.get();
  if (!loaded) return { recent: [], history: [] };
  const mine = decisionLog.get().rows.filter((x) => x.uid === uid).map((x) => (x.src === 'pushfold' ? pushfoldRow(x.rec) : preflopRow(x.rec))).filter((r): r is TrainRow => r !== null);
  const recent = joinRows(loaded.recent, mine);
  return { recent, history: joinRows(recent, loaded.review) };
}

// ---------------------------------------------------------------------------------------------
// Cards that cannot be replayed on the current settings
// ---------------------------------------------------------------------------------------------

/** Days a skipped card is left out of the plans. */
const SKIP_DAYS = 7;
const skipKey = (uid: string) => `gto.reviewSkip:${uid || 'anon'}`;
/** Skipped cards → the day it happened (the last SKIP_DAYS). */
export function readSkips(uid: string, day: number): Record<string, number> {
  let x: unknown;
  try { x = JSON.parse(browserStore.getItem(skipKey(uid)) ?? '{}'); } catch { return {}; }
  return isObject(x) ? Object.fromEntries(Object.entries(x).filter((e): e is [string, number] => isInt(e[1]) && e[1] <= day && e[1] > day - SKIP_DAYS)) : {};
}
const skippedToday = (uid: string, day: number): Set<string> => new Set(Object.entries(readSkips(uid, day)).filter(([, d]) => d === day).map(([k]) => k));

const pushfoldItem = (settings: TournamentSettings, c: ReviewCard): ReplayItem | null => {
  const it = c.row.src === 'pushfold' ? replaySpot(settings, c.row.rec) : null;
  return it && { ...it, card: c.key };
};
/** null: its game is invalid, or it was an ICM hand and ICM is off with these settings (it would be graded as another hand). */
const preflopItem = (settings: TournamentSettings, c: ReviewCard): PfdReplay | null => {
  if (c.row.src !== 'preflop') return null;
  const it = pfdReplay(settings, c.row.rec);
  const game = preflopGameFromSettings(it.settings, it.stackBb);
  if (preflopGameErrors(game).length) return null;
  if (it.model === 'icm') {
    const ig = preflopIcmGame(it.settings, it.stackBb);
    if (pfdIcmOffText('reason' in ig ? ig.reason : null, game)) return null;
  }
  return { ...it, card: c.key };
};
const ready = (settings: TournamentSettings) => (c: ReviewCard): boolean => (c.row.src === 'pushfold' ? pushfoldItem(settings, c) : preflopItem(settings, c)) !== null;

// ---------------------------------------------------------------------------------------------
// The plan of the day
// ---------------------------------------------------------------------------------------------

const planKey = (uid: string) => `gto.dailyPlan:${uid || 'anon'}`;

/** Makes the plan of `day` the shown one: the stored plan, else a new one from the loaded history. */
export function ensurePlan(settings: TournamentSettings, day: number) {
  const { uid, loaded, plan } = planStore.get();
  if (uid === null || !loaded || plan?.day === day) return;
  let next = readPlan(browserStore.getItem(planKey(uid)), day);
  if (!next) {
    const { recent, history } = trainRows();
    const skips = readSkips(uid, day);
    const can = ready(settings);
    next = buildPlan(recent, history, day, (c) => skips[c.key] === undefined && can(c));
    browserStore.setItem(planKey(uid), JSON.stringify(next));
  }
  planStore.set({ plan: next });
}

export const doneOf = (s: PlanStep, rows: readonly TrainRow[], day: number): number => stepDone(s, rows, day, skippedToday(planStore.get().uid ?? '', day));

/** The step being played, for the bar above the drills. */
let playing: { step: PlanStep; day: number } | null = null;
function updateBar() {
  if (!playing) return;
  const { step, day } = playing;
  planBar.set({ step: { title: stepTitle(step), done: doneOf(step, trainRows().history, day), of: stepHands(step) } });
}
export function closeBar() {
  playing = null;
  if (planBar.get().step) planBar.set({ step: null });
}

let skipsSeen = 0;
decisionLog.subscribe(() => {
  const { skipped } = decisionLog.get();
  const uid = planStore.get().uid;
  if (skipped.length > skipsSeen && uid !== null) {
    const day = dayOf(new Date());
    const map = readSkips(uid, day);
    for (const c of skipped.slice(skipsSeen)) map[c] = day;
    browserStore.setItem(skipKey(uid), JSON.stringify(map));
  }
  skipsSeen = skipped.length;
  updateBar();
});

// ---------------------------------------------------------------------------------------------
// Starting a step
// ---------------------------------------------------------------------------------------------

const pushfoldDrill = () => import('./DrillTab');
const preflopDrill = () => import('./preflopDrillRun');

/** Drills a leak group (also outside the plan); false when the settings leave no such spot. */
export async function startFocus(settings: TournamentSettings, group: string): Promise<boolean> {
  const { src, kind, band } = parseGroup(group);
  const drill = { id: planTag(group), name: groupLabel(src, kind, band) };
  if (src === 'pushfold') {
    const config = focusConfig(settings, group, leakProfile(trainRows().recent).find((l) => l.key === group)?.stage ?? null);
    if (!config) return false;
    const m = await pushfoldDrill();
    setView('pushfold');
    m.startCustom({ ...drill, config, settings });
  } else {
    const m = await preflopDrill();
    m.loadUser(planStore.get().uid ?? ''); // their level
    setView('preflop');
    m.start(focusPfdConfig(group, m.store.get().draft.model, m.levelStore.get().state.level === 1), settings, drill);
  }
  return true;
}

/** Replays `keys` of one drill; the cards that no longer rebuild are skipped. False when none is left. */
async function startReview(settings: TournamentSettings, src: TrainSrc, keys: readonly string[]): Promise<boolean> {
  const { cards } = reviewCards(trainRows().history);
  const todo = keys.map((k) => cards.find((c) => c.key === k)).filter((c): c is ReviewCard => c !== undefined);
  // The chunk first: a failed load must not count cards as skipped.
  const run = src === 'pushfold' ? await pushfoldDrill() : await preflopDrill();
  const build = <T,>(of: (s: TournamentSettings, c: ReviewCard) => T | null): T[] => todo.map((c) => {
    const it = of(settings, c);
    if (!it) logSkipped(c.key);
    return it;
  }).filter((x): x is Awaited<T> & T => x !== null);
  for (const k of keys) if (!todo.some((c) => c.key === k)) logSkipped(k); // no longer in the history
  if ('startReview' in run) {
    const items = build(pushfoldItem);
    if (!items.length) return false;
    setView('pushfold');
    run.startReview(replayGroups(items), settings);
  } else {
    const items = build(preflopItem);
    if (!items.length) return false;
    setView('preflop');
    run.startReplay(items, settings);
  }
  return true;
}

/** Starts (or goes on with) a step in its drill view; false when nothing of it can be played on these settings. */
export async function startStep(settings: TournamentSettings, step: PlanStep, day: number): Promise<boolean> {
  playing = { step, day };
  let ok = true;
  if (step.type === 'focus') ok = await startFocus(settings, step.group);
  else if (step.type === 'review') {
    const seen = new Set(trainRows().history.filter((r) => r.replay && dayOf(r.at) === day).map((r) => r.card));
    const skipped = skippedToday(planStore.get().uid ?? '', day);
    ok = await startReview(settings, step.src, step.cards.filter((c) => !seen.has(c) && !skipped.has(c)));
  } else if (step.src === 'pushfold') {
    (await pushfoldDrill()).leavePlanDrill();
    setView('pushfold');
  } else {
    const m = await preflopDrill();
    if (m.store.get().active?.focus) m.quit();
    setView('preflop');
  }
  if (ok) updateBar(); else closeBar();
  return ok;
}

