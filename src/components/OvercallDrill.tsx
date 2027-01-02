// Exercise "Gặp shove và call" (lib/overcallDrill.ts): one decision per hand, on the table and with the grades of the tournament run
// (TourneyRun.tsx HandView). The next hand is prepared while he reads the result.
import { useEffect, useRef } from 'react';
import { logSkipped } from './decisionLog';
import { isNative, TEXT_ENTRY } from './keys';
import { moduleStore } from './moduleStore';
import { answerHand, gradeTwice, HandView, Shown } from './TourneyRun';
import { leaveStep, planBar } from './trainerView';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { compute } from '../lib/compute';
import { drillRecord, drillStageOf, isGood } from '../lib/drill';
import { Countdown, decisionMs, elapsed, setRunning, startCountdown } from '../lib/drillTimebank';
import type { OvercallEv } from '../lib/overcall';
import { dealOvercall, overcallErrors, overcallHand, overcallStarts, overcallTable, redoOf, redoPlan } from '../lib/overcallDrill';
import { isObject } from '../lib/num';
import { browserStore, readJson } from '../lib/settingsStorage';
import { EVENT_LABELS, hasBounty, tableLabel, TournamentSettings } from '../lib/tournament';
import {
  canOvercall, defaultRunConfig, HeroAct, onPost, overcallInHeroBb, overcallRanges, reportFor, resolveHand, RUN_STARTS, RunConfig, RunStart, RunState,
} from '../lib/tourneyRun';
import { newId } from '../lib/uuid';
import type { RunSolution } from '../lib/worker';
import { workerErrorMessage } from '../lib/workerError';

/** `seed`, `start`: its table, kept with the answer so that it can be dealt again. `card`: it is such a hand, a mistake under review. `ms`: the time of his first answer, once a second question came. */
interface Hand { cur: Shown; run: RunState; seed: number; start: RunStart; card?: string; ms?: number }
/** A mistake of this exercise to play again. */
export type OvercallReplay = NonNullable<ReturnType<typeof redoPlan>> & { card: string };
interface Tally { n: number; good: number; lost: number }
const TALLY_KEY = 'gto.overcallDrill', NO_TALLY: Tally = { n: 0, good: 0, lost: 0 };
/** Tables tried for one hand before he is told that this stage has none. */
const TABLES = 12;
/** Hands tried at a table for the answer wanted. */
const HANDS = 6;
const NO_HAND = 'Chưa chia được ván phù hợp ở giai đoạn này. Hãy thử lại hoặc chọn giai đoạn khác.';

function loadTally(): Tally {
  const x = readJson(TALLY_KEY);
  return isObject(x) && [x.n, x.good, x.lost].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) ? { n: x.n as number, good: x.good as number, lost: x.lost as number } : NO_TALLY;
}

const store = moduleStore({ start: 'nearBubble' as RunStart, hand: null as Hand | null, busy: false, err: '', saveErr: '', today: NO_TALLY, all: loadTally(), drill: '', dealtOn: '', note: '' });
/** Time taken for the question on the screen; it also tells two answers to one hand apart (leaks.ts rowKey). */
let clock: Countdown = startCountdown(Infinity, 0);
/** One session per page load in the history. */
const session = newId();
const configOf = (s: TournamentSettings, start: RunStart): RunConfig => ({ ...defaultRunConfig(s), start });

/** The stage picked, or the first one these settings have. */
const startOf = (s: TournamentSettings, picked: RunStart): RunStart => { const xs = overcallStarts(s); return xs.includes(picked) ? picked : xs[0]; };

async function makeHand(settings: TournamentSettings, start: RunStart, signal: AbortSignal): Promise<Hand> {
  const config = configOf(settings, start);
  for (let i = 0; i < TABLES; i++) {
    const table = overcallTable(settings, config, Math.random), n = table.plan.stacks.length;
    if (n < 3) continue;
    const sol = await compute<RunSolution>({ kind: 'run', game: table.plan.game, hero: n - 1 }, { signal });
    const dealt = dealOvercall(table, sol, Math.random);
    if (!dealt) continue;
    const { from, turn } = dealt, hero = dealt.plan.heroPos;
    const mine = hero === n - 1 ? sol : await compute<RunSolution>({ kind: 'run', game: table.plan.game, hero }, { signal }), report = reportFor(mine.reports, turn.stop);
    if (!report || !canOvercall(dealt.plan, turn, report)) continue;
    // about half of the answers are a call, as far as the table has such hands: else "always fold" would be a good strategy here
    // the folds come first from hands that would call one all-in: that is what the exercise teaches
    const wantCall = Math.random() < 0.5;
    let best: Hand | null = null;
    for (let k = 0; k < HANDS; k++) {
      const plan = overcallHand(dealt.plan, report, wantCall || k < HANDS - 2, Math.random);
      const ev = plan && await compute<OvercallEv | null>({ kind: 'overcall', plan, strat: { push: mine.push, call: mine.call, forced: mine.forced }, turn }, { signal });
      if (!plan || !ev) break;
      best = { run: from, seed: table.seed, start, cur: { plan, sol: mine, turn, from, free: null, over: overcallInHeroBb(plan, ev, report), skipped: [], act: null, score: null, res: null } };
      if (ev.diff > 0 === wantCall) break;
    }
    if (best) return best;
  }
  throw new Error(NO_HAND);
}

/** Mistakes still to be played again, before new hands are dealt. */
let again: OvercallReplay[] = [];
/** The same hand as then: the same player shoves and calls before him. null: the solution no longer leads there. */
async function makeAgain({ from, plan, seed, start, card }: OvercallReplay, signal: AbortSignal): Promise<Hand | null> {
  const sol = await compute<RunSolution>({ kind: 'run', game: plan.game, hero: plan.heroPos }, { signal }), turn = resolveHand(plan, sol), report = turn.stop && reportFor(sol.reports, turn.stop);
  if (!turn.stop || turn.stop.action !== 'call' || !report || !canOvercall(plan, turn, report)) return null;
  const ev = await compute<OvercallEv | null>({ kind: 'overcall', plan, strat: { push: sol.push, call: sol.call, forced: sol.forced }, turn }, { signal });
  return ev && { run: from, seed, start, card, cur: { plan, sol, turn, from, free: null, over: overcallInHeroBb(plan, ev, report), skipped: [], act: null, score: null, res: null } };
}
async function nextHand(settings: TournamentSettings, start: RunStart, signal: AbortSignal): Promise<Hand> {
  for (let x = again[0]; x; x = again[0]) {
    const hand = await makeAgain(x, signal);
    if (hand) return hand;
    again = again.slice(1);
    logSkipped(x.card);
  }
  return makeHand(settings, start, signal);
}

/** The hand being prepared. Another stage or other settings drop it. */
let ahead: { key: string; ctl: AbortController; p: Promise<Hand> } | null = null;
function prepare(settings: TournamentSettings): Promise<Hand> {
  const start = startOf(settings, store.get().start), key = JSON.stringify([start, settings]);
  if (ahead?.key === key) return ahead.p;
  ahead?.ctl.abort();
  const ctl = new AbortController(), p = nextHand(settings, start, ctl.signal);
  p.catch(() => {});
  ahead = { key, ctl, p };
  return p;
}
function drop() { ahead?.ctl.abort(); ahead = null; gen++; }

let gen = 0;
async function deal(settings: TournamentSettings) {
  const g = ++gen;
  store.set({ busy: true, err: '', note: '', dealtOn: JSON.stringify(settings) });
  try {
    const hand = await prepare(settings);
    if (g !== gen) return;
    ahead = null;
    clock = startCountdown(Infinity, performance.now(), !document.hidden);
    store.set({ hand, busy: false, start: hand.start });
  } catch (e) {
    if (g !== gen) return;
    ahead = null;
    const { message } = e as Error;
    store.set({ busy: false, err: message === NO_HAND ? NO_HAND : workerErrorMessage(message, 'Thử lại') });
  }
}

/** Another stage or other settings: the hand on the table goes, it was dealt for the old ones. A review ends: its hands wait in the plan. */
function change(start: RunStart, why: string) {
  drop();
  const review = again.length > 0 || !!store.get().hand?.card;
  if (review) leaveStep();
  again = [];
  store.set({ start, hand: null, busy: false, err: '', note: review ? `Đã dừng ôn vì bạn đổi ${why}. Các tay chưa ôn vẫn nằm trong Kế hoạch luyện.` : '' });
}

/** The plan's leak drill (tag `drill`): the exercise at the stage where the leak costs most, when these settings have it. */
export function startPlanned(drill: string, start: RunStart, settings: TournamentSettings) {
  drop();
  again = [];
  store.set({ drill, hand: null, busy: false, err: '', start });
  void deal(settings);
}

/** Plays these mistakes again, then goes on with new hands. */
export function startReview(items: OvercallReplay[], settings: TournamentSettings) {
  drop();
  again = items;
  store.set({ drill: '', hand: null, busy: false, err: '', start: items[0].start });
  void deal(settings);
}

/** The graded decision goes to the history of the push/fold drill, marked as one behind a call. */
function save({ plan, turn, score }: Shown, { seed, start, card }: Hand, ms: number, uid: string | undefined) {
  if (!score) return;
  const { drill } = store.get(), { settings, game, cls, heroPos } = plan;
  const record = drillRecord({ settings, game, stage: drillStageOf(settings.stage) }, turn!.stop, cls[heroPos], score, session, new Date(), {
    level: null, others: turn!.others, ms, redo: redoOf(seed, start, plan), replay: !!card, ...(drill && !card && planBar.get().step ? { drill } : {}),
  });
  // its module brings the push/fold drill along: loaded with the first answer
  import('./drillSave').then((m) => m.saveRecord(record, uid, (saveErr) => store.set({ saveErr })), () => store.set({ saveErr: 'Không lưu được kết quả: hãy tải lại trang.' }));
}

function answer(act: HeroAct, settings: TournamentSettings, uid: string | undefined) {
  const { hand, busy, today, all } = store.get();
  if (!hand || hand.cur.res || busy || (act === 'over' && !hand.cur.turn!.canOver)) return;
  const done = answerHand(hand.cur, act);
  if (!done) return;
  const ms = decisionMs(elapsed(clock, performance.now()));
  if (!done.next) { // somebody went all-in over his call
    store.set({ busy: true });
    void gradeTwice(done.cur).catch(() => ({ ...done.cur, free: 'chưa có số liệu cho lượt này' })).then((cur) => { if (store.get().hand === hand) store.set({ hand: { ...hand, cur, ms }, busy: false }); });
    return;
  }
  // the exercise is about the first answer, behind a shove and a call
  const first = done.cur.first?.cur ?? done.cur, { score } = first, add = (t: Tally): Tally => (score && !hand.card ? { n: t.n + 1, good: t.good + +isGood(score.grade), lost: t.lost + score.lossBb } : t);
  const next = add(all);
  browserStore.setItem(TALLY_KEY, JSON.stringify(next));
  // one hand, not a tournament: it goes on also when he is out
  store.set({ hand: { ...hand, cur: done.cur, run: { ...done.next, finish: null } }, today: add(today), all: next });
  save(first, hand, hand.ms ?? ms, uid);
  if (hand.card) again = again.filter((x) => x.card !== hand.card);
  void prepare(settings);
}

const tallyText = ({ n, good, lost }: Tally) => `${good}/${n} câu đúng, trung bình mất ${(lost / n).toFixed(2)}bb mỗi câu`;

export function OvercallDrill({ uid }: { uid: string | undefined }) {
  const settings = useTournamentSettings(), openSettings = useOpenSettings(), blocked = useSettingsDialogOpen();
  const { start: picked, hand, busy, err, saveErr, today, all, dealtOn, note } = store.use();
  const starts = overcallStarts(settings), start = startOf(settings, picked);
  const errors = overcallErrors(settings, configOf(settings, start));
  useEffect(() => () => { drop(); store.set({ busy: false }); }, []);
  // other settings: what was dealt on the old ones would stand under a header that says another tournament
  const dealt = !!hand || busy, stale = dealt && dealtOn !== JSON.stringify(settings);
  useEffect(() => { if (stale) change(start, 'thiết lập giải'); }, [stale, start]);
  useEffect(() => {
    const onHide = () => { clock = setRunning(clock, !document.hidden, performance.now()); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);
  const now = useRef({ settings, blocked, uid });
  now.current = { settings, blocked, uid };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null, { hand: h, busy: b } = store.get();
      if (now.current.blocked || e.ctrlKey || e.metaKey || e.altKey || e.repeat || !h || b || t?.closest?.(TEXT_ENTRY)) return;
      if (h.cur.res) {
        if ((e.key === ' ' || e.key === 'Enter') && !isNative(t)) { e.preventDefault(); void deal(now.current.settings); }
        return;
      }
      const act = ({ F: 'fold', C: 'play', A: 'over' } as const)[e.key.toUpperCase()];
      if (act) answer(act, now.current.settings, now.current.uid);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const ranges = hand && overcallRanges(hand.cur.sol, (hand.cur.first?.cur ?? hand.cur).turn!, onPost(hand.cur.plan)), labels = hand?.cur.plan.labels;
  return (
    <div className="two-col drill">
      <div className="panel">
        <h2>Gặp shove và call</h2>
        {hand?.card ? <p className="muted small">Ôn lại đúng ván bạn từng sai, cùng bài và cùng stack. Không tính vào mục Kết quả.</p>
          : <p className="muted small">Trước bạn đã có người all-in và có người call. Pot to hơn nhưng bạn phải thắng nhiều người hơn: nhiều tay đủ để call một người all-in thì ở đây lại phải fold.</p>}
        <div className="tr-run-config">
          <label>Giai đoạn{' '}
            <select value={start} disabled={busy && !!hand} onChange={(e) => change(e.target.value as RunStart, 'giai đoạn')}>
              {RUN_STARTS.filter(([x]) => starts.includes(x)).map(([x, label]) => <option key={x} value={x}>{label}</option>)}
            </select>
          </label>
          <span className="muted small">
            {EVENT_LABELS[settings.eventType]}, {tableLabel(settings.tableSize)}, stack trung bình 10bb.{' '}
            <button className="link" onClick={() => openSettings()}>Đổi thiết lập giải</button>
          </span>
        </div>
        {errors.length > 0 && <p className="warn small" role="alert">{errors[0]}</p>}
        {!hand && !busy && <div className="row"><button className="primary" disabled={errors.length > 0} onClick={() => void deal(settings)}>Bắt đầu luyện</button></div>}
        {note && <p className="small" role="status">{note}</p>}
        {hand && (
          <HandView
            s={hand.cur} run={hand.run} busy={busy} act={(a) => answer(a, settings, uid)} go={() => void deal(settings)} nextLabel="Câu tiếp"
            extra={ranges && labels && (
              <p className="small muted">
                {labels[hand.cur.turn!.stop.opener]} all-in với khoảng {Math.round(ranges.shove)}% số tay{ranges.caller !== null && ranges.call !== null && `, ${labels[ranges.caller]} call với khoảng ${Math.round(ranges.call)}%`}.
              </p>
            )}
          />
        )}
        {hand?.card && hand.cur.res && !(hand.cur.first?.cur ?? hand.cur).score && <p className="small">Lượt này không được chấm, nên tay này vẫn còn trong Kế hoạch luyện.</p>}
        {busy && <p className="muted small" role="status">Đang chia một ván có shove và call…</p>}
        {err && <p className="warn" role="alert">{err} <button className="link" onClick={() => void deal(settings)}>Thử lại</button></p>}
      </div>
      <div>
        <div className="panel">
          <h3>Kết quả</h3>
          <p>{today.n ? `Lần này: ${tallyText(today)}.` : hand?.card ? 'Ván ôn lại không tính ở đây. Câu mới sẽ được tính.' : 'Chưa có câu nào được chấm.'}</p>
          {all.n > today.n && <p className="muted small">Từ trước tới nay trên máy này: {tallyText(all)}.</p>}
          {saveErr && <p className="warn small" role="alert">{saveErr}</p>}
          <p className="muted small">
            Tay bài được chọn để khoảng một nửa số câu nên call, không theo tần suất ở bàn thật. Các câu được chấm vào {uid ? 'lịch sử của tài khoản' : 'lịch sử trên máy này'} và được tính trong Kế hoạch luyện. Câu sai (mất từ 0.3bb) vào mục «Ôn lại tay từng sai»: kế hoạch sẽ chia lại đúng ván đó. Nếu bạn mất nhiều EV, kế hoạch xếp thêm cả bài này.
            {settings.eventType === 'satellite' && ' Satellite chỉ có giai đoạn giữa giải: gần lúc có vé, gần như không ai call.'}
          </p>
        </div>
      </div>
    </div>
  );
}
