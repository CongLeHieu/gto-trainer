// Preflop drill 15–60bb (B-45): one decision per hand at any node of the tournament preflop solver, every action it
// has there, scored by EV loss. Own lazy chunk (TrainerTab). Maths in lib/drillPreflop.ts; sub-games come from the
// worker's 'preflop' request (shipped grid or on-demand solve; ICM on demand), as in Preflop Study.
// The running drill lives in a module store (it survives tab switches). The next hand is prepared while the user
// answers. Requests are never aborted (a preflop abort restarts the worker and drops its caches): a stale answer is
// dropped by its generation number. The session is kept in memory (this page load); history / report come later.
import { useEffect, useMemo, useRef } from 'react';
import { Card } from './Card';
import { StatsLine } from './DrillStatsLine';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { moduleStore } from './moduleStore';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { compute } from '../lib/compute';
import { drillStats, GRADE_LABELS, GRADE_LIMITS } from '../lib/drill';
import {
  ACTION_KEYS, actionLabels, candidateNodes, dealPreflop, defaultPfdConfig, drawNode, parsePfdConfig, PfdConfig, pfdConfigErrors, pfdNotes, pfdPrompt,
  drawStack, PfdRecord, PfdScore, pfdSizes, PFD_KINDS, PFD_STACKS, scorePreflop, SeatState, seatStates, usableReport,
} from '../lib/drillPreflop';
import { fmtBb, pct } from '../lib/format';
import { HAND_CLASSES } from '../lib/hands';
import { preflopGameErrors } from '../lib/preflop';
import { onPreflopGridFamily } from '../lib/preflopGrid';
import { preflopIcmGame } from '../lib/preflopIcm';
import { fmtEvBb, icmOffText, icmSituationText, narrowRangeText, nodeTitle, pctRow, preflopGameFromSettings, PreflopReport, summaryText, villainOf } from '../lib/preflopStudy';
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
  session: [] as PfdRecord[],
});

/** Retries of a draw whose sub-game has no node worth drilling (rare: a narrow kind set at a deep stack). */
const ATTEMPTS = 8;

/** One hand: a node, its opener sub-game (worker), the first usable candidate node, the dealt cards. */
async function prepare(config: PfdConfig, settings: TournamentSettings, g: number, rand: () => number = Math.random): Promise<Shown> {
  const n = settings.tableSize;
  for (let i = 0; i < ATTEMPTS; i++) {
    // A restarted drill: no more requests for this one (they cannot be aborted, and would delay the new hand).
    if (g !== gen) throw new Error('stale');
    const stackBb = drawStack(config, rand);
    const game = preflopGameFromSettings(settings, stackBb);
    const errs = preflopGameErrors(game);
    if (errs.length) throw new Error(errs[0]);
    let icmOff: string | null = null;
    let icm = null;
    if (config.model === 'icm') {
      const ig = preflopIcmGame(settings, stackBb);
      icmOff = icmOffText('reason' in ig ? ig.reason : null, onPreflopGridFamily(game));
      if (!icmOff && 'game' in ig) icm = ig.game;
    }
    const first = drawNode(n, config, rand);
    const res = await compute<PreflopSolution>({ kind: 'preflop', game, opener: first.opener, ...(icm ? { icm } : {}) });
    for (const node of candidateNodes(n, config, first, rand)) {
      const u = usableReport(res, node, res.equities);
      if (!u) continue;
      const { r, hard } = u;
      const z = pfdSizes(res, node);
      return {
        r, deal: dealPreflop(r, config.hardShare, rand, hard), labels: res.labels, stackBb, prompt: pfdPrompt(n, node, z, stackBb), seats: seatStates(n, node, z),
        notes: pfdNotes(n, node, r.actions), model: icm ? 'ICM' : 'chipEV', situation: icm ? icmSituationText(settings, stackBb) : null, icmOff, source: res.source,
      };
    }
  }
  throw new Error('Không tìm được tình huống có quyết định thật với cấu hình này — chọn thêm loại tình huống hoặc mức stack.');
}

/** Generation of the running drill: answers of an older one are dropped. `pending`: the next hand being prepared. */
let gen = 0;
let pending: Promise<Shown> | null = null;

function queue(a: { config: PfdConfig; settings: TournamentSettings }) {
  pending = prepare(a.config, a.settings, gen);
  pending.catch(() => {}); // shown (or dropped) by showNext
}

function showNext() {
  const a = store.get().active;
  if (!a) return;
  if (!pending) queue(a);
  const g = gen;
  store.set({ cur: null, answer: null, loading: true, err: '' });
  pending!.then((s) => {
    if (g !== gen) return;
    store.set({ cur: s, loading: false });
    queue(a); // the next hand, while this one is answered
  }, (e: Error) => {
    if (g !== gen) return;
    pending = null;
    store.set({ loading: false, err: workerErrorMessage(e.message) });
  });
}

function start(config: PfdConfig, settings: TournamentSettings) {
  gen++;
  pending = null;
  store.set({ active: { config, settings } });
  showNext();
}

function answer(i: number) {
  const { cur, answer: done, session } = store.get();
  if (!cur || done || i < 0 || i >= cur.r.actions.length) return;
  const score = scorePreflop(cur.r, cur.deal.cls, i);
  const labels = actionLabels(cur.r);
  const rec: PfdRecord = {
    kind: cur.r.node.kind, title: nodeTitle(cur.r, cur.model), hand: HAND_CLASSES[cur.deal.cls].label, action: labels[i], best: labels[score.best],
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

const HARD_CHOICES: readonly (readonly [number, string])[] = [[0, 'Tự nhiên (như khi chơi thật)'], [0.6, 'Nhiều tay khó (60%)'], [1, 'Chỉ tay khó']];

export function PreflopDrill() {
  const settings = useTournamentSettings();
  const st = store.use();
  const { draft, cur, answer: ans } = st;
  const openSettings = useOpenSettings();
  const game = useMemo(() => preflopGameFromSettings(settings, PFD_STACKS[0]), [settings]);
  const gameErrors = useMemo(() => preflopGameErrors(game), [game]);
  const errors = useMemo(() => [...gameErrors, ...pfdConfigErrors(draft)], [gameErrors, draft]);
  const onGrid = onPreflopGridFamily(game);
  const changed = !!st.active && (st.active.settings !== settings || st.active.config !== draft);
  const stats = useMemo(() => drillStats(st.session), [st.session]);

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
      if (e.repeat || !s.cur) return;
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
    <div className="two-col drill">
      <div className="panel">
        <h2>Drill preflop 15–60bb — mọi tình huống</h2>
        <p className="muted small">
          Mỗi ván một quyết định ở một nút bất kỳ của cây preflop: open, gặp open / shove, gặp 3-bet, 4-bet, 5-bet shove — với mọi hành động solver có
          ở đó (Fold / Call / Raise / 3-bet / 4-bet / All-in). Chấm theo EV mất so với lời giải của chính nút đó.
        </p>
        <p className="small pf-settings">
          {tableLabel(settings.tableSize)} · {anteLabel(settings.ante)} · open {fmtBb(settings.open.openBb)}bb · stack đều cả bàn{' '}
          <button className="link small" onClick={() => openSettings()}>Thiết lập giải</button>
        </p>
        {hasBounty(settings.eventType) && <p className="warn small pf-notice">{EVENT_LABELS[settings.eventType]}: drill preflop chưa tính bounty (stack đều cả bàn). Với ≤ 20bb, drill push/fold có bounty.</p>}
        {draft.model === 'chipEV' && settings.stage !== 'early' && settings.stage !== 'mid' && (
          <p className="muted small pf-notice">{STAGE_LABELS[settings.stage]}: đang chấm theo chipEV — chọn ICM trong Cấu hình để tính áp lực giải thưởng.</p>
        )}
        {!onGrid && !gameErrors.length && <p className="muted small">Thiết lập này không có dữ liệu tính sẵn: mỗi tình huống được giải khi chia (vài giây).</p>}
        <div className="row">
          <button className="primary dr-start" disabled={errors.length > 0} onClick={() => start(draft, settings)}>
            {st.active ? (changed ? 'Áp dụng & chia lại' : 'Chia lại') : 'Bắt đầu drill'}
          </button>
          {changed && <span className="warn small">Cấu hình hoặc thiết lập giải đã đổi — bấm Áp dụng để dùng.</span>}
        </div>
        {errors.length > 0 && <ul className="warn small">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        <Config draft={draft} />
        {cur ? <Spot s={cur} ans={ans} /> : st.loading ? <p className="muted" role="status">Đang chia tay…</p> : null}
        {st.err && (
          <p className="warn" role="alert">{st.err}{st.active && <> <button className="link" onClick={showNext}>Thử lại</button></>}</p>
        )}
      </div>
      <div className="panel">
        <h3>Phiên này</h3>
        <StatsLine s={stats} />
        {st.session.length > 0 && (
          <>
            <table className="icm-table small">
              <thead><tr><th>Tình huống</th><th>Tay</th><th>Bạn</th><th>Tốt nhất</th><th>Bậc</th><th className="numc">EV mất</th></tr></thead>
              <tbody>
                {st.session.slice(-15).reverse().map((x, i) => (
                  <tr key={st.session.length - i}>
                    <td>{x.title}</td><td>{x.hand}</td><td>{x.action}</td><td>{x.best}</td>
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
            {GRADE_LIMITS.inaccuracy}bb khi solver chơi hành động đó ≥ 25% với tay này; Inaccuracy &lt; {GRADE_LIMITS.inaccuracy}bb, Mistake &lt;{' '}
            {GRADE_LIMITS.mistake}bb, còn lại Blunder — như drill push/fold.
          </p>
          <p className="muted small">
            Lời giải là xấp xỉ, không phải GTO chính xác: stack đều cả bàn, mỗi lần chỉ một người theo, chỉ BB được flat call open, SB không limp,
            postflop tính bằng hệ số hiện thực hoá equity (xem Study → Preflop 15–60bb → “Vì sao xấp xỉ?”).
          </p>
        </details>
      </div>
    </div>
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
      <label className="small">Chia tay{' '}
        <select value={draft.hardShare} onChange={(e) => setDraft({ hardShare: +e.target.value })}>
          {HARD_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
    </details>
  );
}


function Spot({ s, ans }: { s: Shown; ans: PfdScore | null }) {
  const { r, deal } = s;
  const labels = actionLabels(r);
  const n = s.labels.length;
  const ref = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, [s]);
  useEffect(() => { if (ans && mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true }); }, [ans]);
  const hand = HAND_CLASSES[deal.cls].label;
  const villain = r.node.kind === 'rfi' ? null : s.labels[villainOf(r.node)];
  return (
    <div className="dr-spot" ref={ref} tabIndex={-1} role="group" aria-label="Tình huống">
      <p className="small muted dr-summary">
        {nodeTitle(r, s.model)} · {tableLabel(n)}{s.situation ? ` · ${s.situation}` : ''}{s.source === 'solve' && s.model === 'chipEV' ? ' · giải trực tiếp' : ''}
      </p>
      {s.icmOff && <p className="muted small">{s.icmOff} Tay này chấm theo chipEV.</p>}
      <div className="dr-table" aria-label="Bàn">
        {s.labels.map((l, p) => (
          <div key={l} className={`dr-seat dr-${s.seats[p].cls}`}>
            <b>{l}</b><span>{fmtBb(s.stackBb)}bb</span><span className="dr-act">{s.seats[p].text}</span>
          </div>
        ))}
      </div>
      <p className="dr-prompt">{s.prompt}</p>
      {s.notes.map((x) => <p key={x} className="muted small">{x}</p>)}
      {r.narrow && villain && <p className="warn small" role="note">{narrowRangeText(villain, r.openerFreq)}</p>}
      <div className="hand"><Card c={deal.cards[0]} /><Card c={deal.cards[1]} /></div>
      <div className="row dr-actions">
        {r.actions.map((a, i) => (
          <button
            key={a} disabled={!!ans} onClick={() => answer(i)} aria-pressed={ans ? i === ans.chosen : undefined}
            className={`pfd-act pfd-${a}` + (ans && i === ans.chosen ? ` dr-chosen dr-g-${ans.grade}` : '')}
          >
            {labels[i]} <span className="kbd">({ACTION_KEYS[a]})</span>
            {ans && i === ans.best && <span className="dr-best"> ✓ tốt nhất</span>}
          </button>
        ))}
        {ans && <button className="primary" ref={nextRef} onClick={showNext}>Tiếp <span className="kbd">(Space)</span></button>}
      </div>
      {ans && (
        <div className={`dr-feedback dr-g-${ans.grade}`} role="status">
          <p>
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
