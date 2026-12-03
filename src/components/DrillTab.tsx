// Tournament drill (B-6 / T-1): short-stack shove/fold and call/fold spots generated from the tournament settings,
// solved in the worker on the Study path, scored by EV loss. ICM spots deal several hands (different nodes) from one
// solve; the next spot is solved while the user answers. Every request of a run shares one AbortController, so Huỷ and
// Chia lại / Áp dụng stop the solve and the pre-solve in the worker (QA B-6 R-2 / F-2). Leaving the view aborts
// nothing: an abort restarts the shared worker and loses the Study caches, so the running requests finish and their
// result is in the module store on return.
// Difficulty levels (T-2, lib/drillLevel.ts): the level picks the node types of the next spot generated and the hand of
// the next hand shown (dealing happens when a hand is shown, not when its spot is solved). Session report and
// "Drill lại" (T-4): the report is a lazy chunk (SessionReport.tsx), prefetched when a "Báo cáo" button is hovered or
// focused; the report of a session of this page load (current or ended with "Phiên mới") is read from memory. A replay
// run solves the rebuilt spots one game at a time (items of one game in one request, perf T-A F-3; one game ahead while
// answering), then the normal drill continues. Huỷ or a failed solve keeps the unfinished items, and "Thử lại" resumes
// them (QA T-A R-2). The answer feedback and range grid are a lazy chunk too (DrillFeedback.tsx, perf T-A F-2), loaded
// when the first spot is shown. The history panel is part of this chunk.
// RNG and speed modes (T-B): Cấp 3–4 set them, Tự chọn has its own toggles. Their dealing, scoring, decision clock,
// toggles and timer bar are the lazy DrillModes chunk (with lib/drillRng.ts / lib/drillTimebank.ts), loaded with the
// first spot's solve, so it is there when a hand is shown (`M`). A hand's modes and RNG roll are fixed when it is shown.
// A replay never runs the timebank (RNG: a new roll).
// Maths in lib/drill.ts; persistence in lib/db.ts (signed in) or localStorage (signed out).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { User } from '@supabase/supabase-js';
import { Card } from './Card';
import { useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { CONTROL, TEXT_ENTRY } from './keys';
import { dateText, fmtBb } from './display';
import { SKIPPED_NOTE, StatsLine, StatsRow } from './DrillStatsLine';
import { LazySlot } from './ErrorBoundary';
import { lazyRetry } from './lazyRetry';
import { moduleStore } from './moduleStore';
import { compute } from '../lib/compute';
import { DrillHistoryRow, loadDrillDecisions, saveDrillDecision, SessionExpiredError } from '../lib/db';
import {
  appendLocalHistory, DealtHand, defaultDrillConfig, DrillAction, drillBountyBb, DrillConfig, drillMode, drillPko, drillRecord,
  DrillRecord, DrillScore, drillSeats, DrillSetupError, DrillSpot, drillStageSettings, DRILL_STAGES, DRILL_STAGE_LABELS, drillStats, EARLY_PKO_NOTE,
  generateSpot, GRADE_LIMITS, handsPerSolve, historySummary, isGood, LOCAL_HISTORY_MAX,
  MAX_BB, mergeHistoryRows, MIN_BB, NODE_LABELS, OPEN_SHOVE_MAX_BB, parseLocalHistory, playWord, scoreDecision,
} from '../lib/drill';
import {
  adaptStep, dealForLevel, defaultLevelState, DEMOTE_GOOD, DEMOTE_MIN_N, DrillLevel, DrillModes, level1Dealable, levelBanner, LEVELS, LEVEL_WINDOW, LevelChange,
  levelConfig, levelConfigErrors, levelDesc, levelKey, levelLabel, LevelState, MAX_LEVEL, parseLevelState, PROMOTE_ACC, PROMOTE_GOOD, PROMOTE_HARD_GOOD,
  PROMOTE_HARD_MIN_N, PROMOTE_MIN_N, windowStats,
} from '../lib/drillLevel';
import type { ReplayItem } from '../lib/drillReport';
import { dealWeighted } from '../lib/trainer';
import { effectiveStack, StudyNode } from '../lib/study';
import { browserStore } from '../lib/settingsStorage';
import { anteLabel, paidCount, TABLE_SIZES, tableLabel, TableSize, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { DrillSolution } from '../lib/worker';

type Report = DrillSolution[number];
/** A solved spot at one node, before its hand is dealt; `replay`: the replayed mistake it rebuilds. */
interface Solved { spot: DrillSpot; r: Report; replay?: ReplayItem }
/**
 * A spot shown with its hand, dealt at `level` (null: Tự chọn or a replay); `pos`: a replay's number in its run and the
 * run size without the skipped items; `modes`: RNG / timebank of the hand; `roll`: the RNG roll (RNG mode only).
 */
export interface Prepared extends Solved { deal: DealtHand; level: DrillLevel | null; pos?: [number, number]; modes: DrillModes; roll?: number }
export interface Answer { score: DrillScore; record: DrillRecord }
type Active = { config: DrillConfig; settings: TournamentSettings };
/**
 * Open session report: the current session (in-memory records), an ended one of this page load (in-memory `records`),
 * or a past one (local records signed out, or `id` loaded from the DB signed in). `owner`: the user it was opened for
 * ('' signed out; QA T-A R-4: closed when the user changes). `partial`: the local history no longer holds the session's
 * oldest decisions (QA T-A R-5).
 */
type ReportView = { records?: DrillRecord[]; id?: string; current?: boolean; owner: string; partial?: boolean };

// Session report (T-4): own chunk with lib/drillReport.ts. Answer feedback and range grid: own chunk
// (DrillFeedback.tsx), prefetched when the first spot is shown.
const SessionReport = lazyRetry(() => import('./SessionReport'));
const loadFeedback = () => import('./DrillFeedback');
const Feedback = lazyRetry(() => loadFeedback().then((m) => ({ default: m.Feedback })));
const MiniGrid = lazyRetry(() => loadFeedback().then((m) => ({ default: m.MiniGrid })));
/** RNG / speed modes chunk (T-B): `M` once loaded (it is awaited with the first spot of every run). */
let M: typeof import('./DrillModes') | null = null;
let modesLoad: Promise<typeof import('./DrillModes')> | null = null;
const modesReady = () => (modesLoad ??= import('./DrillModes').then((m) => (M = m), (e) => { modesLoad = null; throw e; }));
const ModesRow = lazyRetry(() => modesReady().then((m) => ({ default: m.ModesRow })));
/** Hover / focus of a "Báo cáo" button: the report chunk starts loading before the click. */
const reportPrefetch = { onMouseEnter: SessionReport.preload, onFocus: SessionReport.preload };

const LOCAL_KEY = 'gto.drillHistory:anon';
/** Spots generated before giving up when no candidate node has a real decision. */
const ATTEMPTS = 4;
const CANCELLED = 'Đã huỷ. Bấm Thử lại để giải tình huống khác.';
const NO_SPOT = 'Không tìm được tình huống có quyết định thật (mọi node đều hiếm hoặc bắt buộc call). Thử đổi stack hoặc loại tình huống.';

const newSessionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

// Module-level: a running drill survives tab switches (its requests keep running and land here).
const store = moduleStore({
  /** Draft config (null = defaults from the settings) and the config / settings the running drill uses. */
  draft: null as DrillConfig | null,
  active: null as Active | null,
  cur: null as Prepared | null,
  answer: null as Answer | null,
  loading: false,
  /** `retry`: another attempt can succeed ("Thử lại" shown); config errors cannot. */
  err: null as { msg: string; retry: boolean } | null,
  saveErr: '',
  sessionId: newSessionId(),
  session: [] as DrillRecord[],
  /** ICM EV lost this session in buy-ins (the records keep the share of the pool; pools differ per spot). */
  sessionBuyIns: 0,
  report: null as ReportView | null,
  /** Result of the last replay run (session panel); `left` > 0: stopped with that many mistakes not replayed. */
  replayDone: null as { good: number; n: number; skipped: number; left: number } | null,
});
type State = ReturnType<typeof store.get>;
/** Solve progress of the spot being loaded: its own store, so progress ticks only re-render the status line. */
const progressStore = moduleStore({ progress: null as [number, number] | null });

/**
 * History rows of `key` (the signed-in user id, '' signed out), loaded once per key and kept while the view is
 * unmounted. `local`: the signed-out list as read from localStorage (validated once; answers are appended to it).
 */
const historyStore = moduleStore({ key: null as string | null, rows: [] as DrillHistoryRow[], err: '' });
let local: DrillRecord[] = [];
/**
 * Sessions ended with "Phiên mới" in this page load, by session id (the last ENDED_MAX): their report is read from
 * memory, with no DB round trip (and no wait for saves still in flight). Only sessions of earlier page loads are loaded
 * from the DB.
 */
const ENDED_MAX = 5;
const ended = new Map<string, DrillRecord[]>();

/**
 * Difficulty level state of `key` (levelKey: per signed-in user / anon), read once per key from localStorage and
 * written on every change. `banner`: the last answer changed the level (shown until the next answer).
 */
const levelStore = moduleStore({ key: null as string | null, state: defaultLevelState(), banner: null as LevelChange });

function loadLevel(uid: string | undefined) {
  const key = levelKey(uid);
  if (levelStore.get().key !== key) levelStore.set({ key, state: parseLevelState(browserStore.getItem(key)), banner: null });
}

function setLevelState(state: LevelState, banner: LevelChange = null) {
  levelStore.set({ state, banner });
  const { key } = levelStore.get();
  if (key) browserStore.setItem(key, JSON.stringify(state));
}

/** Loads the history of user `uid` (localStorage when signed out), unless it is the one already loaded. */
function loadHistory(uid: string | undefined) {
  const key = uid ?? '';
  if (historyStore.get().key === key) return;
  if (!uid) {
    local = parseLocalHistory(browserStore.getItem(LOCAL_KEY));
    historyStore.set({ key, rows: local, err: '' });
    return;
  }
  historyStore.set({ key, rows: [], err: '' });
  loadDrillDecisions().then(
    // Rows saved while loading are kept (QA B-6 R-4): they were prepended to the emptied list.
    (r) => { if (historyStore.get().key === key) historyStore.set({ rows: mergeHistoryRows(r, historyStore.get().rows) }); },
    // key reset: the next visit of the view loads again.
    (e: Error) => { if (historyStore.get().key === key) historyStore.set({ key: null, err: `Không tải được lịch sử: ${e.message}` }); },
  );
}

/** Generation of the running drill: results of an older one (config / restart / cancel) are dropped. */
let gen = 0;
/** Aborts every request of the current generation: its spot being solved and the pre-solved next one. */
let ctl: AbortController | null = null;
/** The next spot, solved while the user answers the current one(s). */
let nextJob: { gen: number; promise: Promise<Solved[]> } | null = null;
/** More hands of the current solved spot, dealt before the next spot (ICM, perf B-6 F-1). */
let queue: Solved[] = [];
/**
 * "Drill lại" run (T-4): the rebuilt spots grouped by game (one solve each, perf T-A F-3), the next group to solve, the
 * items not answered or skipped yet (`left`), the run size, answers and Best / Correct ones, items skipped (no real
 * decision under the current settings). Its spots come first from produce (one group ahead, like the normal
 * pre-solve). It ends when its last item is answered or skipped; a new run, Chia lại or Áp dụng stop it (the partial
 * result is shown); Huỷ and a failed solve keep it, and "Thử lại" resumes its `left` items (QA T-A R-2).
 */
interface ReplayRun { groups: ReplayItem[][]; at: number; left: Set<ReplayItem>; good: number; n: number; skipped: number }
let rp: ReplayRun | null = null;

const abortError = () => new DOMException(CANCELLED, 'AbortError');
const progressOf = (g: number) => (d: number, t: number) => { if (g === gen && store.get().loading) progressStore.set({ progress: [d, t] }); };

/** Ends the replay run `run` if it is the current one: its result in the session panel (stopped: only after progress). */
function endReplay(run: ReplayRun, stopped: boolean) {
  if (rp !== run) return;
  rp = null;
  if (!stopped || run.n + run.skipped > 0) store.set({ replayDone: { good: run.good, n: run.n, skipped: run.skipped, left: run.left.size } });
}

/** An item of the run is answered (`good`: Best / Correct) or skipped (`good` undefined); the last one ends the run. */
function settle(run: ReplayRun, item: ReplayItem, good?: boolean) {
  if (!run.left.delete(item)) return;
  if (good === undefined) run.skipped++;
  else {
    run.n++;
    if (good) run.good++;
  }
  if (!run.left.size) endReplay(run, false);
}

const sameNode = (a: StudyNode, b: StudyNode) => a.action === b.action && a.hero === b.hero && a.opener === b.opener;

/**
 * Generates spots until one has a real decision, solved in the worker. The node types come from the level when the
 * spot is generated; the hands are dealt when shown (show), so a level change applies to the next hand shown, but spots
 * already solved keep their node type: after a demotion to Cấp 1, up to 3 queued / pre-solved call spots can still
 * appear (accepted: re-solving would cost seconds per ICM spot). At Cấp 1 a node with only hard hands is no real
 * decision for the level (QA T-A P-3).
 */
async function prepare(a: Active, g: number, signal: AbortSignal): Promise<Solved[]> {
  for (let i = 0; i < ATTEMPTS; i++) {
    if (g !== gen || signal.aborted) throw abortError();
    const level = levelStore.get().state.level;
    const spot = generateSpot(a.settings, levelConfig(a.config, level));
    const rs = (await compute<DrillSolution>({
      kind: 'drill', game: spot.game, nodes: spot.candidates, count: handsPerSolve(spot.game.mode), cache: a.config.stacks === 'equal',
    }, { signal, onProgress: progressOf(g) })).filter((r) => level !== 1 || level1Dealable(r));
    if (rs.length) return rs.map((r) => ({ spot, r }));
  }
  throw new DrillSetupError(NO_SPOT, true);
}

/**
 * Deals the hand of a solved spot as it is shown: at the current level and modes, or the replayed class (a new random
 * combo; no timebank, RNG with a new roll when the mistake was played in RNG mode). The RNG roll is drawn here.
 */
function show(s: Solved): Prepared {
  const replay = s.replay;
  const level = replay ? null : levelStore.get().state.level;
  // M is loaded with the first spot of the run (start); without it (never in practice) the hand has no modes.
  const modes: DrillModes = !M ? { rng: false, timebank: null } : replay ? { rng: !!replay.rng, timebank: null } : M.modesAt(level);
  const deal = replay ? () => ({ ...dealWeighted([replay.cls], 1), hard: replay.hard ?? false }) : () => dealForLevel(s.r, level, store.get().active?.config.hardShare ?? 0);
  const dealt = M ? M.dealModes(s.r, modes, deal) : { deal: deal() };
  const pos: [number, number] | undefined = replay && rp ? [rp.n + 1, rp.n + rp.left.size] : undefined;
  return { ...s, ...dealt, level, modes, ...(pos ? { pos } : {}) };
}

/**
 * The next solved spot(s): the next game of the replay run while it has items (one uncached `drill` request for all of
 * the game's items; items without a real decision are skipped), else a new spot (prepare).
 */
async function produce(a: Active, g: number, signal: AbortSignal): Promise<Solved[]> {
  const run = rp;
  while (run && rp === run && run.at < run.groups.length) {
    if (g !== gen || signal.aborted) throw abortError();
    const group = run.groups[run.at++].filter((it) => run.left.has(it));
    if (!group.length) continue;
    const rs = await compute<DrillSolution>({
      kind: 'drill', game: group[0].spot.game, nodes: group.map((it) => it.spot.candidates[0]), count: group.length, cache: group[0].cache,
    }, { signal, onProgress: progressOf(g) });
    if (g !== gen) throw abortError();
    const out: Solved[] = [];
    for (const it of group) {
      const r = rs.find((x) => sameNode(x.node, it.spot.candidates[0]));
      if (r) out.push({ spot: it.spot, r, replay: it });
      else settle(run, it);
    }
    if (out.length) return out;
  }
  return prepare(a, g, signal);
}

/** Stops the run's requests in the worker (the spot being solved and the pre-solve) and drops its queued hands. */
function stopRun() {
  ctl?.abort();
  ctl = null;
  nextJob = null;
  queue = [];
}

/** Stops the current generation and starts a new one. */
function newGen(): number {
  stopRun();
  ctl = new AbortController();
  return ++gen;
}

function prefetch() {
  const a = store.get().active;
  if (!a || !ctl || (nextJob && nextJob.gen === gen)) return;
  const promise = produce(a, gen, ctl.signal);
  promise.catch(() => {}); // errors are reported when the user asks for the next spot
  nextJob = { gen, promise };
}

const errorOf = (e: Error): NonNullable<State['err']> => {
  if (e.name === 'AbortError') return { msg: CANCELLED, retry: true };
  if (e instanceof DrillSetupError) return { msg: e.message, retry: e.retry };
  return { msg: workerErrorMessage(e.message, 'Thử lại'), retry: true };
};

/** Shows a prepared spot (or the error) if the drill is still the same generation. */
function land(g: number, p: Promise<Solved[]>) {
  p.then(
    ([cur, ...rest]) => {
      if (g !== gen) return;
      queue = rest;
      progressStore.set({ progress: null });
      store.set({ cur: show(cur), answer: null, loading: false, err: null });
      void Feedback.preload(); // the feedback chunk, cached before the first answer
      prefetch();
    },
    (e: Error) => {
      if (g !== gen) return;
      progressStore.set({ progress: null });
      const err = errorOf(e);
      // No "Thử lại" (config error): the replay cannot resume, show its result.
      if (rp && !err.retry) endReplay(rp, true);
      store.set({ loading: false, err });
    },
  );
}

/**
 * (Re)starts the drill with this config and settings (stops the previous run's requests). `mode`: 'new' (Bắt đầu,
 * Chia lại, Áp dụng: a replay run in progress stops), 'resume' (Thử lại: the replay run's unfinished items first), or
 * a new "Drill lại" run: its grouped items and the mistakes that did not rebuild (counted as skipped).
 */
type StartMode = 'new' | 'resume' | { groups: ReplayItem[][]; skipped: number };

function start(config: DrillConfig, settings: TournamentSettings, mode: StartMode = 'new') {
  const g = newGen();
  const active = { config, settings };
  if (typeof mode === 'object') {
    store.set({ report: null, replayDone: null });
    if (rp) endReplay(rp, true);
    rp = { groups: mode.groups, at: 0, left: new Set(mode.groups.flat()), good: 0, n: 0, skipped: mode.skipped };
    if (!rp.left.size) endReplay(rp, false); // nothing rebuilt: only the skipped note
  } else if (mode === 'resume' && rp) rp.at = 0;
  else if (rp) endReplay(rp, true);
  progressStore.set({ progress: null });
  store.set({ active, cur: null, answer: null, loading: true, err: null });
  // The modes chunk loads while the first spot is solved (show needs it).
  land(g, Promise.all([produce(active, g, ctl!.signal), modesReady()]).then(([x]) => x));
}

/**
 * "Drill lại" (aborts the current run's requests like Chia lại; the first game is solved right away), then the running
 * drill continues; without one, the draft config and the settings (`fallback`, valid: SessionReport disables the
 * button otherwise, QA T-A R-6).
 */
function startReplay(groups: ReplayItem[][], skipped: number, fallback: Active) {
  const st = store.get();
  const a = st.active ?? fallback;
  if (!st.draft) store.set({ draft: a.config });
  start(a.config, a.settings, { groups, skipped });
}

function next() {
  const st = store.get();
  if (!st.active || st.loading) return;
  const more = queue.shift();
  if (more) {
    store.set({ cur: show(more), answer: null, err: null });
    prefetch();
    return;
  }
  const job = nextJob && nextJob.gen === gen ? nextJob : null;
  nextJob = null;
  if (!job) { start(st.active.config, st.active.settings, 'resume'); return; }
  progressStore.set({ progress: null });
  store.set({ loading: true, err: null });
  land(gen, job.promise);
}

/** Stops every request of the run (Huỷ); a replay run keeps its unfinished items for "Thử lại". */
function cancel() {
  gen++;
  stopRun();
  progressStore.set({ progress: null });
  const msg = rp ? `Đã huỷ. Bấm Thử lại để tiếp tục Drill lại (còn ${rp.left.size} lỗi).` : CANCELLED;
  store.set({ loading: false, err: { msg, retry: true } });
}

/**
 * Records an answer ('timeout': the timebank ran out, scored as the worse-EV action): session, then the history
 * (Supabase when signed in, else localStorage).
 */
function answerSpot(action: DrillAction | 'timeout', uid: string | undefined) {
  const s = store.get();
  if (!s.cur || s.answer || s.loading) return;
  const { spot, r, deal, replay, level, modes, roll } = s.cur;
  const score1 = (a: DrillAction) => scoreDecision(r, deal.cls, a);
  // M is loaded whenever a hand is shown; a timeout only comes from its clock.
  const { score, rng } = M ? M.scoreModes(r, deal.cls, action, roll, score1) : { score: score1(action === 'timeout' ? 'fold' : action), rng: undefined };
  const extra = { rng, timeout: action === 'timeout', ms: M ? M.clockStop(s.cur) : 0, ...(modes.timebank ? { tb: modes.timebank } : {}) };
  const record = drillRecord(spot, r.node, deal.cls, score, s.sessionId, new Date(), replay ? { hard: deal.hard, replay: true, ...extra } : { hard: deal.hard, level, ...extra });
  store.set({ answer: { score, record }, session: [...s.session, record], sessionBuyIns: s.sessionBuyIns + (score.lossShare ?? 0) * spot.pool });
  if (replay && rp) settle(rp, replay, isGood(score.grade));
  // Adaptive level (replays and Tự chọn answers are not counted); a change shows its banner until the next answer.
  const lv = levelStore.get();
  const step = adaptStep(lv.state, record);
  if (step.state !== lv.state) setLevelState(step.state, step.change);
  else if (lv.banner) levelStore.set({ banner: null });
  if (!uid) {
    local = appendLocalHistory(local, record);
    browserStore.setItem(LOCAL_KEY, JSON.stringify(local));
    if (historyStore.get().key === '') historyStore.set({ rows: local });
    return;
  }
  saveDrillDecision(uid, record)
    .then((saved) => {
      store.set({ saveErr: '' });
      if (saved && historyStore.get().key === uid) historyStore.set({ rows: [{ ...record, ...saved }, ...historyStore.get().rows] });
    })
    .catch((e: Error) => store.set({
      // Signed in here but the session is gone (expired): the decision was not saved (QA B-6 R-4).
      saveErr: e instanceof SessionExpiredError
        ? 'Không lưu được kết quả: phiên đăng nhập đã hết hạn. Đăng nhập lại để lưu vào tài khoản.'
        : `Không lưu được kết quả: ${e.message}`,
    }));
}

/** "Phiên mới": the session ends (kept in memory for its report) and a new one starts; its open report closes. */
function newSession() {
  const st = store.get();
  ended.set(st.sessionId, st.session);
  if (ended.size > ENDED_MAX) ended.delete(ended.keys().next().value!);
  store.set({ session: [], sessionBuyIns: 0, sessionId: newSessionId(), report: st.report?.current ? null : st.report });
}

/**
 * Opens the report of a session: the current one and the ones ended in this page load from memory (perf T-A F-6); a
 * past one from the local records signed out (partial when the capped local history lost its oldest decisions), signed
 * in SessionReport loads the DB rows.
 */
function openReport(id: string, uid: string | undefined) {
  const owner = uid ?? '';
  const records = ended.get(id);
  if (id === store.get().sessionId) store.set({ report: { current: true, owner } });
  else if (records) store.set({ report: { id, owner, records } });
  else if (uid) store.set({ report: { id, owner } });
  else {
    const partial = local.length >= LOCAL_HISTORY_MAX && local[0]?.session_id === id;
    store.set({ report: { id, owner, records: local.filter((r) => r.session_id === id), partial } });
  }
}

export function DrillTab({ user }: { user: User | null }) {
  const settings = useTournamentSettings();
  const st = store.use();
  const draft = useMemo(() => st.draft ?? defaultDrillConfig(settings), [st.draft, settings]);
  const uid = user?.id;
  const history = historyStore.use();
  useEffect(() => loadHistory(uid), [uid]);
  // Before paint: the first render must not show (or start with) another user's / the default level.
  useLayoutEffect(() => loadLevel(uid), [uid]);
  const { state: lv, banner } = levelStore.use();
  const level = lv.level;
  const errors = useMemo(() => levelConfigErrors(draft, level, settings), [draft, settings, level]);
  const { cur, answer } = st;
  // A report opened for another user (sign-out / account switch) is closed (QA T-A R-4).
  const owner = uid ?? '';
  const report = st.report?.owner === owner ? st.report : null;
  useEffect(() => { if (store.get().report && store.get().report?.owner !== owner) store.set({ report: null }); }, [owner]);
  // The drill no longer matches what the user set up: offer to apply.
  const changed = !!st.active && (st.active.settings !== settings || st.active.config !== st.draft);
  const act = useCallback((action: DrillAction) => answerSpot(action, uid), [uid]);

  // Keyboard: S = shove (open), C = call (facing a shove), F = fold, Space / Enter = next. One listener.
  const blocked = useSettingsDialogOpen();
  const keys = useRef({ act, blocked });
  keys.current = { act, blocked };
  // The clock pauses while the settings dialog is open or the page is hidden.
  useEffect(() => { void modesReady().then((m) => m.clockPause('dialog', blocked), () => {}); }, [blocked]);
  useEffect(() => {
    const onVis = () => { void modesReady().then((m) => m.clockPause('hidden', document.hidden), () => {}); };
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (keys.current.blocked || e.ctrlKey || e.metaKey || e.altKey || e.repeat || t?.closest?.(TEXT_ENTRY)) return;
      const s = store.get();
      const k = e.key.toLowerCase();
      const node = s.cur?.r.node.action;
      if ((k === 's' && node === 'open') || (k === 'c' && node === 'call')) keys.current.act('play');
      else if (k === 'f') keys.current.act('fold');
      else if ((e.key === ' ' || e.key === 'Enter') && !t?.closest?.(CONTROL) && s.answer) { e.preventDefault(); next(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const startNow = () => {
    store.set({ draft });
    start(draft, settings);
  };

  return (
    <div className="two-col drill">
      <div className="panel">
        <h2>Drill giải đấu — push/fold ≤ 20bb</h2>
        <p className="muted small">
          Mỗi ván một quyết định shove / fold hoặc call / fold, tình huống tạo từ Thiết lập giải. Chấm điểm theo EV mất so với lời giải
          Nash push/fold (chipEV hoặc ICM) của chính tình huống đó.
        </p>
        <ConfigPanel draft={draft} errors={errors} open={!st.active} settings={settings} level={level} />
        <div className="row">
          <button className="primary" disabled={errors.length > 0} onClick={startNow}>{st.active ? (changed ? 'Áp dụng & chia lại' : 'Chia lại') : 'Bắt đầu drill'}</button>
          <LevelPicker state={lv} nodes={draft.nodes} />
          {changed && <span className="warn small">Cấu hình hoặc thiết lập giải đã đổi — bấm Áp dụng để dùng.</span>}
        </div>
        {banner && <p role="status" className="dr-level-banner small">{levelBanner(banner, (st.active?.config ?? draft).nodes)}</p>}
        {errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {st.loading && (
          <div className="row" role="status">
            <Progress />
            <button onClick={cancel}>Huỷ</button>
          </div>
        )}
        {st.err && (
          <div className="row">
            <span className="error small">{st.err.msg}</span>
            {st.active && st.err.retry && <button onClick={() => start(st.active!.config, st.active!.settings, 'resume')}>Thử lại</button>}
          </div>
        )}
        {cur && <SpotView p={cur} answer={answer} act={act} uid={uid} />}
        {st.saveErr && <p className="error small">{st.saveErr}</p>}
      </div>
      <div>
        {cur && answer && <LazySlot><MiniGrid p={cur} /></LazySlot>}
        {report && (
          <ReportPanel
            view={report} session={st.session} buyIns={st.sessionBuyIns} settings={settings} fallback={{ config: draft, settings }}
            blocked={!st.active && errors.length ? errors[0] : ''}
          />
        )}
        <SessionPanel session={st.session} buyIns={st.sessionBuyIns} level={lv} replayDone={st.replayDone} uid={uid} />
        <HistoryPanel rows={history.rows} signedIn={!!uid} err={history.err} uid={uid} />
      </div>
    </div>
  );
}

/** "Đang giải tình huống… bước d/t": the only part that re-renders on progress ticks. */
function Progress() {
  const { progress } = progressStore.use();
  return <span className="muted small">Đang giải tình huống… {progress ? `bước ${progress[0]}/${progress[1]}` : ''}</span>;
}

/** "Độ khó" select and the Tự động checkbox: not part of the drill config (no re-solve, no "Áp dụng" state). */
function LevelPicker({ state, nodes }: { state: LevelState; nodes: DrillConfig['nodes'] }) {
  const { level, auto } = state;
  return (
    <>
      <label className="dr-level-pick">Độ khó{' '}
        <select
          aria-label="Độ khó" value={level ?? 'custom'}
          // A manual change clears the window (the progress counts answers at the new level).
          onChange={(e) => setLevelState({ ...state, level: e.target.value === 'custom' ? null : (+e.target.value as DrillLevel), window: [] })}
        >
          {LEVELS.map((l) => <option key={l} value={l}>{levelLabel(l, nodes)}</option>)}
          <option value="custom">Tự chọn (theo cấu hình)</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={auto} disabled={level === null} onChange={(e) => setLevelState({ ...state, auto: e.target.checked })} /> Tự động lên/xuống cấp
      </label>
    </>
  );
}

function ConfigPanel({ draft, errors, open, settings, level }: {
  draft: DrillConfig; errors: string[]; open: boolean; settings: TournamentSettings; level: DrillLevel | null;
}) {
  const set = (patch: Partial<DrillConfig>) => store.set({ draft: { ...draft, ...patch } });
  const toggleNode = (n: 'open' | 'call', on: boolean) => set({ nodes: on ? [...new Set([...draft.nodes, n])] : draft.nodes.filter((x) => x !== n) });
  const mode = drillMode(draft);
  // Fewer players left than seats (e.g. a Sit & Go bubble): the drill plays short-handed (QA B-6 R-1).
  const left = useMemo(() => drillStageSettings(settings, draft).playersLeft, [settings, draft]); // draft is memoized (DrillTab)
  const seats = drillSeats(left, draft);
  // Cấp 1 drills open shove whatever the checkboxes say; they stay editable while the draft has no node type (QA T-A
  // R-1: that config is rejected, since a promotion would use it).
  const lockNodes = level === 1 && draft.nodes.length > 0;
  return (
    <details className="dr-config" open={open}>
      <summary className="small">
        Cấu hình: {DRILL_STAGE_LABELS[draft.stage]}, {tableLabel(draft.tableSize)}, {draft.minBb}–{draft.maxBb}bb, {mode === 'icm' ? 'ICM' : 'chipEV'}
        {drillPko(draft) ? ', PKO' : ''}{errors.length ? ' (chưa hợp lệ)' : ''}
      </summary>
      <div className="row">
        <label>Giai đoạn{' '}
          <select aria-label="Giai đoạn" value={draft.stage} onChange={(e) => set({ stage: e.target.value as DrillConfig['stage'] })}>
            {DRILL_STAGES.map((s) => <option key={s} value={s}>{DRILL_STAGE_LABELS[s]}</option>)}
          </select>
        </label>
        <label>Bàn{' '}
          <select aria-label="Số ghế" value={draft.tableSize} onChange={(e) => set({ tableSize: +e.target.value as TableSize })}>
            {TABLE_SIZES.map((n) => <option key={n} value={n}>{tableLabel(n)}</option>)}
          </select>
        </label>
        <label>Mô hình EV{' '}
          <select aria-label="Mô hình EV" value={draft.model} onChange={(e) => set({ model: e.target.value as DrillConfig['model'] })}>
            <option value="auto">Tự động (early chipEV, sau đó ICM)</option>
            <option value="chipEV">chipEV</option>
            <option value="icm">ICM</option>
          </select>
        </label>
      </div>
      <div className="row">
        <label>Stack từ{' '}
          <input className="num-input" type="number" aria-label="Stack nhỏ nhất" min={MIN_BB} max={MAX_BB} step={0.5} value={draft.minBb} onChange={(e) => set({ minBb: +e.target.value })} />
        </label>
        <label>đến{' '}
          <input className="num-input" type="number" aria-label="Stack lớn nhất" min={MIN_BB} max={MAX_BB} step={0.5} value={draft.maxBb} onChange={(e) => set({ maxBb: +e.target.value })} /> bb
        </label>
      </div>
      <div className="row" role="radiogroup" aria-label="Phân bố stack">
        <label><input type="radio" name="dr-stacks" checked={draft.stacks === 'random'} onChange={() => set({ stacks: 'random' })} /> Stack ngẫu nhiên từng ghế</label>
        <label><input type="radio" name="dr-stacks" checked={draft.stacks === 'equal'} onChange={() => set({ stacks: 'equal' })} /> Mọi người cùng stack</label>
      </div>
      <div className="row">
        {(['open', 'call'] as const).map((n) => (
          <label key={n}>
            <input type="checkbox" checked={lockNodes ? n === 'open' : draft.nodes.includes(n)} disabled={lockNodes} onChange={(e) => toggleNode(n, e.target.checked)} /> {NODE_LABELS[n]}
          </label>
        ))}
        <label title={draft.stacks === 'equal' ? 'PKO cần stack từng ghế' : ''}>
          <input type="checkbox" checked={drillPko(draft)} disabled={draft.stacks === 'equal'} onChange={(e) => set({ pko: e.target.checked })} /> PKO (bounty)
        </label>
      </div>
      {seats < draft.tableSize && <p className="muted small">Giai đoạn này chỉ còn {left} người trong giải: drill chơi bàn {seats} người.</p>}
      {draft.nodes.includes('open') && draft.maxBb > OPEN_SHOVE_MAX_BB && (
        <p className="muted small">
          Open shove sâu hơn {OPEN_SHOVE_MAX_BB}bb chỉ được drill ở BTN / SB: ở UTG–CO lối chơi chuẩn là min-raise hoặc fold (rồi reshove), ngoài mô hình push/fold.
        </p>
      )}
      {drillPko(draft) && draft.stage === 'early' && <p className="muted small">{EARLY_PKO_NOTE}</p>}
      {draft.pko && draft.stacks === 'equal' && <p className="muted small">PKO chỉ dùng với stack từng ghế: khi mọi người cùng stack, ai cũng cover nhau nên hiệu ứng bounty bị phóng đại.</p>}
      <div className="row">
        <label htmlFor="dr-hard">Tay khó (sát ngưỡng EV / biên range): <b>{level === null ? `${Math.round(draft.hardShare * 100)}%` : 'theo cấp độ'}</b></label>
        <input id="dr-hard" type="range" min={0} max={1} step={0.1} value={draft.hardShare} disabled={level !== null} onChange={(e) => set({ hardShare: +e.target.value })} />
      </div>
      <LazySlot><ModesRow level={level} /></LazySlot>
      {level !== null && (
        <p className="muted small">
          Do cấp độ quyết định: {levelDesc(level, draft.nodes)}. Giai đoạn, stack, mô hình EV và PKO vẫn theo cấu hình.{' '}
          Muốn tự chỉnh tỉ lệ tay khó và loại tình huống:{' '}
          <button className="link small" onClick={() => setLevelState({ ...levelStore.get().state, level: null, window: [] })}>chuyển Độ khó sang Tự chọn</button>
          {' '}(câu trả lời ở Tự chọn không tính vào lên/xuống cấp).
        </p>
      )}
      <p className="muted small">
        Bậc chấm (EV mất, bb; ICM quy ra bb theo giá trị một chip của chính bạn, nên áp lực bubble đã nằm trong EV): Correct &lt; {GRADE_LIMITS.correct}bb
        hoặc tay hỗn hợp, Inaccuracy &lt; {GRADE_LIMITS.inaccuracy}bb, Mistake &lt; {GRADE_LIMITS.mistake}bb, còn lại Blunder — như nhau ở mọi giai đoạn.
      </p>
    </details>
  );
}

const SpotView = memo(function SpotView({ p, answer, act, uid }: { p: Prepared; answer: Answer | null; act: (a: DrillAction) => void; uid: string | undefined }) {
  const { spot, r, deal } = p;
  const { node, labels, stacks } = r;
  const s = spot.settings;
  const n = stacks.length;
  const bounties = spot.game.bounty?.units ?? null;
  const bb1 = drillBountyBb(spot.game, r);
  const word = playWord(node.action);
  const hero = labels[node.hero];
  const eff = effectiveStack(stacks, node);
  // The clock starts once the hero cards are committed; leaving the view pauses it.
  // Timeout: answered for the user the drill shows (`uid` is stable within a hand: a user change re-renders).
  const uidRef = useRef(uid);
  uidRef.current = uid;
  useEffect(() => {
    M?.clockShow(p, p.modes.timebank, () => store.get().cur === p && !store.get().answer, () => answerSpot('timeout', uidRef.current));
    return () => M?.clockPause('view', true);
  }, [p]);
  const status = (pos: number): string => {
    if (pos === node.hero) return 'bạn';
    if (node.action === 'call' && pos === node.opener) return 'shove';
    return pos < node.hero ? 'fold' : 'chờ';
  };
  return (
    <div className="dr-spot">
      {p.replay && p.pos && <p className="dr-replay-banner small"><b>Drill lại lỗi {p.pos[0]}/{p.pos[1]}</b></p>}
      {p.replay?.changed && <p className="warn small">Thiết lập giải đã đổi kể từ lúc chơi (payout, số giải trả, loại giải hoặc bounty) — kết quả có thể khác.</p>}
      <p className="small muted dr-summary">
        {DRILL_STAGE_LABELS[spot.stage]} · {tableLabel(n)} · {anteLabel(spot.game.ante)} · còn {s.playersLeft.toLocaleString('vi-VN')}/{s.fieldSize.toLocaleString('vi-VN')} người,
        {' '}{paidCount(s).toLocaleString('vi-VN')} giải được trả · {r.mode === 'icm' ? 'ICM' : 'chipEV'}
        {bounties && bb1 !== null && <> · PKO: 1× bounty ≈ {fmtBb(bb1)}bb</>}
      </p>
      <div className="dr-table" aria-label="Bàn">
        {labels.map((l, pos) => (
          <div key={l} className={`dr-seat dr-${status(pos) === 'bạn' ? 'hero' : status(pos)}`}>
            <b>{l}</b>
            <span>{fmtBb(stacks[pos])}bb</span>
            {bounties && <span className="dr-bounty">bounty {bounties[pos]}×</span>}
            <span className="dr-act">{status(pos)}</span>
          </div>
        ))}
      </div>
      <p className="dr-prompt">
        {node.action === 'open'
          ? <>{node.hero === 0 ? 'Bạn hành động đầu tiên' : 'Mọi người fold tới bạn'} ở <b>{hero}</b> ({fmtBb(stacks[node.hero])}bb, hiệu dụng {fmtBb(eff)}bb). Shove hay fold?</>
          : <><b>{labels[node.opener]}</b> shove {fmtBb(stacks[node.opener])}bb{node.hero > node.opener + 1 ? ', những người giữa fold' : ''}. Bạn ở <b>{hero}</b> với {fmtBb(stacks[node.hero])}bb (hiệu dụng {fmtBb(eff)}bb): call hay fold?</>}
      </p>
      <div className="hand"><Card c={deal.cards[0]} /><Card c={deal.cards[1]} /></div>
      {p.roll !== undefined && <p className="dr-rng">RNG: <b>{p.roll}</b></p>}
      {p.modes.timebank && !answer && M && <M.TimerBar />}
      <div className="row">
        <button className="primary" disabled={!!answer} onClick={() => act('play')}>{word === 'shove' ? 'Shove (S)' : 'Call (C)'}</button>
        <button disabled={!!answer} onClick={() => act('fold')}>Fold (F)</button>
        {answer && <button onClick={next}>Tiếp (Space)</button>}
      </div>
      {answer && <LazySlot fallback={<p className="muted small">Đang tải phần giải thích…</p>}><Feedback p={p} a={answer} /></LazySlot>}
    </div>
  );
});

function SessionPanel({ session, buyIns, level, replayDone, uid }: {
  session: DrillRecord[]; buyIns: number; level: LevelState; replayDone: State['replayDone']; uid: string | undefined;
}) {
  const s = useMemo(() => drillStats(session), [session]);
  return (
    <div className="panel dr-session">
      <h3>Phiên luyện tập</h3>
      {level.level !== null && <LevelProgress state={level} />}
      {replayDone && (
        <p className="small">
          {replayDone.left ? 'Drill lại dừng' : 'Drill lại xong'}: {replayDone.good}/{replayDone.n} Best/Correct.
          {replayDone.left > 0 && <> Còn {replayDone.left} lỗi chưa drill lại.</>}
          {replayDone.skipped > 0 && <> {SKIPPED_NOTE(replayDone.skipped)}</>}
        </p>
      )}
      <StatsLine s={s} buyIns={buyIns} />
      <p className="muted small">
        Accuracy tính theo EV: 100 × (1 − EV mất / EV đặt cược) — tay sát ngưỡng ít ảnh hưởng, tay rõ ràng ảnh hưởng nhiều; nên xem thêm % Best/Correct
        trên tay khó. ICM: % pool là phần quỹ thưởng (PKO: không tính bounty).
      </p>
      <div className="row">
        <button onClick={() => openReport(store.get().sessionId, uid)} {...reportPrefetch} disabled={!session.length}>Báo cáo phiên</button>
        <button onClick={newSession} disabled={!session.length}>Phiên mới</button>
      </div>
    </div>
  );
}

/**
 * Adaptive level progress (session panel): window size and stats, and the promotion / demotion rule (Cấp 1: every
 * decision; Cấp 2+: Best/Correct on the hard-dealt decisions, QA T-A P-1, and timeouts). The thresholds are heuristics.
 */
function LevelProgress({ state }: { state: LevelState }) {
  const l = state.level!;
  const w = useMemo(() => windowStats(state.window), [state.window]);
  const base = `Cấp ${l} · ${w.n}/${LEVEL_WINDOW} quyết định`;
  const hardGood = w.hardN ? `${w.hardGoodPct.toFixed(0)}%` : '—';
  const text = l === 1
    ? `${base} · Best/Correct ${w.n ? `${w.goodPct.toFixed(0)}%` : '—'} · Accuracy ${w.n ? w.accuracy.toFixed(0) : '—'}. Lên cấp khi ≥ ${PROMOTE_GOOD}% và Accuracy ≥ ${PROMOTE_ACC} sau ${PROMOTE_MIN_N} quyết định.`
    : `${base} · tay khó${l === 4 ? ' / hết giờ' : ''} ${w.hardN}: Best/Correct ${hardGood}.${l < MAX_LEVEL ? ` Lên cấp nếu ≥ ${PROMOTE_HARD_GOOD}% sau ${PROMOTE_HARD_MIN_N} tay khó.` : ''} Xuống cấp nếu Best/Correct trên tay khó < ${DEMOTE_GOOD}% sau ${DEMOTE_MIN_N} tay khó.`;
  return (
    <>
      <p className="small dr-level">
        {text} (Ngưỡng tạm tính, sẽ chỉnh theo dữ liệu.)
        {!state.auto && ' (Tự động đang tắt: cấp không đổi.)'}
      </p>
      {l === MAX_LEVEL && <p className="muted small">Cấp {l} là cấp cao nhất.</p>}
    </>
  );
}

/**
 * The open report (lazy SessionReport chunk). The error boundary is keyed per report (QA T-A R-3: an error of one report
 * does not stay on the next) and can close the report. `blocked`: no drill running and the draft config is invalid, so
 * "Drill lại" is disabled with this reason (QA T-A R-6).
 */
function ReportPanel({ view, session, buyIns, settings, fallback, blocked }: {
  view: ReportView; session: DrillRecord[]; buyIns: number; settings: TournamentSettings; fallback: Active; blocked: string;
}) {
  const close = () => store.set({ report: null });
  return (
    <LazySlot key={view.current ? '' : view.id} close={{ label: 'Đóng báo cáo', onClick: close }}>
      <SessionReport
        records={view.current ? session : view.records} id={view.id} owner={view.owner} partial={view.partial}
        buyIns={view.current ? buyIns : undefined} settings={settings} blocked={blocked}
        onReplay={(groups, skipped) => startReplay(groups, skipped, fallback)} onClose={close}
      />
    </LazySlot>
  );
}

/** Drill history panel (B-6; T-4: "Báo cáo" per recent session). */
function HistoryPanel({ rows, signedIn, err, uid }: { rows: DrillHistoryRow[]; signedIn: boolean; err: string; uid: string | undefined }) {
  const h = useMemo(() => historySummary(rows), [rows]);
  return (
    <div className="panel dr-history">
      <h3>Lịch sử {signedIn ? '(tài khoản)' : '(trên máy này)'}</h3>
      {!signedIn && <p className="muted small">Chưa đăng nhập: lịch sử lưu trong trình duyệt này (tối đa 500 quyết định). Đăng nhập để lưu vào tài khoản.</p>}
      {err && <p className="error small">{err}</p>}
      {rows.length === 0 ? <p className="muted small">Chưa có quyết định nào.</p> : (
        <div className="scroll-x">
          <table className="icm-table small">
            <thead><tr><th>Phiên / nhóm</th><th className="numc">Số tay</th><th className="numc">Accuracy</th><th className="numc">EV mất (bb)</th><th /></tr></thead>
            <tbody>
              <tr><th colSpan={5}>Phiên gần đây</th></tr>
              {h.sessions.map((x) => (
                <StatsRow key={x.id} label={dateText(x.start)} s={x.stats}>
                  <td><button className="small" onClick={() => openReport(x.id, uid)} {...reportPrefetch}>Báo cáo</button></td>
                </StatsRow>
              ))}
              <tr><th colSpan={5}>Theo giai đoạn</th></tr>
              {h.byStage.map((x) => <StatsRow key={x.key} label={DRILL_STAGE_LABELS[x.key]} s={x.stats}><td /></StatsRow>)}
              <tr><th colSpan={5}>Theo loại tình huống</th></tr>
              {h.byNode.map((x) => <StatsRow key={x.key} label={NODE_LABELS[x.key]} s={x.stats}><td /></StatsRow>)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
