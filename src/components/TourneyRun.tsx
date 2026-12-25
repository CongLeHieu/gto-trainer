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
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GradeBadge } from './GradeBadge';
import { Card } from './Card';
import { StatsLine } from './DrillStatsLine';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { moduleStore } from './moduleStore';
import { TabIntro } from './TabIntro';
import { Term } from './Term';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import './tourneyRun.css';
import { compute } from '../lib/compute';
import { drillStats, DrillScore, GRADE_LABELS, GRADE_LIMITS, playWord } from '../lib/drill';
import { fmtBb } from '../lib/format';
import { HAND_CLASSES } from '../lib/hands';
import { browserStore } from '../lib/settingsStorage';
import type { StudyNode } from '../lib/study';
import { anteLabel, EVENT_LABELS, hasBounty, paidCount, SPEEDS, tableLabel, TournamentSettings } from '../lib/tournament';
import {
  BLIND_STEP, dealPlan, defaultRunConfig, finishHand, fmtStack, HandPlan, HeroAct, heroTurn, ICM_FROM, parseRun, Resolution, reportFor, resolveHand, RUN_AVG_BB,
  RUN_MODELS, RUN_STARTS, RunConfig, runConfigErrors, RunDecision, runMode, RunState, runSummary, scoreRunDecision, SPEED_TEXT, startRun, startSettings,
} from '../lib/tourneyRun';
import type { RunSolution } from '../lib/worker';
import { workerErrorMessage } from '../lib/workerError';

type Done = Extract<Resolution, { shover: number | null }>;

/** A hand on screen: `node` = the hero's decision (null: none, e.g. a forced all-in); `from` = the state it was dealt from. */
interface Shown {
  plan: HandPlan;
  sol: RunSolution;
  node: StudyNode | null;
  from: RunState;
  /** The model played for the hero (why), when it did. */
  auto: string | null;
  /** After the answer / the auto play: the score (asked hands) and the result. */
  score: DrillScore | null;
  res: Done | null;
}

/** What a play-ahead ends with: the last state to commit and the hand to show (null: the run ended without one). */
interface Ahead { last: RunState; show: Shown | null }

const RUN_KEY = 'gto.tourneyRun';
const CONFIG_KEY = 'gto.tourneyRunConfig';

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

const isHeroIn = (plan: HandPlan, res: Done) => res.shover === plan.heroPos || res.caller === plan.heroPos;

/** Plays from `run` up to the next hand the user must see (or the end), committing nothing. */
async function playAhead(run: RunState, signal: AbortSignal, onHand?: (no: number) => void): Promise<Ahead> {
  let cur = run;
  for (;;) {
    if (cur.finish) return { last: cur, show: null };
    const from = structuredClone(cur);
    let plan: HandPlan;
    try { plan = dealPlan(from); } catch (e) { throw Object.assign(new Error((e as Error).message), { fatal: true }); }
    onHand?.(plan.no);
    const sol = await compute<RunSolution>({ kind: 'run', game: plan.game, hero: plan.heroPos }, { signal });
    const first = resolveHand(plan, sol);
    const base = { plan, sol, from, auto: null, score: null };
    if (!first.stop) {
      const next = finishHand(from, plan, first, { auto: true });
      // A hand the hero was in without a decision (forced all-in) or the last hand is shown (QA R-4).
      if (isHeroIn(plan, first) || next.finish) return { last: next, show: { ...base, node: null, res: first } };
      cur = next;
      continue;
    }
    const turn = heroTurn(plan, first.stop, reportFor(sol.reports, first.stop), run.config.autoFold);
    if (turn.ask) return { last: cur, show: { ...base, node: first.stop, res: null } };
    const res = resolveHand(plan, sol, turn.act) as Done;
    const next = finishHand(from, plan, res, { auto: true });
    if (isHeroIn(plan, res) || next.finish) return { last: next, show: { ...base, node: first.stop, auto: turn.why, res } };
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
    const { last, show } = await startAhead(run).p;
    if (g !== gen) return;
    ahead = null;
    commit(last);
    store.set({ cur: show, loading: false });
    if (show?.res && !last.finish && mounted) startAhead(last); // the next stretch, while the result is read
  } catch (e) {
    if (g !== gen) return;
    ahead = null;
    const err = e as Error & { fatal?: boolean };
    if (err.name === 'AbortError' || !mounted) { store.set({ loading: false }); return; }
    store.set({ loading: false, fatal: !!err.fatal, err: err.fatal ? `Không chia được ván tiếp theo của giải đã lưu (${err.message}).` : workerErrorMessage(err.message, 'Thử lại') });
  }
}

function commit(next: RunState) {
  store.set({ run: next });
  saveRun(next);
}

function answer(act: HeroAct) {
  const { cur, run, loading } = store.get();
  if (!cur || !cur.node || cur.res || cur.auto || loading || !run) return;
  const report = reportFor(cur.sol.reports, cur.node);
  if (!report) return;
  const { score, decision } = scoreRunDecision(cur.from, cur.plan, report, act);
  const res = resolveHand(cur.plan, cur.sol, act) as Done;
  const next = finishHand(cur.from, cur.plan, res, { decision });
  commit(next);
  store.set({ cur: { ...cur, score, res } });
  if (!next.finish) startAhead(next); // played while the user reads the result
}

/** Next hand: the answered hand stays on screen (dimmed) until the next one arrives (QA U-4). */
function next() {
  const { cur, loading, run } = store.get();
  if (!cur?.res || loading || !run || run.finish) return;
  void advance();
}

function start(settings: TournamentSettings, config: RunConfig) {
  gen++;
  stopAhead();
  commit(startRun(settings, config));
  store.set({ cur: null, err: '', fatal: false });
  void advance();
}

function abandon() {
  gen++;
  stopAhead();
  saveRun(null);
  store.set({ run: null, cur: null, loading: false, err: '', fatal: false });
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
  const { run, cur } = st;
  const errors = useMemo(() => runConfigErrors(draft, settings), [draft, settings]);
  const preview = useMemo(() => (errors.length ? null : startSettings(settings, draft)), [errors, settings, draft]);

  // Mounted: resume a stored run (or one left by a tab switch) without a hand on screen; unmounted: stop solving.
  useEffect(() => {
    mounted++;
    const s = store.get();
    if (s.run && !s.run.finish && (!s.cur || s.loading) && !s.err) void advance();
    else if (s.run && s.cur?.res && !s.run.finish) startAhead(s.run);
    return () => {
      mounted--;
      if (!mounted) { gen++; stopAhead(); if (store.get().loading) store.set({ loading: false }); }
    };
  }, []);

  // Keyboard: S / C = shove or call, F = fold, Space / Enter = next hand.
  const blocked = useSettingsDialogOpen();
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (blockedRef.current || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const s = store.get();
      if (!s.cur || s.loading || e.repeat) return;
      if (s.cur.res) {
        if ((e.key === ' ' || e.key === 'Enter') && !isNative(t) && !s.run?.finish) { e.preventDefault(); next(); }
        return;
      }
      const k = e.key.toUpperCase();
      if (k === 'F') answer('fold');
      else if (k === 'S' || k === 'C') answer('play');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <TabIntro tab="trainer">
        Chơi cả một giải ở giai đoạn stack ngắn: blind tăng dần, stack thay đổi, người bị loại, đến khi bạn bị loại hoặc vô địch. Mỗi quyết định được chấm
        theo <Term id="ev-loss">EV mất</Term>; cuối giải xem hạng, tiền thưởng và $EV đã mất.
      </TabIntro>
      <div className="two-col drill">
        <div className="panel">
          <h2>Chơi cả giải — push/fold</h2>
          {!run && <Setup draft={draft} settings={settings} errors={errors} preview={preview} openSettings={() => openSettings()} />}
          {run?.finish && <Finish run={run} />}
          {run && <RunHeader run={run} cur={cur} />}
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
        Bạn ngồi một bàn trong giải, từ điểm bắt đầu đến hết giải. Mỗi ván: chia bài thật, đối thủ chơi theo lời giải push/fold, bạn shove / call / fold
        khi tới lượt; blind tăng theo mức, người ở bàn khác cũng bị loại, bàn được cân lại tới bàn cuối.
      </p>
      <p className="small pf-settings">
        {settings.fieldSize} người · {paid} giải thưởng · {tableLabel(settings.tableSize)} · {anteLabel(settings.ante)} · {EVENT_LABELS[settings.eventType]}{' '}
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
        <label><input type="checkbox" checked={draft.autoFold} onChange={(e) => set({ autoFold: e.target.checked })} /> Tự fold tay rác (solver không chơi, fold hơn ≥ 1bb)</label>
      </div>
      {preview && (
        <p className="muted small">
          Bắt đầu: còn {preview.playersLeft} người, stack trung bình {draft.avgBb}bb (bạn cũng {draft.avgBb}bb). Mỗi mức blind tăng ×{BLIND_STEP}, và nhiều hơn
          nếu cần để stack trung bình không vượt {draft.avgBb}bb.{draft.model === 'auto' && ` Chấm theo ICM khi còn ≤ ${Math.floor(ICM_FROM * paid)} người.`}
        </p>
      )}
      <div className="row"><button className="primary dr-start" disabled={errors.length > 0} onClick={() => start(settings, draft)}>Bắt đầu giải</button></div>
      {errors.length > 0 && <ul className="warn small">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </>
  );
}

/** The state line of the hand on screen (its own numbers, not the next hand's: QA U-1). */
function RunHeader({ run, cur }: { run: RunState; cur: Shown | null }) {
  if (run.finish) return null;
  const at = cur ? cur.from : run;
  const s = runSummary(at);
  const no = cur ? cur.plan.no : run.no + 1;
  const heroBb = cur ? cur.plan.stacks[cur.plan.heroPos] : s.heroBb;
  return (
    <p className="small dr-summary tr-run-head">
      Ván <b>{no}</b> · Mức {at.level + 1}{at.level > 0 && ` (blind ×${fmtBb(Math.round(at.bb * 100) / 100)} mức đầu)`} · còn <b>{s.left}</b>/{at.settings.fieldSize} người
      · {s.paid} trả thưởng · bạn <b>{fmtStack(heroBb)}bb</b> (TB {fmtStack(s.avgBb)}bb) · {runMode(at) === 'icm' ? 'ICM' : 'chipEV'} · lên blind sau {s.nextLevelIn} ván
    </p>
  );
}

const handled = new WeakSet<Shown>();

function HandView({ s, run, busy }: { s: Shown; run: RunState; busy: boolean }) {
  const { plan, node, score, res } = s;
  const ref = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || handled.has(s)) return;
    handled.add(s);
    if (mayTakeFocus(document.activeElement)) el.focus({ preventScroll: true });
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'nearest' });
  }, [s]);
  useEffect(() => { if (res && mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true }); }, [res]);
  const n = plan.stacks.length;
  const hero = plan.heroPos;
  const cls = plan.cls[hero];
  const hand = HAND_CLASSES[cls].label;
  const word = node ? playWord(node.action) : 'shove';
  const asking = !!node && !s.auto && !res;
  const asked = !!node && !s.auto;
  const shown = (p: number) => p !== hero && !!res && res.caller !== null && (p === res.shover || p === res.caller);
  const seatText = (p: number): { cls: string; text: string } => {
    const a = res ? res.acts[p] : !node ? null : p < (node.action === 'open' ? hero : node.opener) ? 'fold'
      : node.action === 'call' && p === node.opener ? 'shove' : node.action === 'call' && p > node.opener && p < hero ? 'fold' : null;
    if (p === hero && !res) return { cls: '', text: 'bạn' };
    if (a === 'shove' || a === 'call') return { cls: 'shove', text: a };
    if (a === 'fold') return { cls: 'fold', text: 'fold' };
    if (a === 'walk') return { cls: '', text: 'ăn blind' };
    return { cls: '', text: p === hero ? 'bạn' : '' };
  };
  const decision: RunDecision | undefined = score ? run.decisions[run.decisions.length - 1] : undefined;
  const promptId = `tr-prompt-${plan.no}`;
  const heroPlayed = res && (res.shover === hero || res.caller === hero);
  return (
    <div className={`dr-spot${busy ? ' pfd-busy' : ''}`} ref={ref} tabIndex={-1} role="group" aria-label={`Ván ${plan.no}`} aria-describedby={promptId} aria-busy={busy}>
      <div className="dr-table" role="group" aria-label={`Bàn ${tableLabel(n)}`}>
        {plan.labels.map((l, p) => {
          const t = seatText(p);
          return (
            <div key={l} className={`dr-seat${t.cls ? ` dr-${t.cls}` : ''}${p === hero ? ' dr-hero' : ''}`}>
              <b>{l}</b><span>{fmtStack(plan.stacks[p])}bb</span>
              {shown(p) && <span className="tr-mini">{plan.cards[p].map((c) => <Card key={c} c={c} />)}</span>}
              <span className="dr-act">{t.text}</span>
            </div>
          );
        })}
      </div>
      <p className="dr-prompt" id={promptId}>
        {asking ? (node!.action === 'open' ? `Fold tới bạn ở ${plan.labels[hero]}. Shove hay fold?` : `${plan.labels[node!.opener]} shove ${fmtStack(plan.stacks[node!.opener])}bb. Call hay fold?`)
          : s.auto ? `Tay này mô hình chơi thay bạn: ${heroPlayed ? word : 'fold'} (${s.auto}) — không chấm điểm.`
            : !node && res ? 'Bạn không có quyết định ở tay này (all-in bắt buộc bằng blind).' : `Bạn ở ${plan.labels[hero]}.`}
      </p>
      <div className="hand"><Card c={plan.cards[hero][0]} /><Card c={plan.cards[hero][1]} /></div>
      {asked && (
        <div className="row dr-actions">
          {(['play', 'fold'] as const).map((x) => (
            <button key={x} disabled={!!res || busy} onClick={() => answer(x)} aria-pressed={score ? score.action === x : undefined}
              className={(x === 'play' ? `dr-play dr-play-${word}` : 'dr-act-fold') + (score && score.action === x ? ` dr-chosen dr-g-${score.grade}` : '')}>
              {x === 'play' ? (word === 'shove' ? 'Shove' : 'Call') : 'Fold'} <span className="kbd">({x === 'play' ? (word === 'shove' ? 'S' : 'C') : 'F'})</span>
              {score && score.best === x && <span className="dr-best"> ✓ tốt nhất</span>}
            </button>
          ))}
        </div>
      )}
      {score && decision && (
        <div className={`dr-feedback dr-g-${score.grade}`}>
          <p role="status">
            <GradeBadge grade={score.grade} />{' '}
            {score.action === score.best ? <>{decision.action} là lựa chọn tốt nhất với {hand}.</>
              : <>Bạn {decision.action}; tốt nhất là <b>{decision.best}</b> — EV mất {score.lossBb.toFixed(2)}bb{score.lossShare !== null && <> ({decision.lossBuyIns!.toFixed(3)} buy-in)</>}.</>}
          </p>
          <p className="small muted">Solver {word} {hand} ở đây {Math.round(100 * (reportFor(s.sol.reports, node!)?.freq[cls] ?? 0))}% số lần.</p>
        </div>
      )}
      {res && (
        <>
          {res.caller !== null && <div className="tr-board" aria-label="Board">{plan.board.map((c) => <Card key={c} c={c} />)}</div>}
          <p className="small tr-result" role={score ? undefined : 'status'}>{run.log.filter((x) => x.no === plan.no).map((x) => x.text).join(' · ')}</p>
        </>
      )}
      {res && !run.finish && <div className="row"><button className="primary" ref={nextRef} disabled={busy} onClick={next}>Ván tiếp <span className="kbd">(Space)</span></button></div>}
    </div>
  );
}

function Finish({ run }: { run: RunState }) {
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
      <p className="tr-finish-title"><b>{f.won ? 'Vô địch!' : f.seat ? `Có vé (còn ${f.place} người, ai cũng có vé)` : `Bị loại ở hạng ${f.place}/${run.settings.fieldSize}`}</b>
        {' '}— nhận {f.prize > 0 ? `${fmtBb(Math.round(f.prize * 100) / 100)} buy-in${bounty ? ' (không gồm bounty)' : ''}` : 'không có tiền thưởng'} sau {run.no} ván.</p>
      <p className="small">
        Bạn tự quyết định {run.decisions.length} tay (accuracy {stats.n ? stats.accuracy.toFixed(1) : '—'}/100); EV mất {stats.lossBb.toFixed(2)}bb
        {stats.icmN > 0 && stats.icmN < stats.n && ' (gộp bb chipEV và bb tương đương ICM)'}{s.lossBuyIns > 0 && <> · {s.lossBuyIns.toFixed(3)} buy-in $EV ở các ván ICM</>}.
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
      <StatsLine s={stats} buyIns={s.lossBuyIns} />
      <p className="muted small">
        Bạn quyết định {run.decisions.length}/{run.decisions.length + run.auto} tay có việc phải làm (còn lại: tay rác tự fold, tay không tới lượt, tay mô hình chơi
        thay). Stack của bạn đầu mỗi mức: {run.trail.map((x) => fmtStack(x)).join(' → ')}bb.
      </p>
      {run.decisions.length > 0 && (
        <table className="icm-table small dr-worst tr-decisions">
          <thead><tr><th>Ván</th><th>Tình huống</th><th>Tay</th><th>Bạn / tốt nhất</th><th>Bậc</th><th className="numc">EV mất</th></tr></thead>
          <tbody>
            {run.decisions.slice(-12).reverse().map((d) => (
              <tr key={d.no}>
                <td>{d.no}</td><td>{d.pos} {fmtStack(d.stackBb)}bb · {d.title}</td><td>{d.hand}</td><td>{d.action === d.best ? d.action : `${d.action} / ${d.best}`}</td>
                <td><GradeBadge grade={d.grade} /></td>
                <td className="numc">{d.ev_loss_bb.toFixed(2)}bb{d.lossBuyIns !== null && d.lossBuyIns > 0 ? <span className="muted"> · {d.lossBuyIns.toFixed(3)} BI</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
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
          Đây là mô phỏng xấp xỉ, không phải GTO chính xác: chỉ có shove hoặc fold, kể cả khi stack sâu (đối thủ sâu cũng chỉ shove / fold; tay của bạn ngoài
          vùng push/fold và tình huống hiếm được mô hình chơi thay, không chấm); đối thủ chơi đúng cân bằng push/fold; tối đa một người call; chưa tính
          bounty. Người ở bàn khác là một nhóm (số người + tổng chip), bị loại theo tỉ lệ ước lượng từ chính bàn push/fold; không có hand-for-hand ở bubble;
          blind đi theo ghế BB (không có dead button). Blind tăng ×{BLIND_STEP} mỗi mức (tính theo số ván ở bàn bạn) và tăng thêm khi cần để stack trung
          bình không vượt mức lúc bắt đầu.
        </p>
      </details>
    </div>
  );
}
