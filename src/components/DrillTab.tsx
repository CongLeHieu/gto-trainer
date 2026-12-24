// Tournament drill (B-6 / T-1): short-stack shove/fold and call/fold spots generated from the tournament settings,
// solved in the worker on the Study path, scored by EV loss. This chunk is the page shell: config, difficulty level
// (T-2, lib/drillLevel.ts), session and history panels, and the module stores a running drill lives in (it survives tab
// switches). The run engine (spot generation / solve / dealing / answers, the shown spot, the RNG and speed modes of
// T-B) is the lazy DrillRun chunk (perf T-B F-3): prefetched when the Drill view mounts (ModesRow and the clock's pause
// effects need it too) and awaited by every start, so it is there before any hand is shown (`R`).
// Session report and "Drill lại" (T-4): the report is a lazy chunk (SessionReport.tsx), prefetched when a "Báo cáo"
// button is hovered or focused; the report of a session of this page load (current or ended with "Phiên mới") is read
// from memory. The range grid next to the feedback is the lazy DrillFeedback chunk (perf T-A F-2).
// Maths in lib/drill.ts; persistence in lib/db.ts (signed in) or localStorage (signed out).
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import type { User } from '@supabase/supabase-js';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { useGlossaryOpen } from './beginner';
import { isNative, TEXT_ENTRY } from './keys';
import { dateText, fmtSecs } from './display';
import { SKIPPED_NOTE, StatsLine, StatsRow } from './DrillStatsLine';
import { LazySlot } from './ErrorBoundary';
import { lazyRetry, memoImport } from './lazyRetry';
import { moduleStore } from './moduleStore';
import { sharedDrill } from './sharedDrill';
import { DrillHistoryRow, loadDrillDecisions } from '../lib/db';
import {
  appendLocalHistory, DealtHand, defaultDrillConfig, defaultPko, DrillAction, DrillConfig, drillMode, drillPko, DrillRecord, DrillScore, drillSeatRange, drillSeats, satSeats, DrillSpot,
  drillStageNote, drillStageOf, drillStageSettings, DRILL_STAGES, DRILL_STAGE_LABELS, drillStats, EARLY_PKO_NOTE, GRADE_LIMITS, historySummary, LOCAL_HISTORY_MAX,
  MAX_BB, mergeHistoryRows, MIN_BB, modeLabel, NODE_LABELS, OPEN_SHOVE_MAX_BB, parseLocalHistory, satelliteScenario, seatedStages, tableConfigErrors,
} from '../lib/drill';
import { hasSeatStacks } from '../lib/pushfoldMulti';
import {
  defaultLevelState, DEMOTE_GOOD, DEMOTE_MIN_N, DEMOTE_TIMEOUT_MIN_N, DEMOTE_TIMEOUT_PCT, DrillLevel, DrillModes, levelBanner, LEVELS, LEVEL_WINDOW,
  LevelChange, levelConfigErrors, levelDesc, levelEvent, levelKey, levelLabel, LEVEL_POLICY, LevelState, MAX_LEVEL, parseLevelState, PROMOTE_ACC, PROMOTE_FOLLOW, PROMOTE_GOOD,
  PROMOTE_HARD_GOOD, PROMOTE_HARD_MIN_N, PROMOTE_MEDIAN_MS, PROMOTE_MIN_N, PROMOTE_MIXED_MIN_N, windowStats,
} from '../lib/drillLevel';
import type { ReplayItem } from '../lib/drillReport';
import type { WithUnits } from '../lib/drillUnits';
import { debouncedStore } from '../lib/debouncedStore';
import { browserStore } from '../lib/settingsStorage';
import { hasBounty, STAGE_LABELS, TABLE_SIZES, tableLabel, TableSize, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { DrillSolution } from '../lib/worker';

/** A solved spot at one node, before its hand is dealt; `replay`: the replayed mistake it rebuilds. */
export interface Solved { spot: DrillSpot; r: WithUnits<DrillSolution[number]>; replay?: ReplayItem }
/**
 * A spot shown with its hand, dealt at `level` (null: Tự chọn or a replay); `pos`: a replay's number in its run and the
 * run size without the skipped items; `modes`: RNG / timebank of the hand; `roll`: the RNG roll (RNG mode only).
 */
export interface Prepared extends Solved { deal: DealtHand; level: DrillLevel | null; pos?: [number, number]; modes: DrillModes; roll?: number }
export interface Answer { score: DrillScore; record: DrillRecord }
/**
 * `turn`: "Bàn của tôi" with rotation, the turn of the next spot (DrillRun; kept by a 'resume' start, QA B-58 R-1). `drill`:
 * a custom drill (T-9), run on its own config and settings as Tự chọn whatever the level.
 */
export type Active = { config: DrillConfig; settings: TournamentSettings; turn?: number; drill?: { id: string; name: string } };
/**
 * Open session report: the current session (in-memory records), an ended one of this page load (in-memory `records`),
 * or a past one (local records signed out, or `id` loaded from the DB signed in). `owner`: the user it was opened for
 * ('' signed out; QA T-A R-4: closed when the user changes). `partial`: the local history no longer holds the session's
 * oldest decisions (QA T-A R-5).
 */
type ReportView = { records?: DrillRecord[]; id?: string; current?: boolean; owner: string; partial?: boolean };

// Session report (T-4): own chunk with lib/drillReport.ts. Range grid: the DrillFeedback chunk (with the answer
// feedback), prefetched when the first spot is shown.
const SessionReport = lazyRetry(() => import('./SessionReport'));
const MiniGrid = lazyRetry(() => import('./DrillFeedback').then((m) => ({ default: m.MiniGrid })));
type Run = typeof import('./DrillRun');
/** The run engine chunk (DrillRun, perf T-B F-3): `R` once loaded; prefetched on mount, awaited by every start. */
let R: Run | null = null;
const runReady = memoImport(() => import('./DrillRun').then((m) => (R = m)));
const ModesRow = lazyRetry(() => runReady().then((m) => ({ default: m.ModesRow })));
/**
 * "Bàn của tôi" panel chunk (B-58, with lib/drillTable.ts): loaded when the "Bàn" select is on it (the panel renders);
 * once loaded, `planInfo` gives the summary and the table errors. A failed load shows in the panel's LazySlot, whose
 * "Thử lại" loads it again (QA B-58 R-4).
 */
const tableChunk = moduleStore({ planInfo: null as typeof import('./DrillTable').planInfo | null });
const TablePanel = lazyRetry(() => import('./DrillTable').then((m) => { tableChunk.set({ planInfo: m.planInfo }); return { default: m.TablePanel }; }));
/** "Bài drill của tôi" (T-9): list, builder and opened links, loaded when the panel opens. */
const CustomDrills = lazyRetry(() => import('./CustomDrills').then((m) => ({ default: m.CustomDrills })));
const customPanel = moduleStore({ open: false });
/** An opened drill link shows in the panel; the link stays there (a hand on screen closes the panel) until it is dismissed. */
const onShared = () => { if (sharedDrill.get().hash) customPanel.set({ open: true }); };
onShared();
sharedDrill.subscribe(onShared);
const LEVEL_LOCK = 'Bàn của tôi luôn chạy như Tự chọn (không tính lên/xuống cấp)';

/**
 * Runs `f` with the engine: now when it is loaded, else once it is (calls queued in order). A failed chunk load shows the
 * error of `a` (the config the user started), with "Thử lại", which loads the chunk again.
 */
function withRun(f: (m: Run) => void, a?: Active) {
  if (R) return f(R);
  if (a) store.set({ active: a, cur: null, answer: null, loading: true, err: null });
  runReady().then(f, (e: Error) => {
    if (a) store.set({ loading: false, err: { msg: workerErrorMessage(e.message, 'Thử lại'), retry: true } });
  });
}
/** Starts / restarts a run (Bắt đầu, Chia lại, Áp dụng, Thử lại) once the engine is there. */
const startRun = (config: DrillConfig, settings: TournamentSettings, mode?: Parameters<Run['start']>[2], drill?: Active['drill']) =>
  withRun((m) => m.start(config, settings, mode, drill), { config, settings, drill });
/**
 * The custom drill the current session belongs to: starting another drill opens a new session, so a report is about one.
 * Kept after "Thoát bài": the session's mistakes are rebuilt and replayed on the drill's own settings.
 */
let sessionDrill: Active | undefined;
function claimSession(of?: Active) {
  if (of?.drill?.id !== sessionDrill?.drill?.id && store.get().session.length) newSession();
  sessionDrill = of;
}
/** Starts a custom drill (T-9) on its own config and settings; the drill config and level of the tab are untouched. */
export function startCustom(d: { id: string; name: string; config: DrillConfig; settings: TournamentSettings }) {
  const drill = { id: d.id, name: d.name };
  claimSession({ config: d.config, settings: d.settings, drill });
  customPanel.set({ open: false }); // the hand is below the panel
  startRun(d.config, d.settings, 'new', drill);
}
/** Hover / focus of a "Báo cáo" button: the report chunk starts loading before the click. */
const reportPrefetch = { onMouseEnter: SessionReport.preload, onFocus: SessionReport.preload };

const LOCAL_KEY = 'gto.drillHistory:anon';

/** A random uuid (session and custom drill ids). */
export const newId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

// Module-level: a running drill survives tab switches (its requests keep running and land here).
export const store = moduleStore({
  /** Draft config (null = defaults from the settings) and the config / settings the running drill uses. */
  draft: null as DrillConfig | null,
  active: null as Active | null,
  cur: null as Prepared | null,
  answer: null as Answer | null,
  loading: false,
  /** `retry`: another attempt can succeed ("Thử lại" shown); config errors cannot. */
  err: null as { msg: string; retry: boolean } | null,
  saveErr: '',
  sessionId: newId(),
  session: [] as DrillRecord[],
  /** ICM EV lost this session in buy-ins (the records keep the share of the pool; pools differ per spot). */
  sessionBuyIns: 0,
  report: null as ReportView | null,
  /** Result of the last replay run (session panel); `left` > 0: stopped with that many mistakes not replayed. */
  replayDone: null as { good: number; n: number; skipped: number; left: number } | null,
});
export type State = ReturnType<typeof store.get>;
/** Solve progress of the spot being loaded: its own store, so progress ticks only re-render the status line. */
export const progressStore = moduleStore({ progress: null as [number, number] | null });

/**
 * History rows of `key` (the signed-in user id, '' signed out), loaded once per key and kept while the view is
 * unmounted. `local`: the signed-out list as read from localStorage (validated once; answers are appended to it).
 */
export const historyStore = moduleStore({ key: null as string | null, rows: [] as DrillHistoryRow[], err: '', loading: false });
let local: DrillRecord[] = [];
/** localStorage writes of the level state and local history: at most once per second per key (B-32), flushed on hide. */
const writes = debouncedStore(browserStore);
if (typeof window !== 'undefined') {
  addEventListener('pagehide', writes.flush);
  document.addEventListener('visibilitychange', () => document.hidden && writes.flush());
}

/** Appends a signed-out answer to the local history (localStorage, and the history panel when it shows it). */
export function appendLocal(record: DrillRecord) {
  const rows = local = appendLocalHistory(local, record);
  writes.set(LOCAL_KEY, () => JSON.stringify(rows));
  if (historyStore.get().key === '') historyStore.set({ rows: local });
}
/**
 * Sessions ended with "Phiên mới" in this page load, by session id (the last ENDED_MAX): their report is read from
 * memory, with no DB round trip (and no wait for saves still in flight). Only sessions of earlier page loads are loaded
 * from the DB.
 */
const ENDED_MAX = 5;
const ended = new Map<string, DrillRecord[]>();

/**
 * Difficulty level state of `key` (levelKey: per signed-in user / anon), read once per key from localStorage and
 * written (debounced) on every change. `banner`: the last answer changed the level (shown until the next answer).
 */
export const levelStore = moduleStore({ key: null as string | null, state: defaultLevelState(), banner: null as LevelChange });

function loadLevel(uid: string | undefined) {
  const key = levelKey(uid);
  if (levelStore.get().key === key) return;
  writes.flush(); // the old key's pending write first
  levelStore.set({ key, state: parseLevelState(browserStore.getItem(key)), banner: null });
}

export function setLevelState(state: LevelState, banner: LevelChange = null) {
  levelStore.set({ state, banner });
  const { key } = levelStore.get();
  if (key) writes.set(key, () => JSON.stringify(state));
}

/** Loads the history of user `uid` (localStorage when signed out), unless it is the one already loaded. */
function loadHistory(uid: string | undefined) {
  const key = uid ?? '';
  if (historyStore.get().key === key) return;
  writes.flush(); // the old key's pending write first
  if (!uid) {
    local = parseLocalHistory(browserStore.getItem(LOCAL_KEY));
    historyStore.set({ key, rows: local, err: '', loading: false });
    return;
  }
  historyStore.set({ key, rows: [], err: '', loading: true });
  loadDrillDecisions().then(
    // Rows saved while loading are kept (QA B-6 R-4): they were prepended to the emptied list.
    (r) => { if (historyStore.get().key === key) historyStore.set({ rows: mergeHistoryRows(r, historyStore.get().rows), loading: false }); },
    // key reset: the next visit of the view loads again.
    (e: Error) => { if (historyStore.get().key === key) historyStore.set({ key: null, err: `Không tải được lịch sử: ${e.message}`, loading: false }); },
  );
}


/** "Phiên mới": the session ends (kept in memory for its report) and a new one starts; its open report closes. */
function newSession() {
  const st = store.get();
  ended.set(st.sessionId, st.session);
  if (ended.size > ENDED_MAX) ended.delete(ended.keys().next().value!);
  store.set({ session: [], sessionBuyIns: 0, sessionId: newId(), report: st.report?.current ? null : st.report });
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
  // "Bàn của tôi" (B-58): dealt as Tự chọn; its plan (lazy chunk) gives the summary and the table errors.
  const table = draft.source === 'table';
  const seatStacks = hasSeatStacks(settings);
  const { planInfo } = tableChunk.use();
  const plan = useMemo(() => (table && seatStacks && planInfo ? planInfo(settings, draft) : null), [table, seatStacks, planInfo, settings, draft]);
  const errors = useMemo(() => (table ? [...tableConfigErrors(draft), ...(plan?.errors ?? [])] : levelConfigErrors(draft, level, settings)), [table, plan, draft, settings, level]);
  // Table mode waits for its plan (or the per-seat stacks) before it can start.
  const blockedStart = errors.length > 0 || (table && !plan);
  const openSettings = useOpenSettings();
  const { open: showCustom } = customPanel.use();
  const customBtn = useRef<HTMLButtonElement>(null);
  const { cur, answer } = st;
  // A report opened for another user (sign-out / account switch) is closed (QA T-A R-4).
  const owner = uid ?? '';
  const report = st.report?.owner === owner ? st.report : null;
  useEffect(() => { if (store.get().report && store.get().report?.owner !== owner) store.set({ report: null }); }, [owner]);
  // The drill no longer matches what the user set up: offer to apply.
  const custom = st.active?.drill;
  const ofReport = report?.current ? sessionDrill : undefined;
  const changed = !!st.active && !custom && (st.active.settings !== settings || st.active.config !== st.draft);
  // A hand is only shown by the engine, so R is loaded whenever there is one to answer.
  const act = useCallback((action: DrillAction) => R?.answerSpot(action, uid), [uid]);

  // Keyboard: S = shove (open), C = call (facing a shove), F = fold, Space / Enter = next. One listener.
  const blocked = useSettingsDialogOpen();
  const keys = useRef({ act, blocked });
  keys.current = { act, blocked };
  // The clock pauses while the settings dialog is open or the page is hidden (synchronously once the engine is loaded;
  // its module pause set is the single source of truth, QA T-B R-5). The first call prefetches the engine chunk.
  useEffect(() => { withRun((m) => m.clockPause('dialog', blocked)); }, [blocked]);
  // B-66: also while "Thuật ngữ" or a term popover is open (reading a definition must not cost the hand).
  const reading = useGlossaryOpen();
  useEffect(() => { withRun((m) => m.clockPause('glossary', reading)); }, [reading]);
  useEffect(() => {
    const onVis = () => withRun((m) => m.clockPause('hidden', document.hidden));
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (keys.current.blocked || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const s = store.get();
      // Controls and disclosures (<summary>) keep their native Space / Enter: no scroll block, no next hand.
      const native = isNative(t);
      // A hand is shown and focus is not on a control or a disclosure: Space never scrolls the page, before an answer or held down (QA R-2).
      if (e.key === ' ' && s.cur && !native) e.preventDefault();
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      const node = s.cur?.r.node.action;
      if ((k === 's' && node === 'open') || (k === 'c' && node === 'call')) keys.current.act('play');
      else if (k === 'f') keys.current.act('fold');
      else if ((e.key === ' ' || e.key === 'Enter') && !native && s.answer) { e.preventDefault(); R?.next(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The Cấu hình disclosure is closed by default (UX-1 B-52) and closes again when a run starts: a new key remounts it.
  const [configKey, closeConfig] = useReducer((n: number) => n + 1, 0);
  const startNow = () => {
    store.set({ draft });
    closeConfig();
    claimSession();
    startRun(draft, settings);
  };

  return (
    <div className="two-col drill">
      <div className="panel">
        <h2>Drill giải đấu — push/fold ≤ 20bb</h2>
        <p className="muted small">Mỗi ván một quyết định shove / fold hoặc call / fold, chấm theo EV mất so với lời giải Nash push/fold của chính tình huống đó.</p>
        <div className="row">
          <button className="primary dr-start" disabled={blockedStart} onClick={startNow}>{st.active && !custom ? (changed ? 'Áp dụng & chia lại' : 'Chia lại') : 'Bắt đầu drill'}</button>
          <label>Bàn{' '}
            <select
              aria-label="Bàn" value={draft.source}
              onChange={(e) => { const source = e.target.value as DrillConfig['source']; store.set({ draft: { ...draft, source, pko: defaultPko(settings, source) } }); }}
            >
              <option value="random">Bàn ngẫu nhiên</option>
              <option value="table">Bàn của tôi (Thiết lập giải)</option>
            </select>
          </label>
          <LevelPicker state={lv} nodes={draft.nodes} locked={table} settings={settings} />
          {changed && <span className="warn small">Cấu hình hoặc thiết lập giải đã đổi — bấm Áp dụng để dùng.</span>}
        </div>
        <div className="row">
          <button ref={customBtn} className={showCustom ? 'active' : ''} aria-expanded={showCustom} onMouseEnter={CustomDrills.preload} onFocus={CustomDrills.preload}
            onClick={() => customPanel.set({ open: !showCustom })}>Bài drill của tôi</button>
          {custom && (
            <span className="small dr-custom">
              Đang chơi bài <b>{custom.name}</b> (không tính lên/xuống cấp).{' '}
              <button className="link small" onClick={() => { withRun((m) => m.quit()); customPanel.set({ open: true }); customBtn.current?.focus(); }}>Thoát bài</button>
            </span>
          )}
        </div>
        {showCustom && <LazySlot fallback={<p className="muted small" role="status">Đang tải bài drill…</p>}><CustomDrills uid={uid} draft={draft} settings={settings} /></LazySlot>}
        {table && !seatStacks && (
          <p className="small dr-table-need">
            Bàn của tôi cần stack từng ghế trong Thiết lập giải.{' '}
            <button className="link small" onClick={() => openSettings('stacks')}>Nhập stack từng ghế</button>
          </p>
        )}
        {table && <p className="muted small">{LEVEL_LOCK}.</p>}
        <ConfigPanel key={configKey} draft={draft} errors={errors} settings={settings} level={table ? null : level} summary={table ? plan?.summary ?? 'Bàn của tôi' : null} />
        <details className="dr-grading">
          <summary className="small">Cách chấm điểm</summary>
          <p className="muted small">
            Bậc chấm (EV mất, bb; ICM quy ra bb theo giá trị một chip của chính bạn, nên áp lực bubble đã nằm trong EV; satellite và stack gần như
            chắc tiền: bb (theo giá trị chip trung bình của bạn), không quá stack của bạn): Correct &lt; {GRADE_LIMITS.correct}bb
            hoặc tay hỗn hợp, Inaccuracy &lt; {GRADE_LIMITS.inaccuracy}bb, Mistake &lt; {GRADE_LIMITS.mistake}bb, còn lại Blunder — như nhau ở mọi giai đoạn.
          </p>
          <p className="muted small">
            Accuracy tính theo EV: 100 × (1 − EV mất / EV đặt cược) — tay sát ngưỡng ít ảnh hưởng, tay rõ ràng ảnh hưởng nhiều; nên xem thêm % Best/Correct
            trên tay khó. ICM: % pool là phần quỹ thưởng (PKO: không tính bounty).
          </p>
        </details>
        {banner && <p role="status" className="dr-level-banner small">{levelBanner(banner, (st.active?.config ?? draft).nodes)}</p>}
        {/* tabIndex -1: "Chơi tay đầu tiên" focuses the first one while Start is disabled (QA FIX-2 R-5). */}
        {errors.map((e) => <p key={e} className="error small dr-config-error" tabIndex={-1}>{e}</p>)}
        {st.loading && (
          <div className="row" role="status">
            <Progress />
            <button onClick={() => withRun((m) => m.cancel())}>Huỷ</button>
          </div>
        )}
        {st.err && (
          <div className="row">
            <span className="error small">{st.err.msg}</span>
            {st.active && st.err.retry && <button onClick={() => startRun(st.active!.config, st.active!.settings, 'resume', st.active!.drill)}>Thử lại</button>}
          </div>
        )}
        {cur && R && <R.SpotView p={cur} answer={answer} act={act} uid={uid} />}
        {st.saveErr && <p className="error small">{st.saveErr}</p>}
      </div>
      <div>
        {cur && answer && <LazySlot><MiniGrid p={cur} /></LazySlot>}
        {report && (
          <ReportPanel
            view={report} session={st.session} buyIns={st.sessionBuyIns} settings={ofReport?.settings ?? settings} fallback={ofReport ?? { config: draft, settings }}
            blocked={!st.active && !ofReport && errors.length ? errors[0] : ''}
          />
        )}
        <SessionPanel custom={!!custom} session={st.session} buyIns={st.sessionBuyIns} level={lv} replayDone={st.replayDone} uid={uid} />
        <HistoryPanel rows={history.rows} signedIn={!!uid} err={history.err} loading={history.loading} uid={uid} />
      </div>
    </div>
  );
}

/** "Đang giải tình huống… bước d/t": the only part that re-renders on progress ticks. */
function Progress() {
  const { progress } = progressStore.use();
  return <span className="muted small">Đang giải tình huống… {progress ? `bước ${progress[0]}/${progress[1]}` : ''}</span>;
}

/**
 * "Độ khó" select and the Tự động checkbox: not part of the drill config (no re-solve, no "Áp dụng" state). `locked`:
 * "Bàn của tôi" runs as Tự chọn, both disabled.
 */
function LevelPicker({ state, nodes, locked, settings }: { state: LevelState; nodes: DrillConfig['nodes']; locked: boolean; settings: TournamentSettings }) {
  const { level, auto } = state;
  const title = locked ? LEVEL_LOCK : undefined;
  return (
    <>
      <label className="dr-level-pick" title={title}>Độ khó{' '}
        <select
          aria-label="Độ khó" value={level ?? 'custom'} disabled={locked}
          // A manual change clears the window (the progress counts answers at the new level).
          onChange={(e) => setLevelState({ ...state, level: e.target.value === 'custom' ? null : (+e.target.value as DrillLevel), window: [] })}
        >
          {LEVELS.map((l) => <option key={l} value={l} title={levelDesc(l, nodes, levelEvent(settings))}>{levelLabel(l)}</option>)}
          <option value="custom">Tự chọn (theo cấu hình)</option>
        </select>
      </label>
      <label title={title}>
        <input type="checkbox" checked={auto} disabled={locked || level === null} onChange={(e) => setLevelState({ ...state, auto: e.target.checked })} /> Tự động lên/xuống cấp
      </label>
    </>
  );
}

/** `summary`: table mode's summary text (planInfo), null for a random table. */
const LEVEL_VALUE = 'theo cấp độ';

/**
 * The drill config controls. `onChange`: edits another config than the tab's draft (the custom drill builder, T-9): no
 * practice modes (they stay the player's own) and no note about the settings' stage.
 */
export function ConfigPanel({ draft, errors, settings, level, summary, onChange }: {
  draft: DrillConfig; errors: string[]; settings: TournamentSettings; level: DrillLevel | null; summary: string | null; onChange?: (patch: Partial<DrillConfig>) => void;
}) {
  const set = onChange ?? ((patch: Partial<DrillConfig>) => store.set({ draft: { ...draft, ...patch } }));
  const ids = onChange ? 'cd' : 'dr';
  const toggleNode = (n: 'open' | 'call', on: boolean) => set({ nodes: on ? [...new Set([...draft.nodes, n])] : draft.nodes.filter((x) => x !== n) });
  const mode = drillMode(draft);
  // B-23: satellite stages where everyone left has a seat cannot be drilled (every action has the same $EV).
  const seated = useMemo(() => seatedStages(settings, draft), [settings, draft]);
  // Cấp 1 drills open shove whatever the checkboxes say; they stay editable while the draft has no node type (QA T-A
  // R-1: that config is rejected, since a promotion would use it).
  const lockNodes = level === 1 && draft.nodes.length > 0;
  // The drill stage vs the settings stage (B-56): another stage picked, or the nearest drill stage of the settings one.
  const note = onChange ? null : drillStageNote(settings.stage, draft.stage);
  const stageRef = useRef<HTMLSelectElement>(null);
  const settingsStage = STAGE_LABELS[settings.stage];
  const bountyEvent = hasBounty(settings.eventType);
  const sat = satelliteScenario(settings, draft) && !drillPko(draft); // PKO turns the drill event into a PKO one
  // Short-handed tables (QA B-6 R-1; B-88: the players left, so the seats, are drawn per spot). Under a level the stage is
  // the level's, not the draft's. draft is memoized (DrillTab).
  const seats = useMemo(() => drillSeatRange(drillStageSettings(settings, draft), draft, sat ? satSeats : drillSeats), [settings, draft, sat]);
  // B-59: a level decides the stage, the stacks, the EV model and PKO (LEVEL_POLICY): those controls are disabled.
  const locked = level !== null;
  return (
    <details className="dr-config" open={onChange ? true : undefined}>
      {summary !== null || locked ? (
        <summary className="small">Cấu hình: {summary ?? `theo ${levelLabel(level!)}`}{errors.length ? ' (chưa hợp lệ)' : ''}</summary>
      ) : (
      <summary className="small">
        {/* The stage note is shown once: here while closed, next to Giai đoạn while open (CSS). */}
        Cấu hình: {DRILL_STAGE_LABELS[draft.stage]}{note && <span className="dr-config-note">{` (${note === 'override' ? 'khác' : 'gần nhất với'} thiết lập giải: ${settingsStage})`}</span>}, {tableLabel(draft.tableSize)},
        {' '}{draft.stacks === 'field' ? 'bạn ' : ''}{draft.minBb}–{draft.maxBb}bb{draft.stacks === 'field' && !sat ? ' (stack thực tế)' : ''}{sat && ' (satellite: theo kịch bản)'}, {modeLabel(mode, draft.stage, drillPko(draft))}{mode !== 'icm' && drillPko(draft) ? ', PKO' : ''}{errors.length ? ' (chưa hợp lệ)' : ''}
      </summary>
      )}
      <div className="row">
        {summary === null && <>
        <label>Giai đoạn{' '}
          <select ref={stageRef} aria-label="Giai đoạn" value={locked ? '' : draft.stage} disabled={locked} onChange={(e) => set({ stage: e.target.value as DrillConfig['stage'] })}>
            {locked && <option value="">{LEVEL_VALUE}</option>}
            {DRILL_STAGES.map((s) => (
              <option key={s} value={s} disabled={seated.has(s)}>{DRILL_STAGE_LABELS[s]}{seated.has(s) && ' (satellite: mọi người đã có ghế)'}</option>
            ))}
          </select>
        </label>
        {!locked && note === 'override' && (
          <span className="small dr-stage-note">
            (khác thiết lập giải: {settingsStage}){' '}
            <button
              className="link small"
              onClick={() => {
                // Stage and PKO as an untouched draft would have them (QA R-6); the link removes itself, so focus moves to the stage select.
                // PKO by this draft's source: defaultDrillConfig picks 'table' when the settings hold per-seat stacks.
                const d = defaultDrillConfig(settings);
                set({ stage: d.stage, pko: defaultPko(settings, draft.source) });
                stageRef.current?.focus();
              }}
            >Theo thiết lập giải</button>
          </span>
        )}
        <label>Bàn{' '}
          <select aria-label="Số ghế" value={draft.tableSize} onChange={(e) => set({ tableSize: +e.target.value as TableSize })}>
            {TABLE_SIZES.map((n) => <option key={n} value={n}>{tableLabel(n)}</option>)}
          </select>
        </label>
        </>}
        <label>Mô hình EV{' '}
          <select aria-label="Mô hình EV" value={locked ? '' : draft.model} disabled={locked} onChange={(e) => set({ model: e.target.value as DrillConfig['model'] })}>
            {locked && <option value="">{LEVEL_VALUE}</option>}
            <option value="auto">Tự động (early chipEV, sau đó ICM)</option>
            <option value="chipEV">chipEV</option>
            <option value="icm">ICM</option>
          </select>
        </label>
      </div>
      {summary === null && !locked && note === 'nearest' && (
        <p className="muted small dr-stage-note">
          Thiết lập giải: {settingsStage} — drill chưa có giai đoạn này, dùng gần nhất: {DRILL_STAGE_LABELS[drillStageOf(settings.stage)]}
        </p>
      )}
      {summary === null && <>
      {sat && !locked && <p className="muted small">Satellite bubble: stack theo kịch bản (an toàn 35% / quanh trung bình 35% / ngắn 30%), không theo khoảng stack.</p>}
      <div className="row">
        <label>{locked || draft.stacks === 'field' ? 'Stack của bạn từ' : 'Stack từ'}{' '}
          <input className="num-input" type="number" aria-label="Stack nhỏ nhất" min={MIN_BB} max={MAX_BB} step={0.5} value={locked ? LEVEL_POLICY[level].hero[0] : draft.minBb} disabled={locked} onChange={(e) => set({ minBb: +e.target.value })} />
        </label>
        <label>đến{' '}
          <input className="num-input" type="number" aria-label="Stack lớn nhất" min={MIN_BB} max={MAX_BB} step={0.5} value={locked ? LEVEL_POLICY[level].hero[1] : draft.maxBb} disabled={locked} onChange={(e) => set({ maxBb: +e.target.value })} /> bb
        </label>
        {locked && <b className="small">{LEVEL_VALUE}</b>}
      </div>
      <div className="row" role="radiogroup" aria-label="Phân bố stack">
        <label title="Stack của bạn trong khoảng trên, các ghế khác quanh stack trung bình của giai đoạn (có thể sâu hơn 20bb)">
          <input type="radio" name={`${ids}-stacks`} checked={!locked && draft.stacks === 'field'} disabled={locked} onChange={() => set({ stacks: 'field' })} /> Stack thực tế
        </label>
        <label><input type="radio" name={`${ids}-stacks`} checked={!locked && draft.stacks === 'random'} disabled={locked} onChange={() => set({ stacks: 'random' })} /> Stack ngẫu nhiên từng ghế</label>
        <label><input type="radio" name={`${ids}-stacks`} checked={!locked && draft.stacks === 'equal'} disabled={locked} onChange={() => set({ stacks: 'equal' })} /> Mọi người cùng stack</label>
      </div>
      </>}
      <div className="row">
        {(['open', 'call'] as const).map((n) => (
          <label key={n}>
            <input type="checkbox" checked={lockNodes ? n === 'open' : draft.nodes.includes(n)} disabled={lockNodes} onChange={(e) => toggleNode(n, e.target.checked)} /> {NODE_LABELS[n]}
          </label>
        ))}
        {summary !== null ? (
          <label title={bountyEvent ? '' : 'Giải không có bounty'}>
            <input type="checkbox" checked={draft.pko && bountyEvent} disabled={!bountyEvent} onChange={(e) => set({ pko: e.target.checked })} /> PKO (bounty)
          </label>
        ) : (
        <label title={locked ? 'Theo cấp độ: bật khi giải có bounty' : draft.stacks === 'equal' ? 'PKO cần stack từng ghế' : ''}>
          <input type="checkbox" checked={locked ? bountyEvent : drillPko(draft)} disabled={locked || draft.stacks === 'equal'} onChange={(e) => set({ pko: e.target.checked })} /> PKO (bounty){locked && ` (${LEVEL_VALUE})`}
        </label>
        )}
      </div>
      {summary !== null && <LazySlot><TablePanel draft={draft} settings={settings} set={set} /></LazySlot>}
      {summary === null && <>
      {!locked && seats[0] < draft.tableSize && (
        <p className="muted small">Giai đoạn này có lúc không đủ người ngồi kín bàn: drill chơi bàn {seats[0] < seats[1] ? `${seats[0]}–${seats[1]}` : seats[0]} người.</p>
      )}
      {!locked && draft.nodes.includes('open') && draft.maxBb > OPEN_SHOVE_MAX_BB && (
        <p className="muted small">
          Open shove sâu hơn {OPEN_SHOVE_MAX_BB}bb chỉ được drill ở BTN / SB: ở UTG–CO lối chơi chuẩn là min-raise hoặc fold (rồi reshove), ngoài mô hình push/fold.
        </p>
      )}
      {!locked && drillPko(draft) && draft.stage === 'early' && <p className="muted small">{EARLY_PKO_NOTE}</p>}
      {!locked && draft.pko && draft.stacks === 'equal' && <p className="muted small">PKO chỉ dùng với stack từng ghế: khi mọi người cùng stack, ai cũng cover nhau nên hiệu ứng bounty bị phóng đại.</p>}
      </>}
      <div className="row">
        <label htmlFor={`${ids}-hard`}>Tay khó (sát ngưỡng EV / biên range): <b>{level === null ? `${Math.round(draft.hardShare * 100)}%` : LEVEL_VALUE}</b></label>
        <input id={`${ids}-hard`} type="range" min={0} max={1} step={0.1} value={draft.hardShare} disabled={level !== null} onChange={(e) => set({ hardShare: +e.target.value })} />
      </div>
      {!onChange && <LazySlot><ModesRow level={level} /></LazySlot>}
      {level !== null && (
        <p className="muted small">
          Do cấp độ quyết định: {levelDesc(level, draft.nodes, levelEvent(settings))}. Loại tình huống và số ghế tối đa vẫn theo cấu hình (bàn cuối có thể ít người hơn).{' '}
          Muốn tự chỉnh giai đoạn, stack, mô hình EV, PKO và tỉ lệ tay khó:{' '}
          <button className="link small" onClick={() => setLevelState({ ...levelStore.get().state, level: null, window: [] })}>chuyển Độ khó sang Tự chọn</button>
          {' '}(câu trả lời ở Tự chọn không tính vào lên/xuống cấp).
        </p>
      )}
    </details>
  );
}


const NEED_ONE = 'Cần ít nhất 1 quyết định';

function SessionPanel({ custom, session, buyIns, level, replayDone, uid }: {
  /** A custom drill is running (T-9): no level progress. */
  custom: boolean; session: DrillRecord[]; buyIns: number; level: LevelState; replayDone: State['replayDone']; uid: string | undefined;
}) {
  const s = useMemo(() => drillStats(session), [session]);
  const needOne = session.length ? undefined : NEED_ONE;
  return (
    <div className="panel dr-session">
      <h3>Phiên luyện tập</h3>
      {level.level !== null && !custom && <LevelProgress state={level} />}
      {replayDone && (
        <p className="small">
          {replayDone.left ? 'Drill lại dừng' : 'Drill lại xong'}: {replayDone.good}/{replayDone.n} Best/Correct.
          {replayDone.left > 0 && <> Còn {replayDone.left} lỗi chưa drill lại.</>}
          {replayDone.skipped > 0 && <> {SKIPPED_NOTE(replayDone.skipped)}</>}
        </p>
      )}
      <StatsLine s={s} buyIns={buyIns} />
      <div className="row">
        <button onClick={() => openReport(store.get().sessionId, uid)} {...reportPrefetch} disabled={!session.length} title={needOne}>Báo cáo phiên</button>
        <button onClick={newSession} disabled={!session.length} title={needOne}>Phiên mới</button>
      </div>
    </div>
  );
}

/**
 * Adaptive level progress (session panel): window size and stats, and the promotion / demotion rule (Cấp 1: every
 * decision; Cấp 2+: Best/Correct on the hard-dealt decisions, QA T-A P-1, and timeouts; Cấp 3 → 4 also "Đúng tần suất"
 * and the median decision time, Cấp 4 → 3 also the timeout share, QA T-B P-4 / P-5). The thresholds are heuristics.
 */
function LevelProgress({ state }: { state: LevelState }) {
  const l = state.level!;
  const w = useMemo(() => windowStats(state.window), [state.window]);
  // Sentences, each "part · part · …", ended by a period: the window stats, then the promotion and demotion rules.
  const stats = [`Cấp ${l} · ${w.n}/${LEVEL_WINDOW} quyết định`];
  const rules: string[] = [];
  if (l === 1) {
    stats.push(`Best/Correct ${w.n ? `${w.goodPct.toFixed(0)}%` : '—'}`, `Accuracy ${w.n ? w.accuracy.toFixed(0) : '—'}`);
    rules.push(`Lên cấp khi ≥ ${PROMOTE_GOOD}% và Accuracy ≥ ${PROMOTE_ACC} sau ${PROMOTE_MIN_N} quyết định`);
  } else {
    stats.push(`tay khó${l === 4 ? ' / hết giờ' : ''} ${w.hardN}: Best/Correct ${w.hardN ? `${w.hardGoodPct.toFixed(0)}%` : '—'}`);
    const up = [`≥ ${PROMOTE_HARD_GOOD}% sau ${PROMOTE_HARD_MIN_N} tay khó`];
    const down = [`Best/Correct trên tay khó < ${DEMOTE_GOOD}% sau ${DEMOTE_MIN_N} tay khó`];
    if (l === 3) {
      stats.push(`Đúng tần suất ${w.mixedFollowed}/${w.mixedN} tay hỗn hợp`, `thời gian trung vị ${w.msN ? fmtSecs(w.medianMs) : '—'}`);
      up.push(`Đúng tần suất ≥ ${PROMOTE_FOLLOW}% trên ≥ ${PROMOTE_MIXED_MIN_N} tay hỗn hợp và thời gian trung vị ≤ ${fmtSecs(PROMOTE_MEDIAN_MS)}`);
    }
    if (l === 4) {
      stats.push(`hết giờ ${w.timeouts}/${w.n}`);
      down.push(`hết giờ ≥ ${DEMOTE_TIMEOUT_PCT}% sau ${DEMOTE_TIMEOUT_MIN_N} quyết định`);
    }
    if (l < MAX_LEVEL) rules.push(`Lên cấp nếu ${up.join(', ')}`);
    rules.push(`Xuống cấp nếu ${down.join(' hoặc ')}`);
  }
  const text = [stats.join(' · '), ...rules].map((x) => `${x}.`).join(' ');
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
        // With the drill config (as startReplay picks it), so a failed engine chunk load shows its error with "Thử lại".
        onReplay={(groups, skipped) => withRun((m) => m.startReplay(groups, skipped, fallback), store.get().active ?? fallback)} onClose={close}
      />
    </LazySlot>
  );
}

/**
 * B-74b: brings "Bắt đầu drill" into view and focuses it (it does not start a run). While it is disabled, the first
 * config error (or the stage select) gets the focus instead, so the reason is read out (QA FIX-2 R-5).
 */
function focusStart() {
  const b = document.querySelector<HTMLButtonElement>('.dr-start');
  const target = b && !b.disabled ? b
    : document.querySelector<HTMLElement>('.dr-config-error') ?? document.querySelector<HTMLElement>('select[aria-label="Giai đoạn"]') ?? b;
  if (!target) return;
  const d = target.closest('details');
  if (d) d.open = true; // the stage select sits in the (maybe closed) config panel
  target.scrollIntoView({ block: 'center' });
  target.focus();
}

/** Drill history panel (B-6; T-4: "Báo cáo" per recent session). */
function HistoryPanel({ rows, signedIn, err, loading, uid }: {
  rows: DrillHistoryRow[]; signedIn: boolean; err: string; loading: boolean; uid: string | undefined;
}) {
  const h = useMemo(() => historySummary(rows), [rows]);
  return (
    <div className="panel dr-history">
      <h3>Lịch sử {signedIn ? '(tài khoản)' : '(trên máy này)'}</h3>
      {!signedIn && <p className="muted small">Chưa đăng nhập: lịch sử lưu trong trình duyệt này (tối đa 500 quyết định). Đăng nhập để lưu vào tài khoản.</p>}
      {err && <p className="error small">{err}</p>}
      {rows.length === 0 ? (
        // While loading or after a failed load the history is unknown: no "empty" text and no CTA (QA FIX-2 R-4).
        loading ? <p className="muted small" role="status">Đang tải lịch sử…</p> : !err && (
          <p className="muted small">
            Chưa có quyết định nào.{' '}
            <button className="link" onClick={focusStart}>Chơi tay đầu tiên</button>
          </p>
        )
      ) : (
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
