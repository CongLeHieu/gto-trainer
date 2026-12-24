// Preflop drill 15–60bb (B-45): one decision per hand at any node of the tournament preflop solver, every action it
// has there, scored by EV loss. Own lazy chunk (TrainerTab). Maths in lib/drillPreflop.ts; sub-games come from the
// worker's 'preflop' request (shipped grid or on-demand solve; ICM on demand), as in Preflop Study.
// The running drill lives in a module store (it survives tab switches). The next hand is prepared while the user
// answers. Requests are never aborted (a preflop abort restarts the worker and drops its caches): the drill keeps one
// request in flight (QA B-45 F-2 / R-3), a queued request of an older drill is never sent, and a stale answer is
// dropped by its generation number. The session is kept in memory (this page load); history / report come later.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Card } from './Card';
import { StatsLine } from './DrillStatsLine';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { moduleStore } from './moduleStore';
import { TabIntro } from './TabIntro';
import { Term } from './Term';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { compute, ComputeRequest } from '../lib/compute';
import { drillStats, GRADE_LABELS, GRADE_LIMITS, MIXED_FREQ } from '../lib/drill';
import {
  ACTION_KEYS, actionLabels, dealPreflop, defaultPfdConfig, drawUnit, missingKindText, parsePfdConfig, PfdConfig, PfdConfigError, pfdConfigErrors,
  PFD_HARD_BB, PFD_HARD_SHARES, pfdIcmOffText, pfdMissingKinds, PfdModel, pfdNotes, PFD_NO_SPOT, pfdPrompt, PfdRecord, PfdScore, pfdSizes, pfdUnits, PFD_KINDS,
  PFD_STACKS, scorePreflop, SeatState, seatStates, spotName, subgameCandidates, usableReport,
} from '../lib/drillPreflop';
import { fmtBb, pct } from '../lib/format';
import { HAND_CLASSES } from '../lib/hands';
import { preflopGameErrors, preflopSizes } from '../lib/preflop';
import { onPreflopGridFamily } from '../lib/preflopGrid';
import { preflopIcmGame } from '../lib/preflopIcm';
import { fmtEvBb, icmSituationText, nodeTitle, pctRow, preflopGameFromSettings, PreflopReport, summaryText, villainOf } from '../lib/preflopStudy';
import { browserStore } from '../lib/settingsStorage';
import { anteLabel, EVENT_LABELS, hasBounty, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';
import type { Dealt } from '../lib/trainer';
import type { PreflopSolution } from '../lib/worker';
import { workerErrorMessage } from '../lib/workerError';

/** A dealt hand at a solved node. */
interface Shown {
  r: PreflopReport;
  deal: Dealt;
  labels: string[];
  stackBb: number;
  /** Every seat's stack after the ante (what an all-in puts in; QA B-45 U-11 / P-7). */
  live: number[];
  prompt: string;
  seats: SeatState[];
  notes: string[];
  /** 'ICM' when the answer is ICM; `situation` names its stage / players / stacks; `icmOff`: ICM was asked but is off here. */
  model: 'chipEV' | 'ICM';
  situation: string | null;
  icmOff: string | null;
  source: PreflopSolution['source'];
}

const CONFIG_KEY = 'gto.pfDrillConfig';
const loadConfig = (): PfdConfig => {
  try { return parsePfdConfig(JSON.parse(browserStore.getItem(CONFIG_KEY) ?? 'null')) ?? defaultPfdConfig(); } catch { return defaultPfdConfig(); }
};

const store = moduleStore({
  draft: loadConfig(),
  active: null as { config: PfdConfig; settings: TournamentSettings } | null,
  cur: null as Shown | null,
  answer: null as PfdScore | null,
  loading: false,
  err: '',
  /** false for a config problem: the same config fails the same way, so no "Thử lại" (QA B-45 R-1 / R-2). */
  retry: true,
  session: [] as PfdRecord[],
});

/** After this many requests without a usable node of the drawn kind, other kinds of the fetched sub-game are taken too. */
const OTHER_KINDS_AFTER = 2;

/** Generation of the running drill: answers of an older one are dropped. `pending`: the next hand being prepared. */
let gen = 0;
let pending: Promise<Shown> | null = null;
/** The generation whose showNext waits for `pending` (-1: none): a second click while dealing does nothing. */
let waiting = -1;
/** The drill's requests run one at a time: each waits for the previous one; a queued one of an older drill is not sent. */
let inflight: Promise<unknown> = Promise.resolve();
/** (stack, node) pairs found not worth drilling, for these settings and model (QA B-45 R-1 / F-3: never asked again). */
let deadFor: { settings: TournamentSettings; model: PfdModel; set: Set<string> } | null = null;
const deadSet = (settings: TournamentSettings, model: PfdModel): Set<string> => {
  if (!deadFor || deadFor.settings !== settings || deadFor.model !== model) deadFor = { settings, model, set: new Set() };
  return deadFor.set;
};

function request(g: number, msg: ComputeRequest): Promise<PreflopSolution> {
  const run = inflight.catch(() => {}).then(() => {
    if (g !== gen) throw new Error('stale');
    return compute<PreflopSolution>(msg);
  });
  inflight = run;
  return run;
}

/**
 * One hand: a (stack, node) pair among the live ones of the config, its opener sub-game (worker), the first usable
 * candidate of that sub-game, the dealt cards. A pair without a usable node is remembered as dead; when none is left
 * the config cannot deal (PfdConfigError, no retry). Ends: every iteration kills at least the drawn pair.
 */
async function prepare(config: PfdConfig, settings: TournamentSettings, g: number, rand: () => number = Math.random): Promise<Shown> {
  const n = settings.tableSize;
  const gameAt = (stackBb: number) => preflopGameFromSettings(settings, stackBb);
  for (const s of config.stacks) {
    const errs = preflopGameErrors(gameAt(s));
    if (errs.length) throw new PfdConfigError(errs[0]);
  }
  const units = pfdUnits(n, config, gameAt);
  const dead = deadSet(settings, config.model);
  for (let miss = 0; ; miss++) {
    const u = drawUnit(units, dead, rand);
    if (!u) throw new PfdConfigError(PFD_NO_SPOT);
    const { stackBb } = u;
    const game = gameAt(stackBb);
    let icmOff: string | null = null;
    let icm = null;
    if (config.model === 'icm') {
      const ig = preflopIcmGame(settings, stackBb);
      icmOff = pfdIcmOffText('reason' in ig ? ig.reason : null, game);
      if (!icmOff && 'game' in ig) icm = ig.game;
    }
    const res = await request(g, { kind: 'preflop', game, opener: u.node.opener, ...(icm ? { icm } : {}) });
    for (const c of subgameCandidates(units, dead, u, miss >= OTHER_KINDS_AFTER, rand)) {
      const x = usableReport(res, c.node, res.equities);
      if (!x) { dead.add(c.key); continue; }
      const { r, hard } = x;
      const z = pfdSizes(res, c.node);
      return {
        r, deal: dealPreflop(r, config.hardShare, rand, hard), labels: res.labels, stackBb, live: preflopSizes(game, 0).allIn,
        prompt: pfdPrompt(n, c.node, z, stackBb), seats: seatStates(n, c.node, z), notes: pfdNotes(n, c.node, r.actions),
        model: icm ? 'ICM' : 'chipEV', situation: icm ? icmSituationText(settings, stackBb) : null, icmOff, source: res.source,
      };
    }
  }
}

function queue(a: { config: PfdConfig; settings: TournamentSettings }) {
  pending = prepare(a.config, a.settings, gen);
  pending.catch(() => {}); // shown (or dropped) by showNext
}

/** The next hand. The current one stays on screen, dimmed, until it arrives (QA B-45 U-1: no layout collapse). */
function showNext() {
  const a = store.get().active;
  if (!a || waiting === gen) return;
  if (!pending) queue(a);
  const g = gen;
  waiting = g;
  store.set({ loading: true, err: '' });
  pending!.then((s) => {
    if (g !== gen) return;
    waiting = -1;
    store.set({ cur: s, answer: null, loading: false });
    queue(a); // the next hand, while this one is answered
  }, (e: Error) => {
    if (g !== gen) return;
    waiting = -1;
    pending = null;
    const config = e instanceof PfdConfigError;
    store.set({ cur: null, answer: null, loading: false, retry: !config, err: config ? e.message : workerErrorMessage(e.message, 'Thử lại') });
  });
}

/**
 * Starts (or re-deals) the drill. A plain "Chia lại" with the same config and settings keeps the hand being prepared
 * (QA B-45 F-2: it is just as valid, and its request is already running).
 */
function start(config: PfdConfig, settings: TournamentSettings) {
  const a = store.get().active;
  if (!a || a.config !== config || a.settings !== settings) {
    gen++;
    pending = null;
    store.set({ active: { config, settings } });
  }
  showNext();
}

function answer(i: number) {
  const { cur, answer: done, session, loading } = store.get();
  if (!cur || done || loading || i < 0 || i >= cur.r.actions.length) return;
  const score = scorePreflop(cur.r, cur.deal.cls, i);
  const labels = actionLabels(cur.r);
  const rec: PfdRecord = {
    kind: cur.r.node.kind, title: spotName(cur.r), stackBb: cur.stackBb, model: cur.model, hand: HAND_CLASSES[cur.deal.cls].label, action: labels[i], best: labels[score.best],
    grade: score.grade, ev_loss_bb: score.lossBb, stake_bb: score.stakeBb, ev_loss_icm: null, spot: { hard: cur.deal.hard },
  };
  store.set({ answer: score, session: [...session, rec] });
}

const setDraft = (patch: Partial<PfdConfig>) => {
  const draft = { ...store.get().draft, ...patch };
  store.set({ draft });
  browserStore.setItem(CONFIG_KEY, JSON.stringify(draft));
};
const toggle = <T,>(xs: readonly T[], x: T, all: readonly T[]): T[] => (xs.includes(x) ? xs.filter((y) => y !== x) : all.filter((y) => y === x || xs.includes(y)));

const HARD_LABELS = ['Tự nhiên (tay như khi chơi thật)', 'Nhiều tay khó (60%)', 'Chỉ tay khó'];

export function PreflopDrill() {
  const settings = useTournamentSettings();
  const st = store.use();
  const { draft, cur, answer: ans } = st;
  const openSettings = useOpenSettings();
  const game = useMemo(() => preflopGameFromSettings(settings, PFD_STACKS[0]), [settings]);
  const gameErrors = useMemo(() => preflopGameErrors(game), [game]);
  // Kinds that do not exist in the tree at the chosen stacks (a 4-bet to size only deep; QA B-45 R-1 / P-3).
  const missing = useMemo(() => (gameErrors.length ? [] : pfdMissingKinds(settings.tableSize, draft, (s) => preflopGameFromSettings(settings, s))), [gameErrors, settings, draft]);
  const errors = useMemo(() => {
    const e = [...gameErrors, ...pfdConfigErrors(draft)];
    if (!e.length && missing.length === draft.kinds.length) e.push(PFD_NO_SPOT);
    return e;
  }, [gameErrors, draft, missing]);
  const onGrid = onPreflopGridFamily(game);
  // ICM chosen but off for these settings (no payouts, or settings off the precomputed grid): said before Start (T-1).
  const icmOff = useMemo(() => {
    if (draft.model !== 'icm' || gameErrors.length) return null;
    const ig = preflopIcmGame(settings, PFD_STACKS[0]);
    return pfdIcmOffText('reason' in ig ? ig.reason : null, game);
  }, [draft.model, gameErrors, settings, game]);
  const changed = !!st.active && (st.active.settings !== settings || st.active.config !== draft);
  const stats = useMemo(() => drillStats(st.session), [st.session]);
  const mixedModels = useMemo(() => new Set(st.session.map((x) => x.model)).size > 1, [st.session]);
  const slow = ((st.active?.config.model ?? draft.model) === 'icm' && !icmOff) || !onGrid;

  // Keyboard: F / C / R / A or 1–4 = the actions, Space / Enter = next hand.
  const blocked = useSettingsDialogOpen();
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (blockedRef.current || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const s = store.get();
      const native = isNative(t);
      if (e.key === ' ' && s.cur && !native) e.preventDefault();
      if (e.repeat || !s.cur || s.loading) return;
      if ((e.key === ' ' || e.key === 'Enter') && !native && s.answer) { e.preventDefault(); showNext(); return; }
      if (s.answer) return;
      const digit = /^[1-9]$/.test(e.key) ? +e.key - 1 : -1;
      const byKey = s.cur.r.actions.findIndex((a) => ACTION_KEYS[a] === e.key.toUpperCase());
      const i = digit >= 0 ? digit : byKey;
      if (i >= 0 && i < s.cur.r.actions.length) answer(i);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
    {/* The Trainer intro of this view (QA B-45 U-3; the push/fold view's is TrainerTab's). */}
    <TabIntro tab="trainer">
      Mỗi ván là một quyết định preflop ở stack 15–60bb: open, 3-bet, 4-bet, call hoặc fold. Điểm dựa trên <Term id="ev-loss">EV mất</Term> so với
      lời giải preflop (xấp xỉ). Chọn loại tình huống trong Cấu hình rồi bấm Bắt đầu drill.
    </TabIntro>
    <div className="two-col drill">
      <div className="panel">
        <h2>Drill preflop 15–60bb — mọi tình huống</h2>
        {!st.active && (
          <p className="muted small">
            Mỗi ván một quyết định ở một nút bất kỳ của cây preflop: open, gặp open / shove, gặp 3-bet, 4-bet, 5-bet shove — với mọi hành động solver có
            ở đó (Fold / Call / Raise / 3-bet / 4-bet / All-in). Chấm theo EV mất so với lời giải của chính nút đó.
          </p>
        )}
        <p className="small pf-settings">
          {tableLabel(settings.tableSize)} · {anteLabel(settings.ante)} · open {fmtBb(settings.open.openBb)}bb · stack đều cả bàn{' '}
          <button className="link small" onClick={() => openSettings()}>Thiết lập giải</button>
        </p>
        {hasBounty(settings.eventType) && <p className="warn small pf-notice">{EVENT_LABELS[settings.eventType]}: drill preflop chưa tính bounty (stack đều cả bàn). Với ≤ 20bb, drill push/fold có bounty.</p>}
        {draft.model === 'chipEV' && settings.stage !== 'early' && settings.stage !== 'mid' && (
          <p className="muted small pf-notice">{STAGE_LABELS[settings.stage]}: đang chấm theo chipEV — chọn ICM trong Cấu hình để tính áp lực giải thưởng.</p>
        )}
        {icmOff && <p className="warn small pf-notice">{icmOff} Các tay sẽ chấm theo chipEV.</p>}
        {!onGrid && !gameErrors.length && <p className="muted small">Thiết lập này không có dữ liệu tính sẵn: mỗi tình huống được giải khi chia (vài giây).</p>}
        <div className="row">
          <button className="primary dr-start" disabled={errors.length > 0} onClick={() => start(draft, settings)}>
            {st.active ? (changed ? 'Áp dụng & chia lại' : 'Chia lại') : 'Bắt đầu drill'}
          </button>
          {changed && <span className="warn small">Cấu hình hoặc thiết lập giải đã đổi — bấm Áp dụng để dùng.</span>}
        </div>
        {errors.length > 0 && <ul className="warn small">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {errors.length === 0 && missing.length > 0 && <ul className="warn small">{missing.map((m) => <li key={m.label}>{missingKindText(m)}</li>)}</ul>}
        <Config draft={draft} />
        {cur && <Spot s={cur} ans={ans} busy={st.loading} />}
        {st.loading && <p className="muted small" role="status">{slow ? 'Đang giải tình huống (vài giây)…' : 'Đang chia bài…'}</p>}
        {st.err && (
          <p className="warn" role="alert">{st.err}{st.active && st.retry && <> <button className="link" onClick={showNext}>Thử lại</button></>}</p>
        )}
      </div>
      <div>
        <div className="panel">
          <h3>Phiên này</h3>
          <StatsLine s={stats} />
          {mixedModels && <p className="muted small">Phiên có cả tay chipEV và ICM: độ chính xác gộp bb và bb tương đương (cột Tình huống ghi mô hình của từng tay).</p>}
          {st.session.length > 0 && (
            <>
              <table className="icm-table small dr-worst pfd-session">
                <thead><tr><th>Tình huống</th><th>Tay</th><th>Bạn</th><th>Tốt nhất</th><th>Bậc</th><th className="numc">EV mất</th></tr></thead>
                <tbody>
                  {st.session.slice(-15).reverse().map((x, i) => (
                    <tr key={st.session.length - i}>
                      <td>{x.title}<span className="muted"> · {fmtBb(x.stackBb)}bb · {x.model}</span></td><td>{x.hand}</td><td>{x.action}</td><td>{x.best}</td>
                      <td><span className={`dr-grade dr-g-${x.grade}`}>{GRADE_LABELS[x.grade]}</span></td><td className="numc">{x.ev_loss_bb.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="row"><button onClick={() => store.set({ session: [] })}>Phiên mới</button></p>
            </>
          )}
          <p className="muted small">Phiên drill preflop chỉ giữ trong lần mở trang này (chưa lưu vào lịch sử).</p>
          <details className="dr-grading">
            <summary className="small">Cách chấm điểm và giới hạn mô hình</summary>
            <p className="muted small">
              EV mất = EV của hành động tốt nhất − EV của hành động bạn chọn (bb; ICM: bb tương đương). Correct &lt; {GRADE_LIMITS.correct}bb, hoặc &lt;{' '}
              {GRADE_LIMITS.inaccuracy}bb khi solver chơi hành động đó ≥ {MIXED_FREQ * 100}% với tay này; Inaccuracy &lt; {GRADE_LIMITS.inaccuracy}bb, Mistake &lt;{' '}
              {GRADE_LIMITS.mistake}bb, còn lại Blunder — như drill push/fold.
            </p>
            <p className="muted small">
              Tay khó: solver trộn hành động, hoặc hai hành động chênh nhau dưới {PFD_HARD_BB}bb. Drill bỏ qua các tình huống mà range đối thủ rất hẹp và
              các tay mà EV của solver chưa ổn định (một hành động solver chơi ≥ {MIXED_FREQ * 100}% lại mất ≥ {GRADE_LIMITS.inaccuracy}bb): ở đó nên xem
              tần suất trong Study hơn là chấm theo EV.
            </p>
            <p className="muted small">
              Lời giải là xấp xỉ, không phải GTO chính xác: stack đều cả bàn, mỗi lần chỉ một người theo, chỉ BB được flat call open, SB không limp,
              postflop tính bằng hệ số hiện thực hoá equity (xem Study → Preflop 15–60bb → “Vì sao xấp xỉ?”).
            </p>
          </details>
        </div>
      </div>
    </div>
    </>
  );
}

function Config({ draft }: { draft: PfdConfig }) {
  return (
    <details className="dr-config">
      <summary className="small">Cấu hình: {draft.kinds.length}/{PFD_KINDS.length} loại tình huống · stack {draft.stacks.join(', ')}bb · {draft.model === 'icm' ? 'ICM' : 'chipEV'}</summary>
      <fieldset>
        <legend className="small">Loại tình huống</legend>
        {PFD_KINDS.map(([k, l]) => (
          <label key={k} className="small"><input type="checkbox" checked={draft.kinds.includes(k)} onChange={() => setDraft({ kinds: toggle(draft.kinds, k, PFD_KINDS.map(([x]) => x)) })} /> {l}</label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="small">Stack (bb, cả bàn)</legend>
        {PFD_STACKS.map((s) => (
          <label key={s} className="small"><input type="checkbox" checked={draft.stacks.includes(s)} onChange={() => setDraft({ stacks: toggle(draft.stacks, s, PFD_STACKS) })} /> {s}</label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="small">Mô hình EV</legend>
        <label className="small"><input type="radio" name="pfd-model" checked={draft.model === 'chipEV'} onChange={() => setDraft({ model: 'chipEV' })} /> chipEV (nhanh)</label>
        <label className="small"><input type="radio" name="pfd-model" checked={draft.model === 'icm'} onChange={() => setDraft({ model: 'icm' })} /> ICM theo giai đoạn trong Thiết lập giải (mỗi tình huống giải vài giây)</label>
      </fieldset>
      <label className="small">Chia bài{' '}
        <select value={draft.hardShare} onChange={(e) => setDraft({ hardShare: +e.target.value })}>
          {PFD_HARD_SHARES.map((v, i) => <option key={v} value={v}>{HARD_LABELS[i]}</option>)}
        </select>
      </label>
    </details>
  );
}

const handled = new WeakSet<Shown>();

function Spot({ s, ans, busy }: { s: Shown; ans: PfdScore | null; busy: boolean }) {
  const { r, deal } = s;
  const labels = actionLabels(r);
  const n = s.labels.length;
  const ref = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  // A new hand: focus moves to it, and it scrolls into view when it starts above the viewport ("Tiếp" under the
  // feedback) or, in the one-column layout, ends below it (QA B-45 U-1; as DrillRun.tsx).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || handled.has(s)) return; // once per hand: not again when the view mounts with the same hand (tab switch)
    handled.add(s);
    if (mayTakeFocus(document.activeElement)) el.focus({ preventScroll: true });
    const { top, bottom } = el.getBoundingClientRect();
    if (top < 0 || (bottom > window.innerHeight && window.matchMedia('(max-width: 860px)').matches)) el.scrollIntoView({ block: 'nearest' });
  }, [s]);
  useEffect(() => { if (ans && mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true }); }, [ans]);
  const hand = HAND_CLASSES[deal.cls].label;
  const villain = r.node.kind === 'rfi' ? null : s.labels[villainOf(r.node)];
  const anted = s.live.some((x) => x !== s.stackBb);
  return (
    <div className={`dr-spot${busy ? ' pfd-busy' : ''}`} ref={ref} tabIndex={-1} role="group" aria-label="Tình huống" aria-busy={busy}>
      <p className="small muted dr-summary">
        {nodeTitle(r, s.model)} · {tableLabel(n)}{s.situation ? ` · ${s.situation}` : ''}{s.source === 'solve' && s.model === 'chipEV' ? ' · giải trực tiếp' : ''}
      </p>
      {s.icmOff && <p className="muted small">{s.icmOff} Tay này chấm theo chipEV.</p>}
      <div className="dr-table" role="group" aria-label="Bàn">
        {s.labels.map((l, p) => (
          <div key={l} className={`dr-seat dr-${s.seats[p].cls}`}>
            <b>{l}</b><span>{fmtBb(s.live[p])}bb</span><span className="dr-act">{s.seats[p].text}</span>
          </div>
        ))}
      </div>
      {anted && <p className="muted small">Số ở mỗi ghế: stack còn lại sau ante (đầu ván {fmtBb(s.stackBb)}bb) — đúng bằng mức all-in.</p>}
      <p className="dr-prompt">{s.prompt}</p>
      {s.notes.map((x) => <p key={x} className="muted small">{x}</p>)}
      <div className="hand"><Card c={deal.cards[0]} /><Card c={deal.cards[1]} /></div>
      <div className="row dr-actions">
        {r.actions.map((a, i) => (
          <button
            key={a} disabled={!!ans || busy} onClick={() => answer(i)} aria-pressed={ans ? i === ans.chosen : undefined}
            className={`pfd-act pfd-${a}` + (ans && i === ans.chosen ? ` dr-chosen dr-g-${ans.grade}` : '')}
          >
            {labels[i]} <span className="kbd">({ACTION_KEYS[a]})</span>
            {ans && i === ans.best && <span className="dr-best"> ✓ tốt nhất</span>}
          </button>
        ))}
        {ans && <button className="primary" ref={nextRef} disabled={busy} onClick={showNext}>Tiếp <span className="kbd">(Space)</span></button>}
      </div>
      {ans && (
        <div className={`dr-feedback dr-g-${ans.grade}`}>
          <p role="status">
            <span className={`dr-grade dr-g-${ans.grade}`}>{GRADE_LABELS[ans.grade]}</span>
            {ans.chosen === ans.best ? <>{labels[ans.chosen]} là lựa chọn tốt nhất với {hand}.</>
              : <>Bạn chọn {labels[ans.chosen]}; tốt nhất là <b>{labels[ans.best]}</b> — EV mất {ans.lossBb.toFixed(2)}bb{s.model === 'ICM' ? ' (tương đương)' : ''}.</>}
          </p>
          <table className="icm-table small">
            <thead><tr><th>Hành động</th><th className="numc">Solver chơi {hand}</th><th className="numc">EV so với fold</th></tr></thead>
            <tbody>
              {pctRow(ans.freq).map((f, i) => (
                <tr key={labels[i]} className={i === ans.best ? 'dr-best' : undefined}><td>{labels[i]}</td><td className="numc">{f}%</td><td className="numc">{fmtEvBb(ans.ev[i])}</td></tr>
              ))}
            </tbody>
          </table>
          {r.equityVsOpener && Number.isFinite(r.equityVsOpener[deal.cls]) && villain && (
            <p className="small">Equity all-in của {hand} vs range của {villain} ở đây: {pct(r.equityVsOpener[deal.cls], 0)}.</p>
          )}
          <p className="small muted">Cả range ở nút này: {summaryText(r)}.</p>
        </div>
      )}
    </div>
  );
}
