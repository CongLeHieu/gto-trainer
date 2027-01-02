// Tournament run mode (T-7, docs/TRAINER.md §7): the hero plays a whole short-stack tournament, hand after hand, with
// rising blinds, changing stacks, busts and table balancing, to a finishing place and its prize. Own lazy chunk
// (TrainerTab). Maths in lib/tourneyRun.ts; every hand is solved by the worker's 'run' request (the table's push/fold
// strategies + the hero's node reports). The run lives in a module store (it survives tab switches) and in
// localStorage after every committed hand (it survives reloads; hands are dealt from the stored seed, so a reload deals
// the same cards).
// Play-ahead (QA T-7 perf F-1): from a committed state, the hands up to the next one the user must see (his decision, a
// hand he played, the end) are played in the background at once — also while he reads the previous result — and
// committed together when he moves on. One AbortController per play-ahead: abandoning, a new run or leaving the view
// cancels its worker solve (QA R-1 / F-5); the play-ahead resumes when the view mounts again.
import { ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GradeBadge } from './GradeBadge';
import { Card } from './Card';
import { SeatOval } from './SeatOval';
import { StatsLine } from './DrillStatsLine';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { moduleStore } from './moduleStore';
import { visibleBottom } from './places';
import { TabIntro } from './TabIntro';
import { Term } from './Term';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import './tourneyRun.css';
import { compute } from '../lib/compute';
import { drillStats, DrillScore, gradeOf, GRADE_LABELS, GRADE_LIMITS, playersBehind, pushFoldNote } from '../lib/drill';
import { posts } from '../lib/chips';
import { fmtBb, fmtBuyIns, fmtFloor, fmtInt } from '../lib/format';
import { HAND_CLASSES } from '../lib/hands';
import type { RunStrategy } from '../lib/callRules';
import type { OvercallEv } from '../lib/overcall';
import type { StudyNode, StudyReport } from '../lib/study';
import { browserStore } from '../lib/settingsStorage';
import { anteLabel, EVENT_LABELS, hasBounty, paidCount, SPEEDS, tableLabel, TournamentSettings } from '../lib/tournament';
import {
  bountyInPlay, callPrice, overcallSkip, canOvercall, canPlayOut, dealPlan, defaultRunConfig, finishHand, freeDecision, fmtStack, HandPlan, HandResult, HeroAct, heroIn, HeroStop, heroTurn, ICM_FROM, nextBigBlind, onPost, overcallInHeroBb, parseRun, realRanges, reportFor,
  resolveHand, sideStart, type FinishExtra, RUN_AVG_BB,
  RUN_MODELS, RUN_STARTS, SeatAct, RunConfig, runConfigErrors, RunDecision, RunLogLine, runMode, RunState, runSummary, scoreOvercall, scoreRunDecision, SPEED_TEXT, START_BB_CHIPS, startRun, startSettings,
} from '../lib/tourneyRun';
import { contested, hasRaises, type TableView } from '../lib/play/tableHand';
import { tableRecord, tableShown } from '../lib/play/tableRun';
import { keyChoice, RunOut, RunTable } from './RunTable';
import { dropKept, keepPre, keptPre, LiveHand, RUNOUT_MS, startLive } from './runLive';
import type { RunSolution } from '../lib/worker';
import { workerErrorMessage } from '../lib/workerError';

/** A hand on screen: `turn` = the hero's decision (null: none, e.g. all-in on his blind); `from` = the state it was dealt from. */
export interface Shown {
  plan: HandPlan;
  sol: RunSolution;
  turn: HeroStop | null;
  from: RunState;
  /** Why his answer is not scored (null: it is). */
  free: string | null;
  /** Someone was already in: what a call is worth against their ranges (overcall.ts). */
  over: OvercallEv | null;
  /** The log of the hands played since the last one he saw (walks, automatic folds). */
  skipped: RunLogLine[];
  /** After the answer: what he did, the score (scored turns) and the result. */
  act: HeroAct | null;
  /** The hands are open and `n` cards of the board are dealt; `res` comes when all are. */
  dealing?: { res: HandResult; n: number };
  score: DrillScore | null;
  res: HandResult | null;
  /** His first answer and its grade: he called, somebody went all-in over it, and `turn` is the second question. */
  first?: { cur: Shown; extra: FinishExtra };
  /** The ranges around this shove, when the solution's do not hold (manyCallers.ts). */
  near?: RunStrategy | null;
}

/** A hand with small raises (lib/play/tableHand.ts) on screen: it goes on by itself between his turns. `res`: it is over and committed. */
interface OnTable { plan: HandPlan; from: RunState; skipped: RunLogLine[]; live: LiveHand; view: TableView; res: HandResult | null; /** Leaving the view does not end it any more. */ keep: () => void; /** The hand began with a shove (sideStart): his answer to it and what it leaves in the run. */ pre?: { cur: Shown; extra: FinishExtra } }

/** What a play-ahead ends with: the last state to commit and the hand to show (null: the run ended without one). */
interface Ahead { last: RunState; show: Shown | null; table?: OnTable }

const RUN_KEY = 'gto.tourneyRun';
const CONFIG_KEY = 'gto.tourneyRunConfig2'; // 2: auto-fold off and 10bb by default (realism review)

function loadRun(): RunState | null {
  try { return parseRun(JSON.parse(browserStore.getItem(RUN_KEY) ?? 'null')); } catch { return null; }
}
function loadConfig(s: TournamentSettings): RunConfig {
  try {
    const c = { ...defaultRunConfig(s), ...JSON.parse(browserStore.getItem(CONFIG_KEY) ?? '{}') } as RunConfig;
    return runConfigErrors(c).length ? defaultRunConfig(s) : c;
  } catch { return defaultRunConfig(s); }
}
const saveRun = (r: RunState | null) => { if (r) browserStore.setItem(RUN_KEY, JSON.stringify(r)); else browserStore.removeItem(RUN_KEY); };

const store = moduleStore({
  draft: null as RunConfig | null,
  run: loadRun(),
  cur: null as Shown | null,
  table: null as OnTable | null,
  loading: false,
  /** Hand being played while loading (the status line). */
  playing: 0,
  err: '',
  /** The error is in dealing the stored run (it repeats): offer Bỏ giải, not Thử lại. */
  fatal: false,
});

/** The running play-ahead: from which committed state, its result and its cancel. */
let ahead: { from: RunState; p: Promise<Ahead>; ctl: AbortController } | null = null;
/** Generation: work of an older run / view mount is dropped. */
let gen = 0;
let mounted = 0;

/** The report of a node. Under a few bb the one-caller solution hardly ever lets the action come behind the first seats ("rare"), but its ranges were cut to real ones there. */
const reportAt = (sol: RunSolution, node: StudyNode): StudyReport | undefined => {
  const r = reportFor(sol.reports, node);
  return r?.rare && sol.off[node.opener] ? { ...r, rare: false } : r;
};

/** Plays from `run` up to the next hand the user must see (or the end), committing nothing. */
async function playAhead(run: RunState, signal: AbortSignal, onHand?: (no: number) => void): Promise<Ahead> {
  let cur = run;
  for (;;) {
    if (cur.finish) return { last: cur, show: null };
    const from = structuredClone(cur);
    let plan: HandPlan;
    try { plan = dealPlan(from); } catch (e) { throw Object.assign(new Error((e as Error).message), { fatal: true }); }
    onHand?.(plan.no);
    const skipped = from.log.filter((x) => x.no > run.no);
    if (hasRaises(plan.stacks)) {
      const { open } = run.settings, live = startLive(`${cur.rng}.${plan.no}`, plan, { openBb: open.openBb, sbLimp: open.sb === 'limpRaise', autoFold: run.config.autoFold });
      signal.addEventListener('abort', live.stop);
      const view = await live.ready, table = { plan, from, skipped, live, view, keep: () => signal.removeEventListener('abort', live.stop) };
      if (view.status !== 'done') return { last: cur, show: null, table: { ...table, res: null } };
      const next = finishHand(from, plan, view.result!, tableRecord(from, plan, view));
      if (tableShown(plan, view) || next.finish) return { last: next, show: null, table: { ...table, res: view.result } };
      cur = next;
      continue;
    }
    const sol = await compute<RunSolution>({ kind: 'run', game: plan.game, hero: plan.heroPos }, { signal });
    const first = resolveHand(plan, sol);
    const base = { plan, sol, from, skipped, free: null, over: null, act: null, score: null };
    const turn = first.stop ? heroTurn(plan, first, reportAt(sol, first.stop), run.config.autoFold) : null;
    if (first.stop && turn && !turn.fold) {
      const report = reportAt(sol, first.stop);
      const alone = canPlayOut(plan, first, sol);
      // the seats around this shove answer each other for this table (manyCallers.ts); what the villains did so far stays
      const near = alone ? await compute<RunStrategy | null>({ kind: 'runShort', game: plan.game, node: first.stop }, { signal }) : null;
      const ev = report && (alone || (canOvercall(plan, first, report) && realRanges(sol, first, onPost(plan))))
        ? await compute<OvercallEv | null>({ kind: 'overcall', plan, strat: near ?? { push: sol.push, call: sol.call, forced: sol.forced }, turn: first }, { signal }) : null;
      const over = ev && overcallInHeroBb(plan, ev, report!);
      return { last: cur, show: { ...base, turn: first, near, over, free: over ? null : turn.free ?? (alone ? 'stack quá ngắn, lời giải một người call không dùng được ở đây' : null), res: null } };
    }
    const res = (first.stop ? resolveHand(plan, sol, 'fold') : first) as HandResult;
    const next = finishHand(from, plan, res, { auto: true });
    // A hand the hero was in without a decision (all-in on his blind) or the last hand is shown (QA R-4).
    if (heroIn(plan, res) || next.finish) return { last: next, show: { ...base, turn: null, res } };
    cur = next;
  }
}

/** Starts (or reuses) the play-ahead from the committed state `run`. */
function startAhead(run: RunState): NonNullable<typeof ahead> {
  if (ahead && ahead.from === run) return ahead;
  ahead?.ctl.abort();
  const ctl = new AbortController();
  const a: NonNullable<typeof ahead> = { from: run, ctl, p: Promise.resolve(null as unknown as Ahead) };
  a.p = playAhead(run, ctl.signal, (no) => { if (ahead === a && store.get().loading) store.set({ playing: no }); });
  a.p.catch(() => {});
  ahead = a;
  return a;
}

function stopAhead() {
  ahead?.ctl.abort();
  ahead = null;
}

/** Moves on: waits for the play-ahead of the committed run, commits its last state and shows its hand. */
async function advance() {
  const run = store.get().run;
  if (!run || run.finish) return;
  const g = ++gen;
  store.set({ loading: true, err: '', fatal: false, playing: run.no + 1 });
  try {
    const { last, show, table = null } = await startAhead(run).p;
    if (g !== gen) return;
    ahead = null;
    if (show?.res && openSide(show, { auto: true })) { store.set({ loading: false }); return; }
    const [pre] = show?.turn && !show.res ? keptPre(handId(show)) : [];
    if (show?.res && dealtOut(show.plan, show.res)) { store.set({ loading: false, table: null }); void dealOut(run, last, show); return; }
    commit(last);
    store.set({ cur: show, table, loading: false });
    if (pre) answer(pre);
    else if (table && !table.res) playOn(table);
    else if ((show?.res || table) && !last.finish && mounted) startAhead(last); // the next stretch, while the result is read
  } catch (e) {
    if (g !== gen) return;
    ahead = null;
    const err = e as Error & { fatal?: boolean };
    if (err.name === 'AbortError' || !mounted) { store.set({ loading: false }); return; }
    store.set({ loading: false, fatal: !!err.fatal, err: err.fatal ? `Không chia được ván tiếp theo của giải đã lưu (${err.message}).` : workerErrorMessage(err.message, 'Thử lại') });
  }
}

/** The hand on the table goes on to its end; then it is committed and the next one is played ahead. */
function playOn(table: OnTable) {
  const { live, from, plan } = table, mine = () => store.get().table?.live === live;
  table.keep();
  live.watch((view) => { if (mine() && view.status !== 'done') store.set({ table: { ...table, view } }); });
  live.done.then((view) => {
    if (!mine()) return;
    const record = tableRecord(from, plan, view), extra = table.pre?.extra;
    const next = finishHand(from, plan, view.result!, extra ? { ...(extra.auto && view.decisions.length ? {} : extra), table: record.table } : record);
    commit(next);
    dropKept();
    store.set({ table: { ...table, view, res: view.result } });
    if (!next.finish && mounted) startAhead(next);
  }).catch((e) => { if (mine()) store.set({ table: null, err: workerErrorMessage((e as Error).message, 'Thử lại') }); });
}

function commit(next: RunState) {
  store.set({ run: next });
  saveRun(next);
}

/** Nothing to add: he can check, so there is no fold. */
const isFree = (t: HeroStop) => t.stop.action === 'call' && t.toCall <= 1e-9;
/** The button is a call (against a shove, or the SB against a BB all-in on his post), not an all-in. */
const isCall = (t: HeroStop) => t.stop.action === 'call' || t.toCall > 1e-9;

function answer(act: HeroAct) {
  const { cur, run, loading } = store.get();
  if (!cur?.turn || cur.res || cur.dealing || loading || !run || (act === 'over' && !cur.turn.canOver) || (act === 'fold' && isFree(cur.turn))) return;
  const done = answerHand(cur, act);
  if (!done) return;
  if (!done.next) { void askTwice(done.cur, [...(cur.turn.before ?? []), act]); return; }
  if (openSide(done.cur, done.extra)) return;
  if (dealtOut(cur.plan, done.cur.res!)) { void dealOut(run, done.next, done.cur); return; }
  commit(done.next);
  store.set({ cur: done.cur });
  if (!done.next.finish) startAhead(done.next); // played while the user reads the result
}

/** Somebody went all-in over his call: the second question. His first answer is kept, so that a reload does not ask it again. */
async function askTwice(cur: Shown, acts: HeroAct[]) {
  const id = handId(cur), kept = keptPre(id), asked = store.get().cur;
  if (kept.length <= acts.length) keepPre(id, acts);
  store.set({ loading: true, playing: cur.plan.no });
  const next = await gradeTwice(cur).catch(() => ({ ...cur, free: NO_GRADE }));
  if (store.get().cur !== asked) return; // the run was given up
  store.set({ cur: next, loading: false });
  if (kept.length > acts.length) answer(kept[acts.length]);
}
const NO_GRADE = 'chưa có số liệu cho lượt này';
/** The second question with what a call is worth there, or why it has no grade. */
export async function gradeTwice(cur: Shown): Promise<Shown> {
  const { plan, sol, near } = cur, turn = cur.turn!, report = reportAt(sol, turn.stop), strat = near ?? { push: sol.push, call: sol.call, forced: sol.forced };
  const why = report ? overcallSkip(plan, turn, report) : NO_GRADE;
  const real = realRanges(strat, turn, onPost(plan)), ev = report && why === null && real ? await compute<OvercallEv | null>({ kind: 'overcall', plan, strat, turn }) : null;
  const over = ev && overcallInHeroBb(plan, ev, report!);
  return { ...cur, over, free: over ? null : why ?? (real ? NO_GRADE : 'range của lời giải ở đây khác xa người thật') };
}

const handId = (x: Pick<Shown, 'from' | 'plan'>) => `${x.from.rng}.${x.plan.no}`;
/** After a shove he and others, or others while he is all-in, still have chips: the hand goes on from the flop on the table with streets (B-135). */
function openSide(done: Shown, extra: FinishExtra): boolean {
  const { plan, from, skipped, sol } = done, start = done.res && dealtOut(plan, done.res) ? sideStart(plan, sol, done.res) : null;
  if (!start) return false;
  const { open } = from.settings, id = handId(done);
  if (done.act) keepPre(id, done.res!.hero!);
  const live = startLive(id, plan, { openBb: open.openBb, sbLimp: open.sb === 'limpRaise' }, start), table: OnTable = { plan, from, skipped, live, view: live.view!, res: null, keep: () => {}, pre: { cur: done, extra } };
  store.set({ cur: null, table });
  playOn(table);
  return true;
}

/** He is in a showdown: the board comes street by street. */
const dealtOut = (plan: HandPlan, res: HandResult) => res.inHand.length > 1 && res.inHand.includes(plan.heroPos);
/** Ends the pauses of the run-out on screen. */
let hurry: () => void = () => {};
/** Opens the hands and deals the board; then the hand counts. It is saved at once: a reload does not ask the question again. */
async function dealOut(run: RunState, next: RunState, done: Shown) {
  saveRun(next);
  if (!next.finish && mounted) startAhead(next);
  const now = new Promise<void>((ok) => { hurry = ok; });
  for (const n of [0, 3, 4, 5]) {
    const cur: Shown = { ...done, res: null, score: null, dealing: { res: done.res!, n } };
    store.set({ cur });
    await Promise.race([now, new Promise((ok) => { setTimeout(ok, RUNOUT_MS); })]);
    if (store.get().run !== run || store.get().cur !== cur) return; // the run was given up
  }
  store.set({ run: next, cur: done });
}

/** The hand played out after his answer: the state it leaves and the hand with its grade; without `next` he is asked again (`cur.turn`). null: it cannot be graded. */
export function answerHand(cur: Shown, act: HeroAct): { next: RunState; cur: Shown; extra: FinishExtra } | { next: null; cur: Shown } | null {
  const turn = cur.turn!, report = reportAt(cur.sol, turn.stop);
  if (cur.free === null && !report) return null;
  // what earlier callers do against an all-in over the top is a rule of thumb: no grade (realism 4, R-3)
  const over = !!cur.over && act === 'over' && turn.others.length > 0, bounty = !!cur.over && cur.over.diff < 0 && bountyInPlay(cur.plan, turn, cur.from.settings.eventType), unvalued = over || bounty;
  const scored = unvalued ? null : cur.over ? scoreOvercall(cur.from, cur.plan, turn, cur.over, act) : cur.free === null ? scoreRunDecision(cur.from, cur.plan, report!, act) : null;
  const res = resolveHand(cur.plan, cur.sol, [...(turn.before ?? []), act]);
  const extra: FinishExtra = { ...(scored ? { decision: scored.decision } : { free: freeDecision(cur.plan, turn, act) }), ...(cur.first ? { first: cur.first.extra } : {}) };
  const answered: Shown = { ...cur, ...(unvalued ? { over: null, free: over ? 'đã có người call trước, chưa có số liệu cho all-in lại ở đây' : 'nếu chỉ tính chip thì fold, nhưng bạn có thể loại người khác để lấy bounty, và phần đó chưa được tính' } : {}), act, score: scored?.score ?? null };
  if (res.stop) return { next: null, cur: { ...cur, turn: res, over: null, free: null, first: { cur: answered, extra } } };
  return { extra, next: finishHand(cur.from, cur.plan, res, extra), cur: { ...answered, res } };
}

/** Next hand: the answered hand stays on screen (dimmed) until the next one arrives (QA U-4). */
function next() {
  const { cur, table, loading, run } = store.get();
  if (!(cur?.res || table?.res) || loading || !run || run.finish) return;
  void advance();
}

function start(settings: TournamentSettings, config: RunConfig) {
  gen++;
  stopAhead();
  store.get().table?.live.stop();
  commit(startRun(settings, config));
  store.set({ cur: null, table: null, err: '', fatal: false });
  void advance();
}

function abandon() {
  gen++;
  stopAhead();
  store.get().table?.live.stop();
  dropKept();
  saveRun(null);
  store.set({ run: null, cur: null, table: null, loading: false, err: '', fatal: false });
}

const setDraft = (base: RunConfig, patch: Partial<RunConfig>) => {
  const draft = { ...base, ...patch };
  store.set({ draft });
  browserStore.setItem(CONFIG_KEY, JSON.stringify(draft));
};

export function TourneyRun() {
  const settings = useTournamentSettings();
  const openSettings = useOpenSettings();
  const st = store.use();
  const [loaded] = useState(() => loadConfig(settings));
  const draft = st.draft ?? loaded;
  const { run, cur, table } = st;
  const errors = useMemo(() => runConfigErrors(draft, settings), [draft, settings]);
  const preview = useMemo(() => (errors.length ? null : startSettings(settings, draft)), [errors, settings, draft]);

  // Mounted: resume a stored run (or one left by a tab switch) without a hand on screen; unmounted: stop solving.
  useEffect(() => {
    mounted++;
    const s = store.get();
    if (s.run && !s.run.finish && ((!s.cur && !s.table) || s.loading) && !s.err) void advance();
    else if (s.run && (s.cur?.res || s.table?.res) && !s.run.finish) startAhead(s.run);
    return () => {
      mounted--;
      if (!mounted) { gen++; stopAhead(); if (store.get().loading) store.set({ loading: false }); }
    };
  }, []);

  // Keyboard: S = shove, C = call or check, A = all-in (first in or over a shove), F = fold, Space / Enter = next hand.
  const blocked = useSettingsDialogOpen();
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (blockedRef.current || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const s = store.get();
      if (!(s.cur || s.table) || s.loading || e.repeat) return;
      if (s.cur?.res || s.table?.res) {
        if ((e.key === ' ' || e.key === 'Enter') && !isNative(t) && !s.run?.finish) { e.preventDefault(); next(); }
        return;
      }
      if (s.table) {
        const { ask } = s.table.view, c = ask && keyChoice(ask, e.key);
        if (s.table.view.runout && e.key === ' ' && !isNative(t)) { e.preventDefault(); s.table.live.skip(); }
        else if (c !== null) s.table.live.act(c);
        return;
      }
      if (!s.cur) return;
      if (s.cur.dealing) { if (e.key === ' ' && !isNative(t)) { e.preventDefault(); hurry(); } return; }
      const k = e.key.toUpperCase();
      if (k === 'F') answer('fold');
      else if (k === 'C') { if (s.cur.turn && isCall(s.cur.turn)) answer('play'); }
      else if (k === 'S') { if (s.cur.turn && !isCall(s.cur.turn)) answer('play'); }
      else if (k === 'A') answer(s.cur.turn && !isCall(s.cur.turn) ? 'play' : 'over');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      {!run && <TabIntro tab="trainer">
        Chơi cả một giải, từ đầu giải hoặc từ giai đoạn bạn chọn: blind tăng dần, stack thay đổi, người bị loại, đến khi bạn bị loại hoặc vô địch. Mỗi quyết định được chấm
        theo <Term id="ev-loss">EV mất</Term>; cuối giải xem hạng, tiền thưởng và $EV đã mất.
      </TabIntro>}
      <div className="two-col drill">
        <div className="panel">
          <h2 className={run ? 'sr-only' : undefined}>Chơi cả giải</h2>
          {!run && <Setup draft={draft} settings={settings} errors={errors} preview={preview} openSettings={() => openSettings()} />}
          {run?.finish && <Finish run={run} last={cur ?? table} />}
          {run && <RunHeader run={run} cur={cur ?? table} />}
          {table && run && <TableHand t={table} run={run} busy={st.loading} />}
          {cur && run && <HandView s={cur} run={run} busy={st.loading} />}
          {st.loading && <p className="muted small" role="status">{loadingText(run, st.playing)}</p>}
          {st.err && (
            <p className="warn" role="alert">{st.err}{' '}
              {st.fatal ? <button className="link" onClick={abandon}>Bỏ giải này</button> : <button className="link" onClick={() => void advance()}>Thử lại</button>}
            </p>
          )}
        </div>
        <div>{run && <RunSide run={run} />}</div>
      </div>
    </>
  );
}

function loadingText(run: RunState | null, no: number): string {
  if (!run) return 'Đang chuẩn bị…';
  return runMode(run) === 'icm' ? `Đang chơi ván ${no} (ICM: mỗi ván giải vài giây)…` : `Đang chơi ván ${no}…`;
}

function Setup({ draft, settings, errors, preview, openSettings }: {
  draft: RunConfig; settings: TournamentSettings; errors: string[]; preview: TournamentSettings | null; openSettings: () => void;
}) {
  const set = (patch: Partial<RunConfig>) => setDraft(draft, patch);
  const paid = paidCount(settings);
  return (
    <>
      <p className="muted small">
        Bạn ngồi một bàn trong giải, từ điểm bắt đầu đến hết giải. Mỗi ván: chia bài thật, lượt nào của bạn thì bạn tự quyết định; blind tăng theo
        mức, người ở bàn khác cũng bị loại, bàn được cân lại tới bàn cuối.
      </p>
      <p className="small pf-notice">
        Khi bàn còn ít nhất hai stack từ 12.5bb, bạn chơi đủ như bàn thật: limp, raise nhỏ, 3-bet, cỡ cược tự chọn, flop, turn, river. Khi cả bàn ngắn hơn,
        mỗi ván là all-in hoặc fold. <b>Không chấm:</b> pot từ ba người trở lên sau flop, limp trước SB (và các street sau đó). Ở hai trường hợp này, cú call cuối (river hoặc all-in) vẫn được chấm fold hay call theo giá pot, và đối thủ chơi theo quy tắc gần đúng. Pot hai người thì được chấm ở mọi street (gần tiền chấm theo ICM), trừ lượt đầu ở flop khi bạn đi trước người raise, và ở flop cỡ tự nhập, cả all-in khi lời giải không có.
      </p>
      <p className="small pf-settings">
        {fmtInt(settings.fieldSize)} người · {fmtInt(paid)} giải thưởng · {tableLabel(settings.tableSize)} · {anteLabel(settings.ante)} · {EVENT_LABELS[settings.eventType]}{' '}
        <button className="link small tr-link" onClick={openSettings}>Thiết lập giải</button>
      </p>
      {hasBounty(settings.eventType) && <p className="warn small pf-notice">{EVENT_LABELS[settings.eventType]}: chế độ chơi cả giải chưa tính bounty — giải được chơi như freezeout với phần giải thưởng không phải bounty.</p>}
      <div className="tr-run-config">
        <label>Bắt đầu từ{' '}
          <select value={draft.start} onChange={(e) => set({ start: e.target.value as RunConfig['start'] })}>
            {RUN_STARTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>Stack trung bình{' '}
          <select value={draft.avgBb} onChange={(e) => set({ avgBb: +e.target.value })}>
            {RUN_AVG_BB.map((v) => <option key={v} value={v}>{v}bb</option>)}
          </select>
        </label>
        <label>Tốc độ blind{' '}
          <select value={draft.speed} onChange={(e) => set({ speed: e.target.value as RunConfig['speed'] })}>
            {SPEEDS.map((v) => <option key={v} value={v}>{SPEED_TEXT[v]}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>Mô hình EV</legend>
          {RUN_MODELS.map(([v, l]) => (
            <label key={v}><input type="radio" name="tr-model" checked={draft.model === v} onChange={() => set({ model: v })} /> {l}</label>
          ))}
        </fieldset>
        <label><input type="checkbox" checked={draft.autoFold} onChange={(e) => set({ autoFold: e.target.checked })} /> Chơi nhanh: tự fold tay rác (lời giải không bao giờ chơi và chơi thì lỗ rõ)</label>
      </div>
      <p className="muted small">Muốn nhiều ván có raise, call và đánh tới river: chọn Đầu giải với stack trung bình từ 30bb. Stack càng ngắn, càng nhiều ván chỉ có all-in hoặc fold.</p>
      {draft.avgBb >= 15 && <p className="muted small">Máy giải bài ngay trên thiết bị của bạn: mỗi ván preflop mất tới khoảng 10 giây, một flop tới khoảng 20 giây (điện thoại lâu hơn).</p>}
      {preview && (
        <p className="muted small">
          Bắt đầu: còn {fmtInt(preview.playersLeft)} người, stack trung bình {draft.avgBb}bb (bạn cũng {draft.avgBb}bb). Blind đi theo lịch 1,000/2,000,
          1,250/2,500, 1,500/3,000, 2,000/4,000… (mỗi mức tăng 20–33%).{draft.model === 'auto' && ` Chấm theo ICM khi còn ≤ ${Math.floor(ICM_FROM * paid)} người.`}
        </p>
      )}
      <div className="row"><button className="primary dr-start" disabled={errors.length > 0} onClick={() => start(settings, draft)}>Bắt đầu giải</button></div>
      {errors.length > 0 && <ul className="warn small">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </>
  );
}

/** Tournament chips of an amount in big blinds of the first level. */
const chipText = (x: number) => fmtInt(x * START_BB_CHIPS);
const blindText = (bb: number) => `${chipText(bb / 2)}/${chipText(bb)}`;
const anteText = ({ bb, settings: { ante } }: RunState) => (ante.type === 'none' ? '' : `, ante ${chipText(ante.amount * bb)}${ante.type === 'classic' ? ' mỗi người' : ''}`);

/** The state line of the hand on screen (its own numbers, not the next hand's: QA U-1). */
function RunHeader({ run, cur }: { run: RunState; cur: Pick<Shown, 'from' | 'plan'> | null }) {
  if (run.finish) return null;
  const at = cur ? cur.from : run;
  const s = runSummary(at);
  const no = cur ? cur.plan.no : run.no + 1;
  const heroBb = cur ? cur.plan.stacks[cur.plan.heroPos] : s.heroBb;
  return (
    <p className="small dr-summary tr-run-head">
      Ván <b>{no}</b> · Mức {at.level + 1}: blind <b>{blindText(at.bb)}</b>{anteText(at)} · còn <b>{fmtInt(s.left)}</b>/{fmtInt(at.settings.fieldSize)} người
      · {s.paid} trả thưởng · bạn <b>{fmtStack(heroBb)}bb</b> (TB {fmtStack(s.avgBb)}bb) · {runMode(at) === 'icm' ? 'ICM' : 'chipEV'} · sau {s.nextLevelIn} ván lên {blindText(nextBigBlind(at.bb))}
    </p>
  );
}

function TableHand({ t, run, busy }: { t: OnTable; run: RunState; busy: boolean }) {
  return (
    <>
      {!!t.skipped.length && !t.res && <Skipped lines={t.skipped} />}
      <RunTable v={t.view} icm={t.plan.game.mode === 'icm'} act={t.live.act} skip={t.live.skip} busy={busy} next={t.res && !run.finish ? next : null} result={run.log.filter((x) => x.no === t.plan.no).map((x) => x.text).join(' · ')} />
      {t.res && t.pre?.cur.act && <PreAnswer cur={t.pre.cur} extra={t.pre.extra} />}
    </>
  );
}

/** What the grade of a call beside players with chips leaves out. */
const NO_LATER_BETS = 'Điểm này tính như không ai cược thêm sau flop.';
/** His answer to the shove, under the hand that went on after it (`label`: his first of two). */
function PreAnswer({ cur: { score, free, over, act, first }, extra: { decision }, label = 'Trước flop' }: { cur: Shown; extra: FinishExtra; label?: string }) {
  return (
    <>{first && <PreAnswer {...first} label="Lượt đầu" />}
    <p className="small">{first ? 'Lượt sau' : label}: {score && decision
      ? <>bạn {decision.action} <GradeBadge grade={score.grade} />{score.action !== score.best && <>; tốt nhất là <b>{decision.best}</b>, mất {score.lossBb.toFixed(2)}bb</>}
        {over && act !== 'fold' && <>. Ước lượng bằng cách chơi thử: {over.diff >= 0 ? 'lời' : 'lỗ'} khoảng {Math.abs(over.diff).toFixed(1)}bb so với fold{over.equity !== undefined && over.need !== undefined && <>, equity khoảng {Math.round(100 * over.equity)}%, cần khoảng {Math.round(100 * over.need)}%</>}</>}
        {act !== 'fold' && '. '}{act !== 'fold' && NO_LATER_BETS}</>
      : <>không chấm: {free}.</>}</p></>
  );
}

const handled = new WeakSet<Shown>();

/** `extra`: a line under the grade; `act`, `go`: other handlers than the run's (the overcall exercise). */
export function HandView({ s, run, busy, act = answer, go = next, nextLabel = 'Ván tiếp', extra }: {
  s: Shown; run: RunState; busy: boolean; act?: (a: HeroAct) => void; go?: () => void; nextLabel?: string; extra?: ReactNode;
}) {
  const { plan, turn, score } = s, res = s.res ?? s.dealing?.res ?? null, over = !!s.res;
  const node = turn?.stop ?? null;
  const ref = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || handled.has(s)) return;
    handled.add(s);
    if (mayTakeFocus(document.activeElement)) el.focus({ preventScroll: true });
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'nearest' });
  }, [s]);
  // One-column layout: a new turn's buttons, then the result with "Ván tiếp", are above the navigation bar (UX-3 P-3).
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && el.getBoundingClientRect().bottom > visibleBottom() && window.matchMedia('(max-width: 860px)').matches) el.scrollIntoView({ block: 'end' });
  }, [s, turn, res]);
  useEffect(() => { if (over && mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true }); }, [over]);
  const n = plan.stacks.length;
  const hero = plan.heroPos;
  const cls = plan.cls[hero];
  const hand = HAND_CLASSES[cls].label;
  const word = turn && isCall(turn) ? 'call' : 'shove';
  const asking = !!turn && !res;
  const report = node ? reportFor(s.sol.reports, node) : undefined;
  const shown = (p: number) => p !== hero && !!res && res.inHand.length > 1 && res.inHand.includes(p);
  const { blind, ante, live, broke } = useMemo(() => ({ ...posts({ stacks: plan.stacks, ante: plan.game.ante }), broke: onPost(plan) }), [plan]);
  /** What a seat has done so far (before the hero's answer: the turn's callers; after it: the result). */
  const actOf = (p: number): SeatAct => {
    if (res) return res.acts[p];
    if (!node) return null;
    if (turn!.acts) return p > hero && turn!.acts[p] === 'fold' && !turn!.before ? null : turn!.acts[p];
    if (turn!.others.includes(p)) return broke[p] ? 'blind' : 'call';
    if (node.action === 'call' && p === node.opener) return 'shove';
    return p < hero ? 'fold' : null;
  };
  const seatText = (p: number): { cls: string; text: string } => {
    const a = actOf(p);
    if (p === hero && !res) return { cls: '', text: 'bạn' };
    if (a === 'call' || (a === 'shove' && p === n - 2 && broke[n - 1])) return { cls: 'call', text: 'call' };
    if (a === 'shove') return { cls: 'shove', text: a };
    if (a === 'callFold') return { cls: 'fold', text: 'call rồi fold' };
    if (a === 'over') return { cls: 'shove', text: 'all-in lại' };
    if (a === 'blind') return { cls: 'shove', text: 'all-in từ blind' };
    if (a === 'fold') return { cls: 'fold', text: 'fold' };
    if (a === 'walk') return { cls: '', text: res && res.inHand.length === 1 ? 'ăn blind' : 'check' };
    return { cls: '', text: p === hero ? 'bạn' : '' };
  };
  /** Chips in front of a seat: the blind, the shove, or what a caller matches of it. */
  const betOf = (p: number) => {
    const paid = res ? res.paid : turn?.paid;
    if (paid && res?.shover !== null) return paid[p];
    const a = actOf(p), from = node?.action === 'call' ? live[node.opener] : 0;
    return a === 'shove' ? live[p] : a === 'call' || a === 'callFold' ? Math.max(blind[p], Math.min(live[p], from)) : blind[p];
  };
  const one = (x: number) => Math.round(10 * x) / 10;
  const antes = ante.reduce((a, x) => a + x, 0);
  const onTable = one(res?.paid ? antes + contested(res.paid) : antes + plan.stacks.reduce((a, _, p) => a + betOf(p), 0));
  const callers = turn ? turn.others.filter((p) => actOf(p) === 'call') : [];
  const blindsIn = turn ? turn.others.filter((p) => broke[p]) : [];
  const decision: RunDecision | undefined = score ? run.decisions[run.decisions.length - 1] : undefined;
  const mine = turn?.paid?.[hero] ?? blind[hero];
  /** Calling leaves him chips behind and someone else can be in with chips too: at a real table they would play on for a side pot. */
  const checksDown = !!turn && node!.action === 'call' && live[hero] > mine + turn.toCall + 1e-9
    && plan.stacks.some((_, p) => (callers.includes(p) || (p > hero && !turn.before)) && !broke[p] && live[p] > mine + turn.toCall + 1e-9);
  /** After the shove two players or more still have chips: at a real table they play on for the side pot (BACKLOG B-135). */
  const shover = node ? (node.action === 'call' ? node.opener : hero) : -1;
  const sidePot = !!res?.paid && shover >= 0 && res.inHand.filter((p) => live[p] > res.paid![p] + 1e-9).length > 1;
  const SIDE = `Ở bàn thật, ${sidePot && live[hero] > live[shover] + 1e-9 ? 'bạn và những' : 'những'} người còn chip vẫn cược tiếp cho side pot. Bài tập này không có phần đó nên mở hết board.`;
  const promptId = `tr-prompt-${plan.no}`;
  const need = turn && callPrice(turn);
  /** His equity against everyone in, and what the call needs (ICM included). */
  const odds = s.over?.equity !== undefined && s.over.need !== undefined ? { have: Math.round(100 * s.over.equity), need: Math.round(100 * s.over.need) } : null;
  const price = need === null ? null : Math.round(100 * need);
  /** ICM asks for more than the chip price while a third player is left. */
  const icmMore = runMode(s.from) === 'icm' && plan.left > 2;
  /** Seats after him that can still come in: their calls are in `odds`, which then differs from the price on the prompt. */
  const later = !!s.over && !turn!.before && plan.stacks.some((_, p) => p > hero && !broke[p]);
  const softened = !s.over && !!score && score.grade !== gradeOf(score.lossBb, score.freqChosen);
  const note = !turn || !node || s.free !== null || s.over ? null : node.action === 'open' ? (isCall(turn) ? null : pushFoldNote(plan.stacks, node))
    : playersBehind(plan.stacks, node) ? 'Lời giải coi như những người sau bạn fold hết.' : null;
  const actions: { act: HeroAct; label: string; key: string }[] = !turn ? [] : [
    ...(isFree(turn) ? [] : [{ act: 'fold' as const, label: 'Fold', key: 'F' }]),
    { act: 'play', label: word === 'shove' ? `All-in ${fmtStack(plan.stacks[hero])}bb` : isFree(turn) ? 'Check' : `Call ${fmtStack(turn.toCall)}bb`, key: word === 'shove' ? 'A' : 'C' },
    ...(turn.canOver ? [{ act: 'over' as const, label: `All-in lại ${fmtStack(plan.stacks[hero])}bb`, key: 'A' }] : []),
  ];
  return (
    <div className={`dr-spot ov-spot${busy ? ' pfd-busy' : ''}`} ref={ref} tabIndex={-1} role="group" aria-label={`Ván ${plan.no}`} aria-describedby={promptId} aria-busy={busy}>
      <SeatOval
        label={`Bàn ${tableLabel(n)}`} hero={hero} pot={onTable} antes={antes} potLabel={over ? 'Pot đã chia' : res ? 'Pot' : undefined} board={res && res.inHand.length > 1 && !run.finish ? plan.board.slice(0, s.dealing?.n ?? 5) : undefined}
        seats={plan.labels.map((label, p) => {
          const t = seatText(p), inHand = t.cls !== 'fold';
          return { label, stack: one(over && res ? res.final[p] : live[p] - betOf(p)), act: t.text, say: inHand && !!t.text && (over || t.cls !== 'shove'), inHand, allIn: !over && (t.cls === 'shove' || (t.cls === 'call' && live[p] - betOf(p) < 0.05)), bet: res ? 0 : one(betOf(p)), cards: shown(p) ? plan.cards[p] : null };
        })}
      ><Card c={plan.cards[hero][0]} /><Card c={plan.cards[hero][1]} /></SeatOval>
      {!!s.skipped.length && !res && <Skipped lines={s.skipped} />}
      <p className="dr-prompt" id={promptId}>
        {!turn ? (res && heroIn(plan, res) ? (broke[hero] ? 'Blind và ante đã lấy hết stack của bạn: bạn all-in, không còn lượt quyết định.'
          : 'Blind của bạn đã đủ để theo all-in, không còn ai để raise: bạn vào showdown mà không có lượt quyết định.') : `Bạn ở ${plan.labels[hero]}.`)
          : !asking ? `Bạn ở ${plan.labels[hero]}.`
            : <>
              {blindsIn.length > 0 && `${blindsIn.map((p) => plan.labels[p]).join(', ')} đã all-in từ blind. `}
              {node!.action === 'open' ? (hero === 0 ? `Bạn nói đầu tiên ở ${plan.labels[hero]}.` : `Fold tới bạn ở ${plan.labels[hero]}.`)
                : `${plan.labels[node!.opener]} shove ${fmtStack(plan.stacks[node!.opener])}bb${(turn.line ?? []).filter((x) => x.seat !== node!.opener && x.act !== 'fold').map(({ seat, act: a }) => `, ${seat === hero ? 'bạn' : plan.labels[seat]} ${a === 'over' ? `all-in lại ${fmtStack(plan.stacks[seat])}bb` : a === 'callFold' ? 'fold' : 'call'}`).join('')}. ${turn.before ? 'Lại tới lượt bạn ở' : 'Bạn ở'} ${plan.labels[hero]}.`}
              {' '}Pot <b>{fmtStack(turn.potAll)}bb</b>{turn.potAll - turn.pot > 0.05 && ` (${hero < plan.stacks.length - 1 && !turn.before ? 'lúc này bạn tranh được' : 'bạn thắng được tối đa'} ${fmtStack(turn.pot)}bb)`}{turn.toCall > 0 && <>, cần thêm <b>{fmtStack(turn.toCall)}bb</b> để call (cần khoảng {price}% equity nếu chỉ tính chip{icmMore && ', ICM đòi cao hơn'})</>}.
            </>}
      </p>
      {turn && !res && (
        <div className="row dr-actions tr-actions">
          {actions.map(({ act: x, label, key }) => <button key={x} disabled={busy} onClick={() => act(x)} className={x === 'fold' ? 'dr-act-fold' : 'dr-play'}>{label} <span className="kbd">({key})</span></button>)}
        </div>
      )}
      {note && <p className="small muted dr-note">{note}</p>}
      {asking && s.over && turn!.canOver && turn!.others.length > 0 && <p className="small muted">All-in lại ở đây không được chấm: chưa có số liệu cho việc người đã call sẽ làm gì.</p>}
      {asking && turn!.smaller && <p className="small muted">Bàn thật còn raise nhỏ hơn all-in, ở đây chưa có.</p>}
      {asking && s.over && bountyInPlay(plan, turn!, run.settings.eventType) && <p className="small muted">Bounty chưa được tính. Khi chip nói fold mà bạn có thể ăn bounty, câu này không chấm.</p>}
      {asking && checksDown && <p className="small muted">{act === answer ? `Sau khi ${isFree(turn!) ? 'check' : 'call'}, nếu còn người khác có chip thì ván đánh tiếp cho side pot.` : `Sau khi ${isFree(turn!) ? 'check' : 'call'}, bài mở hết tới river: bài tập này không có cược thêm ở side pot.`}</p>}
      {turn && s.free !== null && <p className="small muted" role={res ? 'status' : undefined}>Lượt này không chấm: {s.free}.</p>}
      {score && decision && (
        <div className="dr-feedback">
          <div className="dr-verdict" role="status">
            <GradeBadge grade={score.grade} />
            <p className="dr-grade-line">
            {score.action === score.best ? (s.act === 'over' ? <>Vào tiền với {hand} là đúng.</> : <>{decision.action} là lựa chọn tốt nhất với {hand}.</>)
              : <>Bạn {decision.action}; tốt nhất là <b>{decision.best}</b> — EV mất {score.lossBb.toFixed(2)}bb{score.lossShare !== null && <> ({fmtBuyIns(decision.lossBuyIns!)} buy-in)</>}.</>}
            </p>
          </div>
          <p className="small muted">
            {s.over ? `Ước lượng: chơi thử hàng nghìn lần với range ${node!.action === 'open' ? 'call của những người sau bạn' : 'của những người đã vào pot'}, ${word} ${s.over.diff >= 0 ? 'lời' : 'lỗ'} khoảng ${score.stakeBb.toFixed(1)}bb so với fold. Range người call sau chỉ là quy tắc gần đúng, nên lệch dưới 0.3bb coi như ngang nhau.`
              : `Solver ${word} ${hand} ở đây ${Math.round(100 * (report?.freq[cls] ?? 0))}% số lần.`}
            {odds ? ` Equity của ${hand} khoảng ${odds.have}%; call cần khoảng ${odds.need}%${icmMore ? ` (nếu chỉ tính chip${later ? ' và không ai call thêm' : ''}: ${price}%, phần chênh là ICM${later ? ' và người sau bạn' : ''})` : later ? `, đã tính cả người sau bạn có thể call hoặc all-in lại (chưa tính họ: ${price}%)` : ''}.`
              : price !== null && ` Giá call: cần khoảng ${price}% equity nếu chỉ tính chip${icmMore ? '; ICM đòi cao hơn' : ''}.`}
            {softened && ' Lời giải coi như người sau bạn luôn fold, nên fold được chấm nhẹ đi một bậc.'}
            {checksDown && act === answer && ` ${NO_LATER_BETS}`}
            {s.act === 'over' && ' Điểm chỉ so vào tiền với fold, chưa so call với all-in lại.'}
            {word === 'call' && hasBounty(run.settings.eventType) && ' Chưa tính bounty: giải thật call rộng hơn khi bạn loại được đối thủ.'}
          </p>
          {extra}
        </div>
      )}
      {over && s.first && <PreAnswer {...s.first} label="Lượt đầu" />}
      {res && !run.finish && ( // after the last hand the result box above has them
        <>
          {s.dealing ? <RunOut why={`Pot ${fmtStack(res.pots.reduce((a, x) => a + x.amount, 0))}bb. ${sidePot ? SIDE : 'Đã all-in, không còn lượt cược.'}`} skip={hurry} /> : <p className="small tr-result" role={score ? undefined : 'status'}>{run.log.filter((x) => x.no === plan.no).map((x) => x.text).join(' · ')}</p>}
        </>
      )}
      {over && sidePot && <p className="small muted">{SIDE}</p>}
      {over && !run.finish && <div className="row dr-next"><button className="primary" ref={nextRef} disabled={busy} onClick={go}>{nextLabel} <span className="kbd">(Space)</span></button></div>}
    </div>
  );
}

/** What happened since the last hand he saw: walks and automatic folds are played without him, milestones are always named. */
function Skipped({ lines }: { lines: RunLogLine[] }) {
  const hands = lines.filter((x, i) => !i || lines[i - 1].no !== x.no); // the first line of a hand is the hand itself
  return (
    <p className="small muted">
      {hands.length <= 2 ? hands.map((x) => `Ván ${x.no}: ${x.text}. `) : `Ván ${hands[0].no}–${hands[hands.length - 1].no}: không có lượt nào cần bạn quyết định. `}
      {lines.filter((x) => x.mark).map((x) => <b key={x.text}>{x.text}. </b>)}
    </p>
  );
}

/** Scored hands from which the accuracy means something. */
const MIN_ACCURACY_N = 10;

/** The turns without a score: what he did, and for a call the price against his equity (realism review 2, R-3). */
function FreeHands({ run }: { run: RunState }) {
  const xs = run.freeHands ?? [];
  if (!xs.length) return null;
  const pc = (x: number | null) => (x === null ? '—' : `${Math.round(100 * x)}%`);
  return (
    <details className="dr-grading" open={!!run.finish && xs.length <= 5}>
      <summary className="small">Lượt không chấm ({run.free ?? xs.length})</summary>
      <div className="scroll-x">
        <table className="icm-table small tr-decisions">
          <thead><tr><th>Ván</th><th>Tình huống</th><th>Tay</th><th>Bạn</th><th className="numc">Giá call</th></tr></thead>
          <tbody>
            {xs.slice(-12).reverse().map((d, i) => (
              <tr key={i}>
                <td>{d.no}</td><td>{d.pos} {fmtStack(d.stackBb)}bb · {d.title}</td><td>{d.hand}</td><td>{d.action}</td>
                <td className="numc">{pc(d.need)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Giá call: equity cần có nếu chỉ tính chip; gần tiền và ở bàn cuối, ICM đòi cao hơn.</p>
    </details>
  );
}

/** Who shares his place: players of his table with the same stack, and players of other tables (hand for hand). */
const tiedWith = (all: number, here: number): string => [here && `${fmtInt(here)} người cùng bàn có stack bằng bạn`, all > here && `${fmtInt(all - here)} người ở bàn khác`].filter(Boolean).join(' và ');

function Finish({ run, last }: { run: RunState; last: Pick<Shown, 'plan' | 'res'> | null }) {
  const f = run.finish!;
  const s = runSummary(run);
  const stats = drillStats(run.decisions);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const settings = useTournamentSettings();
  const bounty = hasBounty(run.settings.eventType);
  // The current settings may have changed since the run started (startRun throws on an invalid config).
  const restartErrors = useMemo(() => runConfigErrors(run.config, settings), [run.config, settings]);
  return (
    <div className="dr-feedback tr-finish" role="status" tabIndex={-1} ref={ref}>
      <p className="tr-finish-title"><b>{f.won ? 'Vô địch!' : f.seat ? `Có vé (còn ${f.place} người, ai cũng có vé)` : `Bị loại ở hạng ${fmtInt(f.place)}/${fmtInt(run.settings.fieldSize)}`}</b>{f.tied && f.tied > 0 && <> (đồng hạng với {tiedWith(f.tied, f.tiedHere ?? 0)}, bị loại cùng ván{f.prize > 0 && '; chia đều giải của các hạng đó'})</>}
        {' '}— nhận {f.prize > 0 ? `${fmtBb(Math.round(f.prize * 100) / 100)} buy-in${bounty ? ' (không gồm bounty)' : ''}` : 'không có tiền thưởng'} sau {run.no} ván.</p>
      {last?.res && last.res.inHand.length > 1 && (
        <>
          <div className="tr-board" aria-label="Board ván cuối">{last.plan.board.map((c) => <Card key={c} c={c} />)}</div>
          <p className="small">{run.log.filter((x) => x.no === last.plan.no).map((x) => x.text).join(' · ')}</p>
        </>
      )}
      <p className="small">
        Bạn tự quyết định {run.decisions.length + (run.free ?? 0)} lượt, trong đó {run.decisions.length} lượt được chấm ({stats.n >= MIN_ACCURACY_N ? `accuracy ${fmtFloor(stats.accuracy)}/100` : 'chưa đủ lượt để tính accuracy'}); EV mất {stats.lossBb.toFixed(2)}bb
        {stats.icmN > 0 && stats.icmN < stats.n && ' (gộp bb chipEV và bb tương đương ICM)'}{s.lossBuyIns > 0 && <> · {fmtBuyIns(s.lossBuyIns)} buy-in $EV ở các ván ICM</>}.
        Hạng cuối cùng phụ thuộc nhiều vào may rủi; EV mất mới đo cách bạn chơi.
      </p>
      <div className="row">
        <button className="primary" disabled={restartErrors.length > 0} onClick={() => start(settings, run.config)}>Chơi lại cùng thiết lập</button>
        <button onClick={abandon}>Đổi thiết lập</button>
      </div>
      {restartErrors.length > 0 && <ul className="warn small">{restartErrors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </div>
  );
}

function RunSide({ run }: { run: RunState }) {
  const stats = useMemo(() => drillStats(run.decisions), [run.decisions]);
  const s = runSummary(run);
  return (
    <div className="panel">
      <h3>Giải này</h3>
      <StatsLine s={stats} buyIns={s.lossBuyIns} minN={MIN_ACCURACY_N} />
      <p className="muted small">
        Bạn quyết định {run.decisions.length + (run.free ?? 0)} lượt, {run.decisions.length} lượt được chấm. {run.auto} ván không có quyết định (cả bàn fold tới BB,
        all-in từ blind{run.config.autoFold ? ', tay rác tự fold' : ''}). Stack của bạn đầu mỗi mức: {run.trail.map((x) => fmtStack(x)).join(' → ')}bb.
      </p>
      {run.decisions.length > 0 && (
        <table className="icm-table small dr-worst tr-decisions">
          <thead><tr><th>Ván</th><th>Tình huống</th><th>Tay</th><th>Bạn / tốt nhất</th><th>Bậc</th><th className="numc">EV mất</th></tr></thead>
          <tbody>
            {run.decisions.slice(-12).reverse().map((d, i) => (
              <tr key={i}>
                <td>{d.no}</td><td>{d.pos} {fmtStack(d.stackBb)}bb · {d.title}</td><td>{d.hand}</td><td>{d.action === d.best ? d.action : `${d.action} / ${d.best}`}</td>
                <td><GradeBadge grade={d.grade} /></td>
                <td className="numc">{d.ev_loss_bb.toFixed(2)}bb{d.lossBuyIns !== null && d.lossBuyIns > 0 ? <span className="muted"> · {fmtBuyIns(d.lossBuyIns)} BI</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <FreeHands run={run} />
      <h3>Diễn biến</h3>
      <ul className="small tr-log">
        {run.log.slice(-12).reverse().map((x, i) => <li key={run.log.length - i} className={x.hero ? 'tr-log-hero' : undefined}><span className="muted">Ván {x.no}:</span> {x.text}</li>)}
      </ul>
      {!run.finish && <p className="row"><button className="tr-quit" onClick={() => { if (window.confirm('Bỏ giải đang chơi? Kết quả giải này sẽ mất.')) abandon(); }}>Bỏ giải này</button></p>}
      <details className="dr-grading">
        <summary className="small">Cách chấm điểm và giới hạn mô hình</summary>
        <p className="muted small">
          Mỗi quyết định chấm như drill push/fold: EV mất = EV hành động tốt nhất − EV hành động bạn chọn (bb; ICM: bb theo giá trị chip của bạn, kèm
          $EV mất tính bằng buy-in). {GRADE_LABELS.correct} &lt; {GRADE_LIMITS.correct}bb hoặc tay hỗn hợp, {GRADE_LABELS.inaccuracy} &lt; {GRADE_LIMITS.inaccuracy}bb, {GRADE_LABELS.mistake} &lt; {GRADE_LIMITS.mistake}bb, còn lại {GRADE_LABELS.blunder}.
        </p>
        <p className="muted small">
          Đây là mô phỏng xấp xỉ, không phải GTO chính xác. Bàn có hai stack từ 12.5bb: preflop giải theo stack từng người (tối đa ba người vào pot, gần tiền có ICM);
          đối thủ open theo lời giải stack đều gần nhất; sau flop hai người được giải với ít cỡ cược (gần tiền theo ICM, xa tiền theo chip); pot từ ba người trở lên đối thủ chơi theo quy tắc gần đúng, kể cả khi bạn đã fold.
        </p>
        <p className="muted small">
          Bàn ngắn hơn: chỉ có shove hoặc fold, đối thủ chơi cân bằng push/fold. Lời giải tính tối đa một người call. Dưới khoảng 6bb cách tính đó cho range quá rộng, nên range của đối thủ (và của stack lớn ngồi trước những stack như vậy) được thu về mức của lời giải cho phép nhiều người call (mẫu: stack đều, chipEV), và lượt của bạn được chấm bằng cách chơi thử với range đó. Sau shove, ai trong pot còn chip thì đánh tiếp flop, turn, river cho side pot. Khi đã có người vào pot trước bạn, điểm là ước lượng: chơi thử hàng nghìn lần với range của những người đó,
          giới hạn điểm rộng gấp đôi. Đối thủ phía sau một shove và một call chỉ vào thêm với tay đủ mạnh cho pot nhiều người (theo ICM: AA, KK, QQ, AK), hoặc khi giá rất rẻ. Chưa tính bounty. Người ở bàn khác là một nhóm (số người + tổng chip), bị loại theo tỉ lệ ước lượng từ chính bàn
          push/fold; sát vùng tiền, người bị loại cùng ván ở các bàn khác nhau tính đồng hạng (hand for hand); blind đi theo ghế BB (không có dead button). Số ván mỗi mức ít dần khi stack trung bình dày lên.
        </p>
      </details>
    </div>
  );
}
