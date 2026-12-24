// Tournament run mode (T-7, docs/TRAINER.md §7): the hero plays a whole short-stack tournament, hand after hand, with
// rising blinds, changing stacks, busts and table balancing, to a finishing place and its prize. Own lazy chunk
// (TrainerTab). Maths in lib/tourneyRun.ts; every hand is solved by the worker's 'run' request (the table's push/fold
// strategies + the hero's node reports). The run lives in a module store (it survives tab switches) and in
// localStorage after every hand (it survives reloads; the next hand is dealt from the stored seed, so a reload deals
// the same cards). The next hand is solved while the user reads the result.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import './tourneyRun.css';
import { Card } from './Card';
import { StatsLine } from './DrillStatsLine';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { moduleStore } from './moduleStore';
import { TabIntro } from './TabIntro';
import { Term } from './Term';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { compute } from '../lib/compute';
import { drillStats, DrillScore, GRADE_LABELS, GRADE_LIMITS, playWord } from '../lib/drill';
import { fmtBb } from '../lib/format';
import { HAND_CLASSES } from '../lib/hands';
import { browserStore } from '../lib/settingsStorage';
import type { StudyNode } from '../lib/study';
import { anteLabel, EVENT_LABELS, hasBounty, paidCount, SPEEDS, tableLabel, TournamentSettings } from '../lib/tournament';
import {
  BLIND_STEP, dealPlan, defaultRunConfig, finishHand, HandPlan, HeroAct, heroTurn, parseRun, Resolution, reportFor, resolveHand, RUN_AVG_BB, RUN_MODELS,
  RUN_STARTS, RunConfig, runConfigErrors, RunDecision, runMode, RunState, runSummary, scoreRunDecision, fmtStack, SPEED_TEXT, startRun, startSettings, ICM_FROM,
} from '../lib/tourneyRun';
import type { RunSolution } from '../lib/worker';
import { workerErrorMessage } from '../lib/workerError';

type Done = Extract<Resolution, { shover: number | null }>;

/** A hand on screen: the plan, its solve; `node` = the hero's decision (null: no decision, shown as a result only). */
interface Shown {
  plan: HandPlan;
  sol: RunSolution;
  node: StudyNode | null;
  /** The state the hand was dealt from (its rng advanced past the deal): finishHand's input. */
  from: RunState;
  /** The model played for the hero (why), when it did. */
  auto: string | null;
  /** After the answer / the auto play: the score (asked hands), the result and the new run state. */
  score: DrillScore | null;
  res: Done | null;
}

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
  err: '',
});

/** Generation of the running loop: work of an older run / loop is dropped. */
let gen = 0;
/** The next hand prepared in the background: the state it was dealt from (by its hand number) and its solve. */
let pre: { run: RunState; from: RunState; plan: HandPlan; sol: Promise<RunSolution> } | null = null;

/** The next hand of `run` (dealt from a copy whose rng moves past the deal) and its solve; reused for the same run object. */
function prepare(run: RunState): NonNullable<typeof pre> {
  if (pre && pre.run === run) return pre;
  const from = structuredClone(run);
  const plan = dealPlan(from);
  const sol = compute<RunSolution>({ kind: 'run', game: plan.game, hero: plan.heroPos });
  sol.catch(() => {});
  pre = { run, from, plan, sol };
  return pre;
}

/** The hand's own text for the hero when nothing was asked. */
const isHeroIn = (plan: HandPlan, res: Done) => res.shover === plan.heroPos || res.caller === plan.heroPos;

/**
 * Plays hands until the hero has a decision, a hand the hero played (by the model) to show, or the end. Hands without
 * the hero (folds, walks, folded out) go straight to the log.
 */
async function advance() {
  const g = ++gen;
  store.set({ loading: true, err: '' });
  try {
    for (;;) {
      const run = store.get().run;
      if (!run || run.finish) { store.set({ loading: false }); return; }
      const p = prepare(run);
      const sol = await p.sol;
      if (g !== gen) return;
      pre = null;
      const first = resolveHand(p.plan, sol);
      if (!first.stop) {
        const next = finishHand(p.from, p.plan, first, { auto: true });
        commit(next);
        continue;
      }
      const turn = heroTurn(p.plan, first.stop, reportFor(sol.reports, first.stop), run.config.autoFold);
      if (turn.ask) {
        store.set({ cur: { plan: p.plan, sol, node: first.stop, from: p.from, auto: null, score: null, res: null }, loading: false });
        return;
      }
      const res = resolveHand(p.plan, sol, turn.act) as Done;
      const next = finishHand(p.from, p.plan, res, { auto: true });
      commit(next);
      if (isHeroIn(p.plan, res) || next.finish) {
        store.set({ cur: { plan: p.plan, sol, node: first.stop, from: p.from, auto: turn.why, score: null, res }, loading: false });
        if (!next.finish) prepare(next);
        return;
      }
    }
  } catch (e) {
    if (g !== gen) return;
    pre = null;
    store.set({ loading: false, err: workerErrorMessage((e as Error).message, 'Thử lại') });
  }
}

function commit(next: RunState) {
  store.set({ run: next });
  saveRun(next);
}

function answer(act: HeroAct) {
  const { cur, run, loading } = store.get();
  if (!cur || !cur.node || cur.res || loading || !run) return;
  const report = reportFor(cur.sol.reports, cur.node);
  if (!report) return;
  const { score, decision } = scoreRunDecision(cur.from, cur.plan, report, act);
  const res = resolveHand(cur.plan, cur.sol, act) as Done;
  const next = finishHand(cur.from, cur.plan, res, { decision });
  commit(next);
  store.set({ cur: { ...cur, score, res } });
  if (!next.finish) prepare(next); // solved while the user reads the result
}

function start(settings: TournamentSettings, config: RunConfig) {
  gen++;
  pre = null;
  const run = startRun(settings, config);
  commit(run);
  store.set({ cur: null });
  void advance();
}

function abandon() {
  gen++;
  pre = null;
  saveRun(null);
  store.set({ run: null, cur: null, loading: false, err: '' });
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
  const draft = st.draft ?? loadConfig(settings);
  const { run, cur } = st;
  const errors = useMemo(() => runConfigErrors(draft, settings), [draft, settings]);
  const preview = useMemo(() => (errors.length ? null : startSettings(settings, draft)), [errors, settings, draft]);

  // Resume a stored run (or a run left by a tab switch) without a hand on screen.
  useEffect(() => {
    const s = store.get();
    if (s.run && !s.run.finish && !s.cur && !s.loading && !s.err) void advance();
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
      const native = isNative(t);
      if (!s.cur || s.loading || e.repeat) return;
      if (s.cur.res) {
        if ((e.key === ' ' || e.key === 'Enter') && !native && !s.run?.finish) { e.preventDefault(); next(); }
        return;
      }
      if (!s.cur.node) return;
      const k = e.key.toUpperCase();
      if (k === 'F') answer('fold');
      else if (k === 'S' || k === 'C' || k === 'A') answer('play');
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
          {!run && (
            <Setup draft={draft} settings={settings} errors={errors} preview={preview} openSettings={() => openSettings()} />
          )}
          {run && <RunHeader run={run} />}
          {cur && run && <HandView s={cur} run={run} busy={st.loading} />}
          {st.loading && <p className="muted small" role="status">{loadingText(run)}</p>}
          {st.err && <p className="warn" role="alert">{st.err} <button className="link" onClick={() => void advance()}>Thử lại</button></p>}
          {run?.finish && <Finish run={run} />}
          {run && (
            <p className="row">
              {run.finish
                ? <button className="primary" onClick={() => abandon()}>Giải mới</button>
                : <button onClick={() => { if (window.confirm('Bỏ giải đang chơi? Kết quả giải này sẽ mất.')) abandon(); }}>Bỏ giải này</button>}
            </p>
          )}
        </div>
        <div>{run && <RunSide run={run} />}</div>
      </div>
    </>
  );
}

function next() {
  store.set({ cur: null });
  void advance();
}

function loadingText(run: RunState | null): string {
  if (!run) return 'Đang chuẩn bị…';
  return runMode(run) === 'icm' ? `Đang chơi ván ${run.no + 1} (ICM: mỗi ván giải vài giây)…` : `Đang chơi ván ${run.no + 1}…`;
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
        {settings.fieldSize.toLocaleString('vi-VN')} người · {paid} giải thưởng · {tableLabel(settings.tableSize)} · {anteLabel(settings.ante)} · {EVENT_LABELS[settings.eventType]}{' '}
        <button className="link small" onClick={openSettings}>Thiết lập giải</button>
      </p>
      {hasBounty(settings.eventType) && <p className="warn small pf-notice">{EVENT_LABELS[settings.eventType]}: chế độ chơi cả giải chưa tính bounty — giải được chơi như freezeout với phần giải thưởng không phải bounty.</p>}
      <div className="tr-run-config">
        <label className="small">Bắt đầu từ{' '}
          <select value={draft.start} onChange={(e) => set({ start: e.target.value as RunConfig['start'] })}>
            {RUN_STARTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="small">Stack trung bình lúc bắt đầu{' '}
          <select value={draft.avgBb} onChange={(e) => set({ avgBb: +e.target.value })}>
            {RUN_AVG_BB.map((v) => <option key={v} value={v}>{v}bb</option>)}
          </select>
        </label>
        <label className="small">Tốc độ blind{' '}
          <select value={draft.speed} onChange={(e) => set({ speed: e.target.value as RunConfig['speed'] })}>
            {SPEEDS.map((v) => <option key={v} value={v}>{SPEED_TEXT[v]}</option>)}
          </select>
        </label>
        <fieldset>
          <legend className="small">Mô hình EV</legend>
          {RUN_MODELS.map(([v, l]) => (
            <label key={v} className="small"><input type="radio" name="tr-model" checked={draft.model === v} onChange={() => set({ model: v })} /> {l}</label>
          ))}
        </fieldset>
        <label className="small"><input type="checkbox" checked={draft.autoFold} onChange={(e) => set({ autoFold: e.target.checked })} /> Tự fold tay rõ ràng (solver không bao giờ chơi, fold hơn ≥ 1bb)</label>
      </div>
      {preview && (
        <p className="muted small">
          Bắt đầu: còn {preview.playersLeft.toLocaleString('vi-VN')} người, stack trung bình {draft.avgBb}bb, bạn có {draft.avgBb}bb. Blind tăng ×{BLIND_STEP} mỗi mức.
          {draft.model === 'auto' && ` ICM từ khi còn ≤ ${Math.floor(ICM_FROM * paid)} người.`}
        </p>
      )}
      <div className="row"><button className="primary dr-start" disabled={errors.length > 0} onClick={() => start(settings, draft)}>Bắt đầu giải</button></div>
      {errors.length > 0 && <ul className="warn small">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
    </>
  );
}

function RunHeader({ run }: { run: RunState }) {
  const s = runSummary(run);
  return (
    <p className="small dr-summary tr-run-head" aria-live="polite">
      Ván {run.no + (run.finish ? 0 : 1)} · Mức {run.level + 1} (blind ×{fmtBb(run.bb)} so với đầu) · Còn <b>{s.left.toLocaleString('vi-VN')}</b>/{run.settings.fieldSize.toLocaleString('vi-VN')} người
      · {s.paid} trả thưởng{!run.finish && <> · Bạn <b>{fmtStack(s.heroBb)}bb</b> (TB {fmtStack(s.avgBb)}bb) · {runMode(run) === 'icm' ? 'ICM' : 'chipEV'} · lên blind sau {s.nextLevelIn} ván</>}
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
    const { top } = el.getBoundingClientRect();
    if (top < 0) el.scrollIntoView({ block: 'nearest' });
  }, [s]);
  useEffect(() => { if (res && mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true }); }, [res]);
  const n = plan.stacks.length;
  const hero = plan.heroPos;
  const cls = plan.cls[hero];
  const hand = HAND_CLASSES[cls].label;
  const word = node ? playWord(node.action) : 'shove';
  const asked = !!node && !s.auto;
  const shown = (p: number) => p === hero || (res && res.caller !== null && (p === res.shover || p === res.caller));
  const seatText = (p: number): { cls: string; text: string } => {
    const a = res ? res.acts[p] : node && p < (node.action === 'open' ? hero : node.opener) ? 'fold' : node && node.action === 'call' && p === node.opener ? 'shove' : node && p > node.opener && p < hero ? 'fold' : null;
    if (p === hero && !res) return { cls: 'hero', text: 'bạn' };
    if (a === 'shove' || a === 'call') return { cls: 'shove', text: a };
    if (a === 'fold') return { cls: 'fold', text: 'fold' };
    if (a === 'walk') return { cls: '', text: 'ăn blind' };
    return { cls: p === hero ? 'hero' : '', text: p === hero ? 'bạn' : '' };
  };
  const decision: RunDecision | undefined = score ? run.decisions[run.decisions.length - 1] : undefined;
  return (
    <div className={`dr-spot${busy ? ' pfd-busy' : ''}`} ref={ref} tabIndex={-1} role="group" aria-label={`Ván ${plan.no}`}>
      <p className="small muted">Ván {plan.no} · {tableLabel(n)} · {plan.game.mode === 'icm' ? 'ICM' : 'chipEV'}</p>
      <div className="dr-table" role="group" aria-label="Bàn">
        {plan.labels.map((l, p) => {
          const t = seatText(p);
          return (
            <div key={l} className={`dr-seat${t.cls ? ` dr-${t.cls}` : ''}${p === hero ? ' dr-hero' : ''}`}>
              <b>{l}{p === hero ? ' (bạn)' : ''}</b><span>{fmtStack(plan.stacks[p])}bb</span>
              {res && shown(p) && p !== hero && <span className="tr-cards">{cardText(plan.cards[p])}</span>}
              <span className="dr-act">{t.text}</span>
            </div>
          );
        })}
      </div>
      {node && <p className="dr-prompt">{node.action === 'open' ? `Fold tới bạn ở ${plan.labels[hero]}. Shove hay fold?` : `${plan.labels[node.opener]} shove ${fmtStack(plan.stacks[node.opener])}bb. Call hay fold?`}</p>}
      <div className="hand"><Card c={plan.cards[hero][0]} /><Card c={plan.cards[hero][1]} /></div>
      {asked && (
        <div className="row dr-actions">
          <button disabled={!!res || busy} onClick={() => answer('play')} className={'pfd-act pfd-allin' + (score && score.action === 'play' ? ` dr-chosen dr-g-${score.grade}` : '')}>
            {word === 'shove' ? 'Shove' : 'Call'} <span className="kbd">({word === 'shove' ? 'S' : 'C'})</span>
            {score && score.best === 'play' && <span className="dr-best"> ✓ tốt nhất</span>}
          </button>
          <button disabled={!!res || busy} onClick={() => answer('fold')} className={'pfd-act pfd-fold' + (score && score.action === 'fold' ? ` dr-chosen dr-g-${score.grade}` : '')}>
            Fold <span className="kbd">(F)</span>
            {score && score.best === 'fold' && <span className="dr-best"> ✓ tốt nhất</span>}
          </button>
        </div>
      )}
      {s.auto && <p className="muted small">Tay này mô hình chơi thay bạn ({s.auto}): {res && (res.shover === hero || res.caller === hero) ? word : 'fold'} — không chấm điểm.</p>}
      {score && decision && (
        <div className={`dr-feedback dr-g-${score.grade}`}>
          <p role="status">
            <span className={`dr-grade dr-g-${score.grade}`}>{GRADE_LABELS[score.grade]}</span>{' '}
            {score.action === score.best ? <>{decision.action} là lựa chọn tốt nhất với {hand}.</>
              : <>Bạn {decision.action}; tốt nhất là <b>{decision.best}</b> — EV mất {score.lossBb.toFixed(2)}bb{score.lossShare !== null && <> ({decision.lossBuyIns!.toFixed(3)} buy-in)</>}.</>}
          </p>
          <p className="small muted">Solver {word} {hand} ở đây {Math.round(100 * (reportFor(s.sol.reports, node!)?.freq[cls] ?? 0))}% số lần.</p>
        </div>
      )}
      {res && <p className="small tr-result">{run.log.filter((x) => x.no === plan.no).map((x) => x.text).join(' · ')}</p>}
      {res && !run.finish && <div className="row"><button className="primary" ref={nextRef} disabled={busy} onClick={next}>Ván tiếp <span className="kbd">(Space)</span></button></div>}
    </div>
  );
}

const cardText = (c: readonly number[]) => c.map((x) => '23456789TJQKA'[x >> 2] + '♣♦♥♠'[x & 3]).join(' ');

function Finish({ run }: { run: RunState }) {
  const f = run.finish!;
  const s = runSummary(run);
  return (
    <div className="dr-feedback tr-finish" role="status">
      <p><b>{f.won ? 'Vô địch!' : f.seat ? `Có vé (còn ${f.place} người, mọi người đều có vé)` : `Bị loại ở hạng ${f.place.toLocaleString('vi-VN')}/${run.settings.fieldSize.toLocaleString('vi-VN')}`}</b>
        {' '}— nhận {f.prize > 0 ? `${fmtBb(Math.round(f.prize * 100) / 100)} buy-in` : 'không có tiền thưởng'} sau {run.no} ván.</p>
      <p className="small">
        EV mất do quyết định: {drillStats(run.decisions).lossBb.toFixed(2)}bb{s.lossBuyIns > 0 && <> · {s.lossBuyIns.toFixed(3)} buy-in ($EV, các ván ICM)</>}.
        Kết quả thực tế phụ thuộc nhiều vào may rủi; EV mất mới đo kỹ năng.
      </p>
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
      <p className="muted small">Tay mô hình chơi thay hoặc bạn không phải quyết định: {run.auto}. Stack của bạn mỗi mức: {run.trail.map((x) => fmtStack(x)).join(' → ')}bb.</p>
      {run.decisions.length > 0 && (
        <table className="icm-table small dr-worst">
          <thead><tr><th>Ván</th><th>Tình huống</th><th>Tay</th><th>Bạn</th><th>Tốt nhất</th><th>Bậc</th><th className="numc">EV mất</th></tr></thead>
          <tbody>
            {run.decisions.slice(-12).reverse().map((d) => (
              <tr key={d.no}>
                <td>{d.no}</td><td>{d.pos} · {fmtStack(d.stackBb)}bb · {d.title}</td><td>{d.hand}</td><td>{d.action}</td><td>{d.best}</td>
                <td><span className={`dr-grade dr-g-${d.grade}`}>{GRADE_LABELS[d.grade]}</span></td>
                <td className="numc">{d.ev_loss_bb.toFixed(2)}{d.lossBuyIns !== null && d.lossBuyIns > 0 ? <span className="muted"> · {d.lossBuyIns.toFixed(3)} BI</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Diễn biến</h3>
      <ol className="small tr-log" reversed>
        {run.log.slice(-12).reverse().map((x, i) => <li key={run.log.length - i} value={x.no} className={x.hero ? 'tr-log-hero' : undefined}>{x.text}</li>)}
      </ol>
      <details className="dr-grading">
        <summary className="small">Cách chấm điểm và giới hạn mô hình</summary>
        <p className="muted small">
          Mỗi quyết định chấm như drill push/fold: EV mất = EV hành động tốt nhất − EV hành động bạn chọn (bb; ICM: bb theo giá trị chip của bạn, kèm
          $EV mất tính bằng buy-in). Correct &lt; {GRADE_LIMITS.correct}bb, Inaccuracy &lt; {GRADE_LIMITS.inaccuracy}bb, Mistake &lt; {GRADE_LIMITS.mistake}bb, còn lại Blunder.
        </p>
        <p className="muted small">
          Đây là mô phỏng xấp xỉ, không phải GTO chính xác: chỉ shove hoặc fold (kể cả khi stack sâu — những tay đó và tay ở tình huống hiếm được mô hình
          chơi thay, không chấm), đối thủ chơi đúng cân bằng push/fold, tối đa một người call, chưa tính bounty, người chơi ở bàn khác là một nhóm (số người
          + tổng chip) và bị loại theo tỉ lệ ước lượng (nhanh hơn khi stack trung bình nhỏ). Blind tăng ×{BLIND_STEP} mỗi mức.
        </p>
      </details>
    </div>
  );
}
