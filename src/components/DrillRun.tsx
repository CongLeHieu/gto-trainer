// Run engine of the tournament drill (perf T-B F-3): lazy chunk with the RNG / speed modes (DrillModes.tsx,
// lib/drillRng.ts, lib/drillTimebank.ts). DrillTab keeps the page shell, the config / level / session / history panels
// and the stores; it prefetches this chunk when the Drill view mounts and every start awaits it, so a hand is never shown
// without it (no "modes not loaded yet" fallbacks).
//
// A run: spots are generated and solved in the worker on the Study path, scored by EV loss. ICM spots deal several hands
// (different nodes) from one solve; the next spot is solved while the user answers. Every request of a run shares one
// AbortController, so Huỷ and Chia lại / Áp dụng stop the solve and the pre-solve in the worker (QA B-6 R-2 / F-2).
// Leaving the view aborts nothing: an abort restarts the shared worker and loses the Study caches, so the running
// requests finish and their result is in the module store on return.
// The level picks the node types of the next spot generated and the hand of the next hand shown (dealing happens when a
// hand is shown, not when its spot is solved). A "Drill lại" run (T-4) solves the rebuilt spots one game at a time (items
// of one game in one request, perf T-A F-3; one game ahead while answering), then the normal drill continues. Huỷ or a
// failed solve keeps the unfinished items, and "Thử lại" resumes them (QA T-A R-2). The answer feedback and range grid
// are the lazy DrillFeedback chunk, loaded when the first spot is shown.
// RNG and speed modes (T-B): Cấp 3–4 set them, Tự chọn has its own toggles. A hand's modes and RNG roll are fixed when it
// is shown. A replay never runs the timebank and always deals the replayed class (RNG: only a new roll, QA T-B T-1).
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { Card } from './Card';
import './drillTable.css';
import { fmtBb } from './display';
import { LazySlot } from './ErrorBoundary';
import { lazyRetry, memoImport } from './lazyRetry';
import { clockPause, clockShow, clockStop, modesAt, ModesRow, TimerBar } from './DrillModes';
import { appendLocal, historyStore, levelStore, progressStore, setLevelState, store } from './DrillTab';
import { mayTakeFocus } from './keys';
import type { Active, Answer, Prepared, Solved, State } from './DrillTab';
import { compute } from '../lib/compute';
import { saveDrillDecision, SessionExpiredError } from '../lib/db';
import {
  DrillAction, drillBountyBb, DrillConfig, drillRecord, DrillSetupError, DrillSpot, drillStageSettings, generateSpot, handsPerSolve,
  isGood, modeLabel, playWord, satelliteScenario, spotStageLabel,
} from '../lib/drill';
import { withSpotUnits } from '../lib/drillUnits';
import { dealAt } from '../lib/drillPremium';
import { adaptStep, DrillModes, level1Dealable } from '../lib/drillLevel';
import { levelSpotConfig, policyAllows } from '../lib/drillPolicy';
import type { ReplayItem } from '../lib/drillReport';
import { dealRng, drawRoll, RNG_RULE } from '../lib/drillRng';
import { scoreModes } from '../lib/drillTimebank';
import { dealWeighted } from '../lib/trainer';
import { effectiveStack, StudyNode } from '../lib/study';
import { anteLabel, paidCount, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { DrillSolution } from '../lib/worker';

export { clockPause, ModesRow };

const Feedback = lazyRetry(() => import('./DrillFeedback').then((m) => ({ default: m.Feedback })));

const satChunk = memoImport(() => import('../lib/drillSatellite'));
// Realistic field tables (B-59, lib/drillField): the default stacks of the levels and of Tự chọn.
const fieldChunk = memoImport(() => import('../lib/drillField'));
// "Bàn của tôi" spots (lib/drillTableSpot + lib/drillTable): loaded only by a table-mode run (perf B-58 F-3).
const tableSpotChunk = memoImport(() => import('../lib/drillTableSpot'));

/** Spots generated before giving up when no candidate node has a real decision. */
const ATTEMPTS = 4;
const CANCELLED = 'Đã huỷ. Bấm Thử lại để giải tình huống khác.';
const NO_SPOT = 'Không tìm được tình huống có quyết định thật (mọi node đều hiếm hoặc bắt buộc call). Thử đổi stack hoặc loại tình huống.';
const NO_TABLE_SPOT = 'Mọi tình huống của bàn này đều là hiếm / bắt buộc call / không có quyết định (ví dụ shove mọi bài). Thử bật Xoay button hoặc đổi loại tình huống.';
const NO_ROTATE_SPOT = 'Mấy vị trí button vừa rồi không có tình huống có quyết định thật (hiếm / bắt buộc call / shove mọi bài). Bấm Thử lại để xoay tiếp, hoặc đổi loại tình huống.';
/** Rotating table: button positions solved before giving up when no node has a real decision (perf B-58 F-6). */
const TABLE_ATTEMPTS = 3;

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
/** A solved spot: the worker's report with the spot's unit inputs (drillUnits.ts), attached once here. */
const solved = (spot: DrillSpot, r: DrillSolution[number], replay?: ReplayItem): Solved => ({ spot, r: withSpotUnits(r, spot), ...(replay ? { replay } : {}) });

/**
 * Generates spots until one has a real decision, solved in the worker. The stage, stacks, model and node types come
 * from the level when the spot is generated (levelSpotConfig; Tự chọn: the config); the hands are dealt when shown
 * (show), and queued / pre-solved spots that no longer fit the level after a level change are dropped when shown
 * (policyAllows, B-32). At Cấp 1 a node with only hard hands is no real decision for the level (QA T-A P-3).
 */
async function prepare(a: Active, g: number, signal: AbortSignal): Promise<Solved[]> {
  if (a.config.source === 'table') return prepareTable(a, g, signal);
  for (let i = 0; i < ATTEMPTS; i++) {
    if (g !== gen || signal.aborted) throw abortError();
    const level = levelStore.get().state.level;
    const cfg = level === null ? a.config : levelSpotConfig(a.config, level, a.settings);
    // The satellite scenario's generator is its own chunk, loaded only for a satellite event (B-60); field tables too.
    const stage = drillStageSettings(a.settings, cfg);
    const spot = satelliteScenario(stage, cfg) ? (await satChunk()).satelliteSpot(a.settings, cfg, stage)
      : cfg.stacks === 'field' ? (await fieldChunk()).fieldSpot(a.settings, cfg, stage) : generateSpot(a.settings, cfg);
    // Satellite scenario (B-60): its tables are built around a decision, so degenerate nodes are skipped.
    const rs = (await compute<DrillSolution>({
      kind: 'drill', game: spot.game, nodes: spot.candidates, count: handsPerSolve(spot.game.mode), cache: cfg.stacks === 'equal',
      ...(spot.sat === undefined ? {} : { skipDegenerate: true }),
    }, { signal, onProgress: progressOf(g) })).map((r) => solved(spot, r)).filter((s) => level !== 1 || level1Dealable(s.r));
    if (rs.length) return rs;
  }
  throw new DrillSetupError(NO_SPOT, true);
}

/**
 * "Bàn của tôi" (B-58): spots of the settings' own table, dealt as Tự chọn whatever the level. The same game repeats
 * (cached in the worker); degenerate nodes are skipped. A fixed table has one attempt (another would re-solve the same
 * game); with rotation, turns without a node are skipped (nextTableSpot, QA B-58 R-1) and at most TABLE_ATTEMPTS turns
 * are solved (cold solves, perf B-58 F-6).
 */
async function prepareTable(a: Active, g: number, signal: AbortSignal): Promise<Solved[]> {
  const { config, settings } = a;
  const attempts = config.rotate ? Math.min(TABLE_ATTEMPTS, settings.stacks?.length ?? 1) : 1;
  const { nextTableSpot } = await tableSpotChunk();
  for (let i = 0; i < attempts; i++) {
    if (g !== gen || signal.aborted) throw abortError();
    const { spot, turn } = nextTableSpot(settings, config, a.turn ?? 0);
    if (config.rotate) a.turn = turn + 1;
    const rs = await compute<DrillSolution>({
      kind: 'drill', game: spot.game, nodes: spot.candidates, count: handsPerSolve(spot.game.mode), cache: true, skipDegenerate: true,
    }, { signal, onProgress: progressOf(g) });
    if (rs.length) return rs.map((r) => solved(spot, r));
  }
  // Rotation: Thử lại goes on with the next button positions ('resume' keeps the turn).
  throw new DrillSetupError(config.rotate ? NO_ROTATE_SPOT : NO_TABLE_SPOT, config.rotate);
}

/**
 * Deals the hand of a solved spot as it is shown: at the current level and modes (RNG mode: dealRng around the level's
 * dealing), or the replayed class (a new random combo; no timebank; RNG with a new roll when the mistake was played in
 * RNG mode, but never another class, QA T-B T-1). The RNG roll is drawn here. Exported for tests.
 */
export function show(s: Solved): Prepared {
  const replay = s.replay;
  if (replay) {
    const modes: DrillModes = { rng: !!replay.rng, timebank: null };
    const deal = { ...dealWeighted([replay.cls], 1), hard: replay.hard ?? false };
    const pos: [number, number] | undefined = rp ? [rp.n + 1, rp.n + rp.left.size] : undefined;
    return { ...s, deal, level: null, modes, ...(modes.rng ? { roll: drawRoll() } : {}), ...(pos ? { pos } : {}) };
  }
  // Table spots are Tự chọn (B-58 AC 7): their own hard share / modes, never counted for the level.
  const level = s.spot.table ? null : levelStore.get().state.level;
  const modes = modesAt(level);
  const deal = () => dealAt(s.r, level, store.get().active?.config.hardShare ?? 0);
  return { ...s, level, modes, ...(modes.rng ? { deal: dealRng(s.r, deal), roll: drawRoll() } : { deal: deal() }) };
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
      if (r) out.push(solved(it.spot, r, it));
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

/** The solved spots that still fit the current level (B-32: dropped after a level change). */
const fits = (xs: Solved[]): Solved[] => {
  const level = levelStore.get().state.level;
  return xs.filter((x) => policyAllows(level, x));
};

/**
 * Shows a prepared spot (or the error) if the drill is still the same generation. When none of its spots fits the
 * level any more (level change), a new one is produced.
 */
function land(g: number, p: Promise<Solved[]>) {
  p.then(
    (rs) => {
      if (g !== gen) return;
      const [cur, ...rest] = fits(rs);
      const a = store.get().active;
      if (!cur) { if (a && ctl) land(g, produce(a, g, ctl.signal)); return; }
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
export type StartMode = 'new' | 'resume' | { groups: ReplayItem[][]; skipped: number };

export function start(config: DrillConfig, settings: TournamentSettings, mode: StartMode = 'new') {
  const g = newGen();
  // 'resume' (Thử lại) continues the table rotation (QA B-58 R-1); any other start begins at the settings' button.
  const active: Active = { config, settings, turn: mode === 'resume' ? store.get().active?.turn : 0 };
  if (typeof mode === 'object') {
    store.set({ report: null, replayDone: null });
    if (rp) endReplay(rp, true);
    rp = { groups: mode.groups, at: 0, left: new Set(mode.groups.flat()), good: 0, n: 0, skipped: mode.skipped };
    if (!rp.left.size) endReplay(rp, false); // nothing rebuilt: only the skipped note
  } else if (mode === 'resume' && rp) rp.at = 0;
  else if (rp) endReplay(rp, true);
  progressStore.set({ progress: null });
  store.set({ active, cur: null, answer: null, loading: true, err: null });
  land(g, produce(active, g, ctl!.signal));
}

/**
 * "Drill lại" (aborts the current run's requests like Chia lại; the first game is solved right away), then the running
 * drill continues; without one, the draft config and the settings (`fallback`, valid: SessionReport disables the
 * button otherwise, QA T-A R-6).
 */
export function startReplay(groups: ReplayItem[][], skipped: number, fallback: Active) {
  const st = store.get();
  const a = st.active ?? fallback;
  if (!st.draft) store.set({ draft: a.config });
  start(a.config, a.settings, { groups, skipped });
}

export function next() {
  const st = store.get();
  if (!st.active || st.loading) return;
  queue = fits(queue);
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
export function cancel() {
  gen++;
  stopRun();
  progressStore.set({ progress: null });
  const msg = rp ? `Đã huỷ. Bấm Thử lại để tiếp tục Drill lại (còn ${rp.left.size} lỗi).` : CANCELLED;
  store.set({ loading: false, err: { msg, retry: true } });
}

/**
 * Records an answer ('timeout': the timebank ran out, scored as the worse-EV action): session, then the history
 * (Supabase when signed in, else localStorage). An answer given when the hand's timebank is already used up is a timeout
 * too (QA T-B T-2: the clock's ticks fire the timeout up to 100 ms late, more on a busy main thread); the decision time
 * is capped at the timebank, and omitted when the clock is not this hand's (QA T-B R-4).
 */
export function answerSpot(action: DrillAction | 'timeout', uid: string | undefined) {
  const s = store.get();
  if (!s.cur || s.answer || s.loading) return;
  const { spot, r, deal, replay, level, modes, roll } = s.cur;
  const clock = clockStop(s.cur);
  const a = clock?.expired ? 'timeout' : action;
  const { score, rng } = scoreModes(r, deal.cls, a, roll);
  const extra = { rng, timeout: a === 'timeout', ms: clock?.ms, ...(modes.timebank ? { tb: modes.timebank } : {}) };
  const record = drillRecord(spot, r.node, deal.cls, score, s.sessionId, new Date(), replay ? { hard: deal.hard, replay: true, ...extra } : { hard: deal.hard, prem: deal.prem, level, ...extra });
  store.set({ answer: { score, record }, session: [...s.session, record], sessionBuyIns: s.sessionBuyIns + (score.lossShare ?? 0) * spot.pool });
  if (replay && rp) settle(rp, replay, isGood(score.grade));
  // Adaptive level (replays and Tự chọn answers are not counted); a change shows its banner until the next answer.
  const lv = levelStore.get();
  const step = adaptStep(lv.state, record);
  if (step.state !== lv.state) setLevelState(step.state, step.change);
  else if (lv.banner) levelStore.set({ banner: null });
  if (!uid) {
    appendLocal(record);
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

/** The hands / answers SpotView already focused and scrolled for: a remount with the same one (tab switch, QA R-3) does nothing. */
const handled = new WeakSet<object>();
/** Action button label and key hint by play word (playWord) or fold. */
const ACTION_LABEL = { shove: ['Shove', 'S'], call: ['Call', 'C'], fold: ['Fold', 'F'] } as const;

export const SpotView = memo(function SpotView({ p, answer, act, uid }: { p: Prepared; answer: Answer | null; act: (a: DrillAction) => void; uid: string | undefined }) {
  const { spot, r, deal } = p;
  const { node, labels, stacks } = r;
  const s = spot.settings;
  const n = stacks.length;
  const bounties = spot.game.bounty?.units ?? null;
  const bb1 = drillBountyBb(spot.game, r);
  const word = playWord(node.action);
  const hero = labels[node.hero];
  const eff = effectiveStack(stacks, node);
  const table = spot.table;
  // The clock starts once the hero cards are committed; leaving the view pauses it. Back in view, the clock of the same
  // hand takes this instance's callbacks (QA T-B R-1): a timeout is answered for the user the drill shows now.
  const uidRef = useRef(uid);
  uidRef.current = uid;
  useEffect(() => {
    clockShow(p, () => store.get().cur === p && !store.get().answer, () => answerSpot('timeout', uidRef.current));
    return () => clockPause('view', true);
  }, [p]);
  // Focus and scroll once per hand / answer (UX-1 B-51 / B-53), only when it changes: not when the view mounts again
  // with the same hand (tab switch, QA R-3). Focus never leaves a text field or the settings dialog (mayTakeFocus).
  const spotRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = spotRef.current;
    if (!el || handled.has(p)) return;
    handled.add(p);
    // A new hand: focus leaves the start / "Chia lại" button (Space would re-deal), the body or the previous hand's
    // controls, so Space / S / C / F act on this hand.
    if (mayTakeFocus(document.activeElement)) el.focus({ preventScroll: true });
    // The hand, stage line to action buttons, in view when it starts above the viewport (Tiếp under the feedback, a
    // replay started far below, QA T-4) or, in the one-column layout, ends below it. Desktop does not scroll otherwise.
    const { top, bottom } = el.getBoundingClientRect();
    if (top < 0 || (bottom > window.innerHeight && window.matchMedia('(max-width: 860px)').matches)) el.scrollIntoView({ block: 'nearest' });
  }, [p]);
  useEffect(() => {
    if (!answer || handled.has(answer)) return;
    handled.add(answer);
    // After an answer (click, key or timeout), "Tiếp" takes focus, so Space deals the next hand and never toggles the
    // control that had focus (QA U-5).
    if (mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true });
  }, [answer]);
  const chosen = answer?.score.action;
  const status = (pos: number): string => {
    if (pos === node.hero) return 'bạn';
    if (node.action === 'call' && pos === node.opener) return 'shove';
    return pos < node.hero ? 'fold' : 'chờ';
  };
  return (
    <div className="dr-spot" ref={spotRef} tabIndex={-1} role="group" aria-label="Tình huống">
      {p.replay && p.pos && <p className="dr-replay-banner small"><b>Drill lại lỗi {p.pos[0]}/{p.pos[1]}</b></p>}
      {p.replay?.changed && <p className="warn small">Thiết lập giải đã đổi kể từ lúc chơi (payout, số giải trả, loại giải hoặc bounty) — kết quả có thể khác.</p>}
      <p className="small muted dr-summary">
        {table ? <>{STAGE_LABELS[table.stage]} · Bàn của tôi</> : spotStageLabel(spot)} · {tableLabel(n)} · {anteLabel(spot.game.ante)} · còn {s.playersLeft.toLocaleString('vi-VN')}/{s.fieldSize.toLocaleString('vi-VN')} người,
        {' '}{paidCount(s).toLocaleString('vi-VN')} giải được trả · {modeLabel(r.mode, table ? table.stage : spot.stage)}
        {bounties && bb1 !== null && <> · PKO: 1× bounty ≈ {fmtBb(bb1)}bb</>}
      </p>
      <div className="dr-table" aria-label="Bàn">
        {labels.map((l, pos) => (
          <div key={l} className={`dr-seat dr-${status(pos) === 'bạn' ? 'hero' : status(pos)}`}>
            <b>{l}</b>
            {table && <span className="dr-seatno">ghế {table.seats[pos]}</span>}
            <span>{fmtBb(stacks[pos])}bb</span>
            {bounties && <span className="dr-bounty">bounty {fmtBb(bounties[pos])}×</span>}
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
      {p.roll !== undefined && <p className="dr-rng">RNG: <b>{p.roll}</b> <span className="muted small">({RNG_RULE(word)})</span></p>}
      {p.modes.timebank && !answer && <TimerBar />}
      <div className="row dr-actions">
        {/* Answered: the chosen action is pressed and outlined in its grade colour, the best one says "✓ tốt nhất". */}
        {(['play', 'fold'] as const).map((x) => {
          const [label, key] = ACTION_LABEL[x === 'play' ? word : 'fold'];
          return (
            <button
              key={x} disabled={!!answer} onClick={() => act(x)} aria-pressed={answer ? x === chosen : undefined}
              className={(x === 'play' ? `dr-play dr-play-${word}` : 'dr-act-fold') + (x === chosen ? ` dr-chosen dr-g-${answer!.score.grade}` : '')}
            >
              {label} <span className="kbd">({key})</span>
              {answer && x === answer.score.best && <span className="dr-best"> ✓ tốt nhất</span>}
            </button>
          );
        })}
        {answer && <button className="primary" ref={nextRef} onClick={next}>Tiếp <span className="kbd">(Space)</span></button>}
      </div>
      {answer && <LazySlot fallback={<p className="muted small">Đang tải phần giải thích…</p>}><Feedback p={p} a={answer} /></LazySlot>}
    </div>
  );
});
