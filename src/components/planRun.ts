// Training plan (T-8) without UI: loads the history of both drills (account or this browser), keeps the plan of the day
// and starts its steps in the drill views. Maths in lib/leaks.ts and lib/dailyPlan.ts.
import { decisionLog, logSkipped } from './decisionLog';
import { moduleStore } from './moduleStore';
import type { OvercallReplay } from './OvercallDrill';
import { go, placeStore } from './places';
import { loadReal, realHistory } from './realHandsRun';
import { leaveStep, planBar } from './trainerView';
import { buildPlan, DailyPlan, focusConfig, focusPfdConfig, PlanStep, readPlan, stepMarks, stepHands, stepTitle } from '../lib/dailyPlan';
import { loadTrainingRows } from '../lib/db';
import { DrillConfig, DrillGrade, LOCAL_HISTORY_KEY, LOCAL_HISTORY_MAX, parseLocalHistory, readRecord } from '../lib/drill';
import { parsePfdHistory, pfdReplay, PfdReplay, PFD_HISTORY_MAX, pfdLevelKey, PFD_LOCAL_KEY, readPfdDecision } from '../lib/drillPreflopHistory';
import { PfdConfig, pfdIcmOffText, pfdUnits } from '../lib/drillPreflop';
import { levelKey, parseLevelState } from '../lib/drillLevel';
import { replayCounts, ReplayItem, replayGroups, replaySpot } from '../lib/drillReport';
import { dayOf, groupLabel, joinRows, leakProfile, OVERCALL, parseGroup, preflopRow, pushfoldRow, ReviewCard, reviewCards, reviewSrc, ReviewSrc, TrainRow, TrainSrc, wholeWeeksFrom } from '../lib/leaks';
import { isInt, isObject } from '../lib/num';
import { overcallErrors, overcallStarts, redoPlan } from '../lib/overcallDrill';
import { planTag } from '../lib/planTag';
import { preflopGameErrors } from '../lib/preflop';
import { preflopIcmGame } from '../lib/preflopIcm';
import { preflopGameFromSettings } from '../lib/preflopStudy';
import { realLeaks } from '../lib/realHands';
import { browserStore } from '../lib/settingsStorage';
import type { TournamentSettings } from '../lib/tournament';
import { defaultRunConfig, RunStart } from '../lib/tourneyRun';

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

async function accountRows(uid: string): Promise<Loaded> {
  const [pf, pre] = await Promise.all([loadTrainingRows('pushfold', readRecord), loadTrainingRows('preflop', readPfdDecision), loadReal(uid)]);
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
    closeBar();
    planStore.set({ uid, loaded: null, err: '', plan: null });
  } else if (uid && (st.loaded || !st.err)) return; // loaded or loading
  if (!uid) { void loadReal(''); planStore.set({ loaded: localRows() }); return; } // signed out both are read at once
  planStore.set({ err: '' });
  accountRows(uid).then(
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

// A card played with other payouts / bounties / stage (`changed`) waits until the settings are back: on these ones another
// answer can be right, and the review would grade another question.
const pushfoldItem = (settings: TournamentSettings, c: ReviewCard): ReplayItem | null => {
  if (c.row.src !== 'pushfold') return null;
  const { n, changed } = replayCounts(settings, [c.row.rec]); // cheap: no game is built
  const { mode, bounties } = c.row.rec.spot;
  const fixed = mode === 'chipEV' && !bounties; // no payouts in its EVs
  const it = n && (!changed || fixed) ? replaySpot(settings, c.row.rec) : null;
  return it && { ...it, card: c.key };
};
/** null: its game is invalid, or it was an ICM hand and ICM is off with these settings (it would be graded as another hand). */
const preflopItem = (settings: TournamentSettings, c: ReviewCard): PfdReplay | null => {
  if (c.row.src !== 'preflop') return null;
  const it = pfdReplay(settings, c.row.rec);
  if (it.changed) return null;
  const game = preflopGameFromSettings(it.settings, it.stackBb, !!it.uneven);
  if (preflopGameErrors(game).length) return null;
  if (it.model === 'icm') {
    const ig = preflopIcmGame(it.settings, it.stackBb, !!it.uneven);
    if ('reason' in ig || (!it.uneven && pfdIcmOffText(null, game))) return null;
  }
  return { ...it, card: c.key };
};
const overcallItem = (settings: TournamentSettings, c: ReviewCard): OvercallReplay | null => {
  const again = c.row.src === 'pushfold' ? redoPlan(settings, c.row.rec) : null;
  return again && { ...again, card: c.key };
};
const ready = (settings: TournamentSettings) => (c: ReviewCard): boolean => (reviewSrc(c) === OVERCALL ? overcallItem(settings, c) : c.row.src === 'pushfold' ? pushfoldItem(settings, c) : preflopItem(settings, c)) !== null;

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
    next = buildPlan(recent, history, day, {
      card: (c) => skips[c.key] === undefined && can(c), group: (key) => focusOf(settings, uid, key, recent) !== null,
    }, realLeaks(realHistory.get().rows).flatMap((l) => l.group ?? []));
    browserStore.setItem(planKey(uid), JSON.stringify(next));
  }
  planStore.set({ plan: next });
}

export const marksOf = (s: PlanStep, rows: readonly TrainRow[], day: number): (DrillGrade | null)[] => stepMarks(s, rows, day, skippedToday(planStore.get().uid ?? '', day));
export const doneOf = (...a: Parameters<typeof marksOf>): number => marksOf(...a).length;

/** The step being played, for the bar above the drills; dropped when it is done or the player leaves it (leaveStep). */
let playing: { step: PlanStep; day: number; uid: string } | null = null;
function updateBar() {
  if (!playing) return;
  const { step, day, uid } = playing;
  const of = stepHands(step), done = doneOf(step, trainRows().history, day);
  planBar.set({ step: { title: stepTitle(step), done, of, uid } });
  if (done >= of) playing = null;
}
export function closeBar() {
  playing = null;
  leaveStep();
}

/** Back on the plan: a finished step's bar goes; an unfinished one is still being played, so the drill keeps its bar (UX-3a). */
export function closeDone() {
  const { step } = planBar.get();
  if (step && step.of > 0 && step.done >= step.of) closeBar();
}

let skipsSeen = 0;
decisionLog.subscribe(() => {
  const { skipped } = decisionLog.get();
  const uid = planStore.get().uid;
  if (skipped.length > skipsSeen && uid !== null) {
    const day = playing?.day ?? dayOf(new Date());
    const map = readSkips(uid, day);
    for (const c of skipped.slice(skipsSeen)) map[c] = day;
    browserStore.setItem(skipKey(uid), JSON.stringify(map));
  }
  skipsSeen = skipped.length;
  if (playing && planBar.get().step?.uid !== uid) playing = null; // left, or another player
  updateBar();
});

// ---------------------------------------------------------------------------------------------
// Starting a step
// ---------------------------------------------------------------------------------------------

const pushfoldDrill = () => import('./DrillTab');
const preflopDrill = () => import('./preflopDrillRun');

/** The drill of a leak group for player `uid`, or null when the settings leave no such spot. */
function focusOf(settings: TournamentSettings, uid: string, group: string, rows: readonly TrainRow[]): { src: 'overcall'; start: RunStart } | { src: 'pushfold'; config: DrillConfig } | { src: 'preflop'; config: PfdConfig } | null {
  const { src, kind } = parseGroup(group);
  const leak = leakProfile(rows).find((l) => l.key === group);
  if (kind === OVERCALL) {
    const starts = overcallStarts(settings), start = starts.find((x) => x === leak?.stage) ?? starts[0];
    return overcallErrors(settings, { ...defaultRunConfig(settings), start }).length ? null : { src: 'overcall', start };
  }
  if (src === 'pushfold') {
    const config = focusConfig(settings, group, leak?.stage ?? null, parseLevelState(browserStore.getItem(levelKey(uid))).level === 1);
    return config && { src, config };
  }
  const level = parseLevelState(browserStore.getItem(pfdLevelKey(uid))).level;
  const config = focusPfdConfig(group, 'chipEV', level === 1 || (kind === 'vsRaise' && leak?.position === 'BB'));
  const gameAt = (bb: number) => preflopGameFromSettings(settings, bb);
  if (config.stacks.some((bb) => preflopGameErrors(gameAt(bb)).length) || !pfdUnits(settings.tableSize, config, gameAt).length) return null;
  return { src, config };
}

/** The player changed while a chunk was loading: nothing is started for the old one. */
const gone = (uid: string) => planStore.get().uid !== uid;

/** The player opened another view while a chunk was loading: the drill does not pull them back. */
const away = () => placeStore.get().place !== 'plan';

/** Starts the drill of a leak group; false when the settings leave no such spot. */
async function startFocus(settings: TournamentSettings, group: string): Promise<boolean> {
  const uid = planStore.get().uid ?? '';
  const f = focusOf(settings, uid, group, trainRows().recent);
  if (!f) return false;
  const { src, kind, band } = parseGroup(group);
  const drill = { id: planTag(group), name: groupLabel(src, kind, band) };
  if (f.src === 'overcall') {
    const m = await import('./OvercallDrill');
    if (gone(uid)) return true;
    if (away()) return false;
    m.startPlanned(drill.id, f.start, settings);
    go('overcall');
  } else if (f.src === 'pushfold') {
    const m = await pushfoldDrill();
    if (gone(uid)) return true;
    if (away()) return false;
    m.loadLevel(uid);
    go('pushfold');
    m.startCustom({ ...drill, config: f.config, settings });
  } else {
    const m = await preflopDrill();
    if (gone(uid)) return true;
    if (away()) return false;
    m.loadUser(uid);
    go('preflop');
    m.start({ ...f.config, model: m.store.get().draft.model }, settings, drill);
  }
  return true;
}

/** Replays `keys` of one drill; cards of other settings stay for later. False when none can be played now. */
async function startReview(settings: TournamentSettings, src: ReviewSrc, keys: readonly string[]): Promise<boolean> {
  const uid = planStore.get().uid ?? '';
  const { cards } = reviewCards(trainRows().history);
  const todo: ReviewCard[] = [];
  for (const k of keys) {
    const c = cards.find((x) => x.key === k);
    if (c) todo.push(c); else logSkipped(k); // no longer in the history
  }
  const build = <T,>(of: (s: TournamentSettings, c: ReviewCard) => T | null): T[] => todo.flatMap((c) => of(settings, c) ?? []);
  if (src === OVERCALL) {
    const items = build(overcallItem);
    if (!items.length) return !todo.length;
    const m = await import('./OvercallDrill');
    if (gone(uid)) return true;
    if (away()) return false;
    m.startReview(items, settings);
    go('overcall');
  } else if (src === 'pushfold') {
    const items = build(pushfoldItem);
    if (!items.length) return !todo.length;
    const m = await pushfoldDrill();
    if (gone(uid)) return true;
    if (away()) return false;
    m.loadLevel(uid);
    go('pushfold');
    m.startReview(replayGroups(items), settings);
  } else {
    const items = build(preflopItem);
    if (!items.length) return !todo.length;
    const m = await preflopDrill();
    if (gone(uid)) return true;
    if (away()) return false;
    m.loadUser(uid);
    go('preflop');
    m.startReplay(items, settings);
  }
  return true;
}

/** Starts (or goes on with) a step in its drill view; false when nothing of it can be played on these settings. */
export async function startStep(settings: TournamentSettings, step: PlanStep): Promise<boolean> {
  // The plan's day: a step played past midnight still counts for the plan it belongs to.
  const { plan } = planStore.get();
  const day = plan?.day ?? dayOf(new Date()), uid = planStore.get().uid ?? '';
  playing = { step, day, uid };
  updateBar();
  let ok = false;
  try {
    if (step.type === 'focus') ok = await startFocus(settings, step.group);
    else if (step.type === 'review') {
      const seen = new Set(trainRows().history.filter((r) => r.replay && dayOf(r.at) >= day).map((r) => r.card));
      const skipped = skippedToday(uid, day);
      ok = await startReview(settings, step.src, step.cards.filter((c) => !seen.has(c) && !skipped.has(c)));
    } else {
      ok = true;
      if (step.src === 'pushfold') {
        const m = await pushfoldDrill();
        if (gone(uid)) return true;
        if (away()) return (ok = false);
        m.loadLevel(uid);
        go('pushfold');
        m.startOwn(settings);
      } else {
        const m = await preflopDrill();
        if (gone(uid)) return true;
        if (away()) return (ok = false);
        m.loadUser(uid);
        go('preflop');
        const a = m.store.get().active;
        if (!a || a.focus) m.start(m.store.get().draft, settings);
      }
    }
  } finally {
    if (!ok) closeBar(); // nothing started, or its chunk did not load
  }
  return ok;
}

/** "Luyện" in the leak list: the plan's own step when it has one to finish, else the drill without a count. */
export async function startLeak(settings: TournamentSettings, group: string): Promise<boolean> {
  const { plan, uid } = planStore.get();
  const day = plan?.day ?? dayOf(new Date());
  const step = plan?.steps.find((s) => s.type === 'focus' && s.group === group);
  if (step && doneOf(step, trainRows().history, day) < stepHands(step)) return startStep(settings, step);
  const ok = await startFocus(settings, group);
  if (ok) {
    playing = null; // an unfinished step left for this drill: its count must not take the bar back at the next answer
    planBar.set({ step: { title: stepTitle({ type: 'focus', group, hands: 0 }), done: 0, of: 0, uid: uid ?? '' } });
  }
  return ok;
}
