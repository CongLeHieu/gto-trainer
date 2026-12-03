// Tournament drill (B-6 / T-1): short-stack shove/fold and call/fold spots generated from the tournament settings,
// solved in the worker on the Study path, scored by EV loss. ICM spots deal several hands (different nodes) from one
// solve; the next spot is solved while the user answers. Every request of a run shares one AbortController, so Huỷ and
// Chia lại / Áp dụng stop the solve and the pre-solve in the worker (QA B-6 R-2 / F-2). Leaving the view aborts
// nothing: an abort restarts the shared worker and loses the Study caches, so the running requests finish and their
// result is in the module store on return.
// Difficulty levels (T-2, lib/drillLevel.ts): the level picks the node types of the next spot generated and the hand of
// the next hand shown (dealing happens when a hand is shown, not when its spot is solved). Session report and
// "Drill lại" (T-4): the report is a lazy chunk (SessionReport.tsx); a replay run solves the rebuilt spots one at a time
// (one ahead while answering), then the normal drill continues.
// Maths in lib/drill.ts; persistence in lib/db.ts (signed in) or localStorage (signed out).
import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { User } from '@supabase/supabase-js';
import { Card } from './Card';
import { RangeGrid } from './RangeGrid';
import { useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { CONTROL, TEXT_ENTRY } from './keys';
import { fmtBb, pct } from './display';
import { SKIPPED_NOTE, StatsLine } from './DrillStatsLine';
import { ErrorBoundary } from './ErrorBoundary';
import { lazyRetry } from './lazyRetry';
import { moduleStore } from './moduleStore';
import { compute } from '../lib/compute';
import { DrillHistoryRow, loadDrillDecisions, saveDrillDecision, SessionExpiredError } from '../lib/db';
import {
  appendLocalHistory, DealtHand, defaultDrillConfig, DrillAction, drillBountyBb, DrillConfig, drillConfigErrors, drillMode, drillPko, drillRecord,
  DrillRecord, DrillScore, drillSeats, DrillSetupError, DrillSpot, drillStageSettings, DRILL_STAGES, DRILL_STAGE_LABELS, drillStats, EARLY_PKO_NOTE,
  explainDecision, generateSpot, GRADE_LABELS, GRADE_LIMITS, handsPerSolve, heroDiffBb, ICM_STATIC_NOTE,
  MAX_BB, mergeHistoryRows, MIN_BB, NODE_LABELS, OPEN_SHOVE_MAX_BB, parseLocalHistory, playWord, scoreDecision,
} from '../lib/drill';
import {
  adaptStep, dealForLevel, defaultLevelState, DEMOTE_ACC, DEMOTE_GOOD, DEMOTE_MIN_N, DrillLevel, LEVEL_LABELS, LEVELS, LEVEL_WINDOW, LevelChange,
  levelConfig, levelKey, LevelState, MAX_LEVEL, parseLevelState, PROMOTE_ACC, PROMOTE_GOOD, PROMOTE_MIN_N, windowStats,
} from '../lib/drillLevel';
import type { ReplayItem } from '../lib/drillReport';
import { dealWeighted } from '../lib/trainer';
import { HAND_CLASSES } from '../lib/hands';
import { effectiveStack, formatEv, signed } from '../lib/study';
import { browserStore } from '../lib/settingsStorage';
import { anteLabel, paidCount, TABLE_SIZES, tableLabel, TableSize, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { DrillSolution } from '../lib/worker';

type Report = DrillSolution[number];
/** A replayed mistake: its position in the replay run, the recorded class and hard flag. */
interface ReplayTag { i: number; k: number; cls: number; hard?: boolean }
/** A solved spot at one node, before its hand is dealt. */
interface Solved { spot: DrillSpot; r: Report; replay?: ReplayTag }
/** A spot shown with its hand, dealt at `level` (null: Tự chọn or a replay). */
interface Prepared extends Solved { deal: DealtHand; level: DrillLevel | null }
interface Answer { score: DrillScore; why: string[]; record: DrillRecord }
type Active = { config: DrillConfig; settings: TournamentSettings };
/** Open session report: the current session (in-memory records) or a past one (local records, or `id` loaded from the DB). */
type ReportView = { records?: DrillRecord[]; id?: string; current?: boolean };

// Session report (T-4): own chunk with lib/drillReport.ts. History panel: own chunk (DrillHistory.tsx).
const SessionReport = lazyRetry(() => import('./SessionReport'));
const DrillHistory = lazyRetry(() => import('./DrillHistory'));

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
  /** Result of the last finished replay run (session panel). */
  replayDone: null as { good: number; n: number; skipped: number } | null,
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
 * "Drill lại" run (T-4): rebuilt spots left to solve, the run size, items taken so far, answers and Best / Correct ones,
 * items skipped (no real decision under the current settings). Its spots come first from produce (one ahead, like the
 * normal pre-solve); the first normal spot shown ends it.
 */
let rp: { items: ReplayItem[]; k: number; pos: number; good: number; n: number; skipped: number } | null = null;

const abortError = () => new DOMException(CANCELLED, 'AbortError');
const progressOf = (g: number) => (d: number, t: number) => { if (g === gen && store.get().loading) progressStore.set({ progress: [d, t] }); };

/**
 * Generates spots until one has a real decision, solved in the worker. The node types come from the level when the
 * spot is generated; the hands are dealt when shown (show), so a level change applies to the next hand shown, but spots
 * already solved keep their node type: after a demotion to Cấp 1, up to 3 queued / pre-solved call spots can still
 * appear (accepted: re-solving would cost seconds per ICM spot).
 */
async function prepare(a: Active, g: number, signal: AbortSignal): Promise<Solved[]> {
  for (let i = 0; i < ATTEMPTS; i++) {
    if (g !== gen || signal.aborted) throw abortError();
    const spot = generateSpot(a.settings, levelConfig(a.config, levelStore.get().state.level));
    const rs = await compute<DrillSolution>({
      kind: 'drill', game: spot.game, nodes: spot.candidates, count: handsPerSolve(spot.game.mode), cache: a.config.stacks === 'equal',
    }, { signal, onProgress: progressOf(g) });
    if (rs.length) return rs.map((r) => ({ spot, r }));
  }
  throw new DrillSetupError(NO_SPOT, true);
}

/** Deals the hand of a solved spot as it is shown: at the current level, or the replayed class (a new random combo). */
function show(s: Solved): Prepared {
  if (s.replay) return { ...s, deal: { ...dealWeighted([s.replay.cls], 1), hard: s.replay.hard ?? false }, level: null };
  if (rp) {
    store.set({ replayDone: { good: rp.good, n: rp.n, skipped: rp.skipped } });
    rp = null;
  }
  const level = levelStore.get().state.level;
  return { ...s, deal: dealForLevel(s.r, level, store.get().active?.config.hardShare ?? 0), level };
}

/**
 * The next solved spot(s): the next replay item while a replay run has items (one `drill` request each, uncached; items
 * without a real decision are skipped), else a new spot (prepare).
 */
async function produce(a: Active, g: number, signal: AbortSignal): Promise<Solved[]> {
  const run = rp;
  while (run?.items.length) {
    if (g !== gen || signal.aborted) throw abortError();
    const item = run.items.shift()!;
    const i = ++run.pos;
    const rs = await compute<DrillSolution>({ kind: 'drill', game: item.spot.game, nodes: item.spot.candidates, count: 1, cache: false }, { signal, onProgress: progressOf(g) });
    if (rs.length) return [{ spot: item.spot, r: rs[0], replay: { i, k: run.k, cls: item.cls, hard: item.hard } }];
    run.skipped++;
  }
  return prepare(a, g, signal);
}

/** Stops the run's requests in the worker (the spot being solved and the pre-solve) and drops its queued hands / replay. */
function stopRun() {
  ctl?.abort();
  ctl = null;
  nextJob = null;
  queue = [];
  rp = null;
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

const errorOf = (e: Error): State['err'] => {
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
      prefetch();
    },
    (e: Error) => {
      if (g !== gen) return;
      progressStore.set({ progress: null });
      store.set({ loading: false, err: errorOf(e) });
    },
  );
}

/**
 * (Re)starts the drill with this config and settings (stops the previous run's requests); with `replay`, a "Drill lại"
 * run of these rebuilt spots first.
 */
function start(config: DrillConfig, settings: TournamentSettings, replay?: ReplayItem[]) {
  const g = newGen();
  const active = { config, settings };
  if (replay) rp = { items: replay.slice(), k: replay.length, pos: 0, good: 0, n: 0, skipped: 0 };
  progressStore.set({ progress: null });
  store.set({ active, cur: null, answer: null, loading: true, err: null, ...(replay ? { report: null, replayDone: null } : {}) });
  land(g, produce(active, g, ctl!.signal));
}

/**
 * "Drill lại" (aborts the current run's requests like Chia lại), then the running drill continues; without one, the
 * draft config and the settings (`fallback`).
 */
function startReplay(items: ReplayItem[], fallback: Active) {
  const st = store.get();
  const a = st.active ?? fallback;
  if (!st.draft) store.set({ draft: a.config });
  start(a.config, a.settings, items);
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
  if (!job) { start(st.active.config, st.active.settings); return; }
  progressStore.set({ progress: null });
  store.set({ loading: true, err: null });
  land(gen, job.promise);
}

/** Stops every request of the run (Huỷ). */
function cancel() {
  gen++;
  stopRun();
  progressStore.set({ progress: null });
  store.set({ loading: false, err: { msg: CANCELLED, retry: true } });
}

/** Records an answer: session, then the history (Supabase when signed in, else localStorage). */
function answerSpot(action: DrillAction, uid: string | undefined) {
  const s = store.get();
  if (!s.cur || s.answer || s.loading) return;
  const { spot, r, deal, replay, level } = s.cur;
  const score = scoreDecision(r, deal.cls, action);
  const why = explainDecision(r, deal.cls, spot.game.bounty?.units ?? null, drillBountyBb(spot.game, r));
  const record = drillRecord(spot, r.node, deal.cls, score, s.sessionId, new Date(), replay ? { hard: deal.hard, replay: true } : { hard: deal.hard, level });
  store.set({ answer: { score, why, record }, session: [...s.session, record], sessionBuyIns: s.sessionBuyIns + (score.lossShare ?? 0) * spot.pool });
  if (replay && rp) {
    rp.n++;
    if (score.grade === 'best' || score.grade === 'correct') rp.good++;
  }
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

/** Opens the report of a past session: local records signed out; signed in, SessionReport loads the DB rows. */
const openReport = (id: string, uid: string | undefined) =>
  store.set({ report: uid ? { id } : { records: local.filter((r) => r.session_id === id) } });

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
  const errors = useMemo(() => drillConfigErrors(levelConfig(draft, level), settings), [draft, settings, level]);
  const { cur, answer } = st;
  // The drill no longer matches what the user set up: offer to apply.
  const changed = !!st.active && (st.active.settings !== settings || st.active.config !== st.draft);
  const act = useCallback((action: DrillAction) => answerSpot(action, uid), [uid]);

  // Keyboard: S = shove (open), C = call (facing a shove), F = fold, Space / Enter = next. One listener.
  const blocked = useSettingsDialogOpen();
  const keys = useRef({ act, blocked });
  keys.current = { act, blocked };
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
          <LevelPicker state={lv} />
          {changed && <span className="warn small">Cấu hình hoặc thiết lập giải đã đổi — bấm Áp dụng để dùng.</span>}
        </div>
        {banner && (
          <p role="status" className="dr-level-banner small">
            {banner === 'up'
              ? 'Lên Cấp 2 — Trung bình: tay sát ngưỡng hơn và có cả call vs shove.'
              : 'Xuống Cấp 1 — Cơ bản: luyện lại các tay rõ ràng trước đã.'}
          </p>
        )}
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
            {st.active && st.err.retry && <button onClick={() => start(st.active!.config, st.active!.settings)}>Thử lại</button>}
          </div>
        )}
        {cur && <SpotView p={cur} answer={answer} act={act} />}
        {st.saveErr && <p className="error small">{st.saveErr}</p>}
      </div>
      <div>
        {cur && answer && <MiniGrid p={cur} />}
        {st.report && <ReportPanel view={st.report} session={st.session} buyIns={st.sessionBuyIns} settings={settings} fallback={{ config: draft, settings }} />}
        <SessionPanel session={st.session} buyIns={st.sessionBuyIns} level={lv} replayDone={st.replayDone} />
        <ErrorBoundary>
          <Suspense fallback={null}>
            <DrillHistory rows={history.rows} signedIn={!!uid} err={history.err} onReport={(id) => openReport(id, uid)} />
          </Suspense>
        </ErrorBoundary>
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
function LevelPicker({ state }: { state: LevelState }) {
  const { level, auto } = state;
  return (
    <>
      <label className="dr-level-pick">Độ khó{' '}
        <select
          aria-label="Độ khó" value={level ?? 'custom'}
          // A manual change clears the window (the progress counts answers at the new level).
          onChange={(e) => setLevelState({ ...state, level: e.target.value === 'custom' ? null : (+e.target.value as DrillLevel), window: [] })}
        >
          {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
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
            <input type="checkbox" checked={levelConfig(draft, level).nodes.includes(n)} disabled={level === 1} onChange={(e) => toggleNode(n, e.target.checked)} /> {NODE_LABELS[n]}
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
      {level !== null && (
        <p className="muted small">
          Do cấp độ quyết định: {LEVEL_LABELS[level].slice(LEVEL_LABELS[level].indexOf('(') + 1, -1)}. Giai đoạn, stack, mô hình EV và PKO vẫn theo cấu hình.
        </p>
      )}
      <p className="muted small">
        Bậc chấm (EV mất, bb; ICM quy ra bb theo giá trị một chip của chính bạn, nên áp lực bubble đã nằm trong EV): Correct &lt; {GRADE_LIMITS.correct}bb
        hoặc tay hỗn hợp, Inaccuracy &lt; {GRADE_LIMITS.inaccuracy}bb, Mistake &lt; {GRADE_LIMITS.mistake}bb, còn lại Blunder — như nhau ở mọi giai đoạn.
      </p>
    </details>
  );
}

const SpotView = memo(function SpotView({ p, answer, act }: { p: Prepared; answer: Answer | null; act: (a: DrillAction) => void }) {
  const { spot, r, deal } = p;
  const { node, labels, stacks } = r;
  const s = spot.settings;
  const n = stacks.length;
  const bounties = spot.game.bounty?.units ?? null;
  const bb1 = drillBountyBb(spot.game, r);
  const word = playWord(node.action);
  const hero = labels[node.hero];
  const eff = effectiveStack(stacks, node);
  const status = (pos: number): string => {
    if (pos === node.hero) return 'bạn';
    if (node.action === 'call' && pos === node.opener) return 'shove';
    return pos < node.hero ? 'fold' : 'chờ';
  };
  return (
    <div className="dr-spot">
      {p.replay && <p className="dr-replay-banner small"><b>Drill lại lỗi {p.replay.i}/{p.replay.k}</b></p>}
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
      <div className="row">
        <button className="primary" disabled={!!answer} onClick={() => act('play')}>{word === 'shove' ? 'Shove (S)' : 'Call (C)'}</button>
        <button disabled={!!answer} onClick={() => act('fold')}>Fold (F)</button>
        {answer && <button onClick={next}>Tiếp (Space)</button>}
      </div>
      {answer && <Feedback p={p} a={answer} />}
    </div>
  );
});

/** PKO / KO: the ICM pool excludes the bounties (QA B-6 P-10). */
const POOL_NOTE = '(quỹ thưởng, không tính bounty)';

function lossText(s: DrillScore, pool: number, bounty: boolean): string {
  if (s.lossShare === null) return `${s.lossBb.toFixed(2)}bb`;
  return `${(s.lossShare * 100).toFixed(4)}% pool${bounty ? ` ${POOL_NOTE}` : ''} = ${(s.lossShare * pool).toFixed(4)} buy-in (≈ ${s.lossBb.toFixed(2)}bb chip của bạn)`;
}

function Feedback({ p, a }: { p: Prepared; a: Answer }) {
  const { r, deal, spot } = p;
  const { score } = a;
  const word = playWord(r.node.action);
  const hand = HAND_CLASSES[deal.cls].label;
  const freq = r.freq[deal.cls];
  const diff = heroDiffBb(r, deal.cls);
  return (
    <div className={`dr-feedback dr-g-${score.grade}`} aria-live="polite">
      <p className="dr-grade-line">
        <span className={`dr-grade dr-g-${score.grade}`}>{GRADE_LABELS[score.grade]}</span>{' '}
        {hand}: bạn chọn <b>{score.action === 'play' ? word : 'fold'}</b>; tốt nhất là <b>{score.best === 'play' ? word : 'fold'}</b>
        {score.lossBb > 0 && <> — mất <b>{lossText(score, spot.pool, !!spot.game.bounty)}</b></>}
      </p>
      <table className="icm-table small">
        <tbody>
          <tr><td>EV {word}</td><td className="numc">{formatEv(r, score.evPlay, spot.pool)}</td></tr>
          <tr><td>EV fold</td><td className="numc">{formatEv(r, score.evFold, spot.pool)}</td></tr>
          <tr><td>EV {word} − fold</td><td className={'numc' + (diff > 0 ? ' ok' : diff < 0 ? ' error' : '')}>{signed(diff, 2)}bb{r.mode === 'icm' ? ' (bb tương đương, chip của bạn)' : ''}</td></tr>
          <tr><td>Solver</td><td className="numc">{word} {pct(freq, 0)} / fold {pct(1 - freq, 0)}</td></tr>
        </tbody>
      </table>
      {a.why.length > 0 && <ul className="small dr-why">{a.why.map((t) => <li key={t}>{t}</li>)}</ul>}
      {r.mode === 'icm' && <p className="muted small">{ICM_STATIC_NOTE}</p>}
    </div>
  );
}

const MiniGrid = memo(function MiniGrid({ p }: { p: Prepared }) {
  const { r, deal } = p;
  const word = playWord(r.node.action);
  return (
    <div className="panel dr-grid">
      <h3>Range {word} của {r.labels[r.node.hero]} — {HAND_CLASSES[deal.cls].label} được tô viền</h3>
      <RangeGrid range={r.shown} highlight={deal.cls} color={r.node.action === 'open' ? 'var(--raise)' : 'var(--call)'} />
      <p className="muted small">Lời giải Nash push/fold (một người call tối đa), xấp xỉ — không phải solver đầy đủ. Ô ≈ hoà EV hiển thị tần suất của solver.</p>
    </div>
  );
});

function SessionPanel({ session, buyIns, level, replayDone }: {
  session: DrillRecord[]; buyIns: number; level: LevelState; replayDone: State['replayDone'];
}) {
  const s = useMemo(() => drillStats(session), [session]);
  return (
    <div className="panel dr-session">
      <h3>Phiên luyện tập</h3>
      {level.level !== null && <LevelProgress state={level} />}
      {replayDone && (
        <p className="small">
          Drill lại xong: {replayDone.good}/{replayDone.n} Best/Correct.{replayDone.skipped > 0 && <> {SKIPPED_NOTE(replayDone.skipped)}</>}
        </p>
      )}
      <StatsLine s={s} buyIns={buyIns} />
      <p className="muted small">
        Accuracy tính theo EV: 100 × (1 − EV mất / EV đặt cược) — tay sát ngưỡng ít ảnh hưởng, tay rõ ràng ảnh hưởng nhiều; nên xem thêm % Best/Correct
        trên tay khó. ICM: % pool là phần quỹ thưởng (PKO: không tính bounty).
      </p>
      <div className="row">
        <button onClick={() => store.set({ report: { current: true } })} disabled={!session.length}>Báo cáo phiên</button>
        <button
          onClick={() => store.set({ session: [], sessionBuyIns: 0, sessionId: newSessionId(), report: store.get().report?.current ? null : store.get().report })}
          disabled={!session.length}
        >Phiên mới</button>
      </div>
    </div>
  );
}

/** Adaptive level progress (session panel): window size and stats, and the promotion / demotion rule. */
function LevelProgress({ state }: { state: LevelState }) {
  const l = state.level!;
  const w = useMemo(() => windowStats(state.window), [state.window]);
  const head = `Cấp ${l} · ${w.n}/${LEVEL_WINDOW} quyết định · Best/Correct ${w.n ? `${w.goodPct.toFixed(0)}%` : '—'} · Accuracy ${w.n ? w.accuracy.toFixed(0) : '—'}`;
  const demote = `xuống cấp nếu < ${DEMOTE_GOOD}% hoặc Accuracy < ${DEMOTE_ACC} sau ${DEMOTE_MIN_N}.`;
  return (
    <>
      <p className="small dr-level">
        {l < MAX_LEVEL
          ? `${head} — lên cấp khi ≥ ${PROMOTE_GOOD}% và Accuracy ≥ ${PROMOTE_ACC} sau ${PROMOTE_MIN_N} quyết định; ${demote}`
          : `${head} — ${demote}`}
        {!state.auto && ' (Tự động đang tắt: cấp không đổi.)'}
      </p>
      {l === MAX_LEVEL && <p className="muted small">Cấp {l} là cấp cao nhất hiện có (cấp 3–4 với RNG và timebank sẽ có sau).</p>}
    </>
  );
}

/** The open report (lazy SessionReport chunk). */
function ReportPanel({ view, session, buyIns, settings, fallback }: {
  view: ReportView; session: DrillRecord[]; buyIns: number; settings: TournamentSettings; fallback: Active;
}) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<p className="panel muted small">Đang tải phiên…</p>}>
        <SessionReport
          records={view.current ? session : view.records} id={view.id} buyIns={view.current ? buyIns : undefined} settings={settings}
          onReplay={(items) => startReplay(items, fallback)} onClose={() => store.set({ report: null })}
        />
      </Suspense>
    </ErrorBoundary>
  );
}
