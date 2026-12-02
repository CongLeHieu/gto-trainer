// Tournament drill (B-6 / T-1): short-stack shove/fold and call/fold spots generated from the tournament settings,
// solved in the worker on the Study path (cache shared), one hand per spot, scored by EV loss. The next spot is solved
// while the user answers. Maths in lib/drill.ts; persistence in lib/db.ts (signed in) or localStorage (signed out).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { RangeGrid } from './RangeGrid';
import { useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { CONTROL, TEXT_ENTRY } from './keys';
import { fmtBb, pct } from './display';
import { moduleStore } from './moduleStore';
import { compute } from '../lib/compute';
import { RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { DrillHistoryRow, loadDrillDecisions, saveDrillDecision } from '../lib/db';
import {
  appendLocalHistory, DealtHand, defaultDrillConfig, DrillAction, DrillConfig, drillConfigErrors, drillMode, drillPko, drillRecord, DrillRecord,
  DrillScore, DrillSpot, DRILL_STAGES, DRILL_STAGE_LABELS, drillStats, EARLY_PKO_NOTE, DrillStats, dealHand, explainDecision, generateSpot, GRADES, GRADE_LABELS,
  gradeLimits, historySummary, MAX_BB, MIN_BB, NODE_LABELS, parseLocalHistory, playWord, scoreDecision,
} from '../lib/drill';
import { HAND_CLASSES } from '../lib/hands';
import { bountyBb } from '../lib/pushfoldMulti';
import { formatEv, signed } from '../lib/study';
import { browserStore } from '../lib/settingsStorage';
import { anteLabel, TABLE_SIZES, tableLabel, TableSize, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { DrillSolution } from '../lib/worker';

type Report = NonNullable<DrillSolution>;
interface Prepared { spot: DrillSpot; r: Report; deal: DealtHand }
interface Answer { score: DrillScore; why: string[]; record: DrillRecord }

const LOCAL_KEY = 'gto.drillHistory:anon';
/** Spots generated before giving up when no candidate node has a real decision. */
const ATTEMPTS = 4;

const newSessionId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

// Module-level: a running drill survives tab switches (the solve in flight still lands here).
const store = moduleStore({
  /** Draft config (null = defaults from the settings) and the config / settings the running drill uses. */
  draft: null as DrillConfig | null,
  active: null as { config: DrillConfig; settings: TournamentSettings } | null,
  cur: null as Prepared | null,
  answer: null as Answer | null,
  loading: false,
  progress: null as [number, number] | null,
  err: '',
  saveErr: '',
  sessionId: newSessionId(),
  session: [] as DrillRecord[],
  /** ICM EV lost this session in buy-ins (the records keep the share of the pool; pools differ per spot). */
  sessionBuyIns: 0,
});
type State = ReturnType<typeof store.get>;

/** Generation of the running drill: results of an older one (config / restart) are dropped. */
let gen = 0;
let ctl: AbortController | null = null;
/** The next spot, solved while the user answers the current one. */
let nextJob: { gen: number; promise: Promise<Prepared> } | null = null;

/** Generates spots until one has a real decision, solved in the worker; then deals the hero hand. */
async function prepare(a: NonNullable<State['active']>, g: number, signal?: AbortSignal): Promise<Prepared> {
  for (let i = 0; i < ATTEMPTS; i++) {
    const spot = generateSpot(a.settings, a.config);
    const r = await compute<DrillSolution>({ kind: 'drill', game: spot.game, nodes: spot.candidates }, {
      signal, onProgress: (d, t) => { if (g === gen && store.get().loading) store.set({ progress: [d, t] }); },
    });
    if (r) return { spot, r, deal: dealHand(r, a.config.hardShare) };
  }
  throw new Error('Không tìm được tình huống có quyết định thật (mọi node đều hiếm hoặc bắt buộc call). Thử đổi stack hoặc loại tình huống.');
}

function prefetch() {
  const a = store.get().active;
  if (!a || (nextJob && nextJob.gen === gen)) return;
  const promise = prepare(a, gen);
  promise.catch(() => { /* reported when the user asks for the next spot */ });
  nextJob = { gen, promise };
}

/** Shows a prepared spot (or the error) if the drill is still the same generation. */
function land(g: number, p: Promise<Prepared>) {
  p.then(
    (cur) => {
      if (g !== gen) return;
      store.set({ cur, answer: null, loading: false, progress: null, err: '' });
      prefetch();
    },
    (e: Error) => {
      if (g !== gen) return;
      if (e.name === 'AbortError' || ctl?.signal.aborted) store.set({ loading: false, progress: null, err: 'Đã huỷ. Bấm Thử lại để giải tình huống khác.' });
      else store.set({ loading: false, progress: null, err: workerErrorMessage(e.message, 'Thử lại') });
    },
  );
}

/** (Re)starts the drill with this config and settings. */
function start(config: DrillConfig, settings: TournamentSettings) {
  const g = ++gen;
  nextJob = null;
  ctl = new AbortController();
  const active = { config, settings };
  store.set({ active, cur: null, answer: null, loading: true, progress: null, err: '' });
  try {
    land(g, prepare(active, g, ctl.signal));
  } catch (e) {
    store.set({ loading: false, err: (e as Error).message });
  }
}

function next() {
  const st = store.get();
  if (!st.active || st.loading) return;
  const job = nextJob && nextJob.gen === gen ? nextJob : null;
  nextJob = null;
  if (!job) { start(st.active.config, st.active.settings); return; }
  store.set({ loading: true, progress: null, err: '' });
  land(gen, job.promise);
}

function cancel() {
  gen++;
  nextJob = null;
  ctl?.abort();
  store.set({ loading: false, progress: null, err: 'Đã huỷ. Bấm Thử lại để giải tình huống khác.' });
}

function Card({ c }: { c: number }) {
  const s = suitOf(c);
  return <span className={'card s' + s}>{RANKS[rankOf(c)]}{SUIT_SYMBOLS[s]}</span>;
}

/** History rows: Supabase when signed in, else localStorage. */
function useHistory(uid: string | undefined) {
  const [rows, setRows] = useState<DrillHistoryRow[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    setErr('');
    if (!uid) { setRows(parseLocalHistory(browserStore.getItem(LOCAL_KEY))); return; }
    setRows([]);
    let cancelled = false;
    loadDrillDecisions()
      .then((r) => { if (!cancelled) setRows(r); })
      .catch((e: Error) => { if (!cancelled) setErr(`Không tải được lịch sử: ${e.message}`); });
    return () => { cancelled = true; };
  }, [uid]);
  return { rows, setRows, err };
}

export function DrillTab({ user }: { user: User | null }) {
  const settings = useTournamentSettings();
  const st = store.use();
  const draft = st.draft ?? defaultDrillConfig(settings);
  const uid = user?.id;
  const uidRef = useRef(uid);
  uidRef.current = uid;
  const { rows, setRows, err: historyErr } = useHistory(uid);
  const errors = drillConfigErrors(draft);
  const { cur, answer } = st;
  // The drill no longer matches what the user set up: offer to apply.
  const changed = !!st.active && (st.active.settings !== settings || st.active.config !== st.draft);

  const act = (action: DrillAction) => {
    const s = store.get();
    if (!s.cur || s.answer || s.loading) return;
    const { spot, r, deal } = s.cur;
    const score = scoreDecision(r, deal.cls, action, spot.stage, spot.pool);
    const bounties = spot.game.bounty?.units ?? null;
    const why = explainDecision(r, deal.cls, bounties, bounties ? bountyBb(spot.settings) : null);
    const record = drillRecord(spot, r.node, deal.cls, score, s.sessionId);
    store.set({ answer: { score, why, record }, session: [...s.session, record], sessionBuyIns: s.sessionBuyIns + (score.lossBuyIns ?? 0) });
    if (!uid) {
      const list = appendLocalHistory(parseLocalHistory(browserStore.getItem(LOCAL_KEY)), record);
      browserStore.setItem(LOCAL_KEY, JSON.stringify(list));
      setRows(list);
      return;
    }
    saveDrillDecision(record)
      .then((saved) => {
        store.set({ saveErr: '' });
        if (saved && uidRef.current === uid) setRows((rs) => [record, ...rs]);
      })
      .catch((e: Error) => store.set({ saveErr: `Không lưu được kết quả: ${e.message}` }));
  };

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
        <ConfigPanel draft={draft} errors={errors} open={!st.active} />
        <div className="row">
          <button className="primary" disabled={errors.length > 0} onClick={startNow}>{st.active ? (changed ? 'Áp dụng & chia lại' : 'Chia lại') : 'Bắt đầu drill'}</button>
          {changed && <span className="warn small">Cấu hình hoặc thiết lập giải đã đổi — bấm Áp dụng để dùng.</span>}
        </div>
        {errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {st.loading && (
          <div className="row" role="status">
            <span className="muted small">Đang giải tình huống… {st.progress ? `bước ${st.progress[0]}/${st.progress[1]}` : ''}</span>
            <button onClick={cancel}>Huỷ</button>
          </div>
        )}
        {st.err && (
          <div className="row">
            <span className="error small">{st.err}</span>
            {st.active && <button onClick={() => start(st.active!.config, st.active!.settings)}>Thử lại</button>}
          </div>
        )}
        {cur && <SpotView p={cur} answer={answer} act={act} />}
        {st.saveErr && <p className="error small">{st.saveErr}</p>}
      </div>
      <div>
        {cur && answer && <MiniGrid p={cur} />}
        <SessionPanel session={st.session} buyIns={st.sessionBuyIns} />
        <HistoryPanel rows={rows} signedIn={!!uid} err={historyErr} />
      </div>
    </div>
  );
}

function ConfigPanel({ draft, errors, open }: { draft: DrillConfig; errors: string[]; open: boolean }) {
  const set = (patch: Partial<DrillConfig>) => store.set({ draft: { ...draft, ...patch } });
  const toggleNode = (n: 'open' | 'call', on: boolean) => set({ nodes: on ? [...new Set([...draft.nodes, n])] : draft.nodes.filter((x) => x !== n) });
  const mode = drillMode(draft);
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
          <label key={n}><input type="checkbox" checked={draft.nodes.includes(n)} onChange={(e) => toggleNode(n, e.target.checked)} /> {NODE_LABELS[n]}</label>
        ))}
        <label title={draft.stacks === 'equal' ? 'PKO cần stack từng ghế' : ''}>
          <input type="checkbox" checked={drillPko(draft)} disabled={draft.stacks === 'equal'} onChange={(e) => set({ pko: e.target.checked })} /> PKO (bounty)
        </label>
      </div>
      {drillPko(draft) && draft.stage === 'early' && <p className="muted small">{EARLY_PKO_NOTE}</p>}
      {draft.pko && draft.stacks === 'equal' && <p className="muted small">PKO chỉ dùng với stack từng ghế: khi mọi người cùng stack, ai cũng cover nhau nên hiệu ứng bounty bị phóng đại.</p>}
      <div className="row">
        <label htmlFor="dr-hard">Tay khó (sát ngưỡng EV / biên range): <b>{Math.round(draft.hardShare * 100)}%</b></label>
        <input id="dr-hard" type="range" min={0} max={1} step={0.1} value={draft.hardShare} onChange={(e) => set({ hardShare: +e.target.value })} />
      </div>
      <p className="muted small">
        Bậc chấm (EV mất, bb; ICM quy ra bb theo giá trị chip trung bình ở bàn): Correct &lt; {gradeLimits('early').correct}bb hoặc tay hỗn hợp,
        Inaccuracy &lt; {gradeLimits('early').inaccuracy}bb, Mistake &lt; {gradeLimits('early').mistake}bb, còn lại Blunder. Bubble chặt gấp đôi
        ({gradeLimits('bubble').inaccuracy} / {gradeLimits('bubble').mistake}bb).
      </p>
    </details>
  );
}

/** Paid places of the spot's settings (satellite: seats). */
const paidPlaces = (s: TournamentSettings) => (s.eventType === 'satellite' && s.seats ? s.seats : s.payouts.length);

function SpotView({ p, answer, act }: { p: Prepared; answer: Answer | null; act: (a: DrillAction) => void }) {
  const { spot, r, deal } = p;
  const { node, labels, stacks } = r;
  const s = spot.settings;
  const n = stacks.length;
  const bounties = spot.game.bounty?.units ?? null;
  const bb1 = bounties ? bountyBb(s) : null;
  const word = playWord(node.action);
  const hero = labels[node.hero];
  const eff = node.action === 'call' ? Math.min(stacks[node.hero], stacks[node.opener]) : Math.min(stacks[node.hero], Math.max(...stacks.slice(node.hero + 1)));
  const status = (pos: number): string => {
    if (pos === node.hero) return 'bạn';
    if (node.action === 'call' && pos === node.opener) return 'shove';
    return pos < node.hero ? 'fold' : 'chờ';
  };
  return (
    <div className="dr-spot">
      <p className="small muted dr-summary">
        {DRILL_STAGE_LABELS[spot.stage]} · {tableLabel(n)} · {anteLabel(spot.game.ante)} · còn {s.playersLeft.toLocaleString('vi-VN')}/{s.fieldSize.toLocaleString('vi-VN')} người,
        {' '}{paidPlaces(s).toLocaleString('vi-VN')} giải được trả · {r.mode === 'icm' ? 'ICM' : 'chipEV'}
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
          ? <>Mọi người fold tới bạn ở <b>{hero}</b> ({fmtBb(stacks[node.hero])}bb, hiệu dụng {fmtBb(eff)}bb). Shove hay fold?</>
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
}

function lossText(s: DrillScore, pool: number): string {
  if (s.lossShare === null) return `${s.lossBb.toFixed(2)}bb`;
  return `${(s.lossPct ?? 0).toFixed(4)}% pool = ${(s.lossShare * pool).toFixed(4)} buy-in (≈ ${s.lossBb.toFixed(2)}bb)`;
}

function Feedback({ p, a }: { p: Prepared; a: Answer }) {
  const { r, deal, spot } = p;
  const { score } = a;
  const word = playWord(r.node.action);
  const hand = HAND_CLASSES[deal.cls].label;
  const freq = r.freq[deal.cls];
  const diff = r.diffBb[deal.cls];
  return (
    <div className={`dr-feedback dr-g-${score.grade}`} aria-live="polite">
      <p className="dr-grade-line">
        <span className={`dr-grade dr-g-${score.grade}`}>{GRADE_LABELS[score.grade]}</span>{' '}
        {hand}: bạn chọn <b>{score.action === 'play' ? word : 'fold'}</b>; tốt nhất là <b>{score.best === 'play' ? word : 'fold'}</b>
        {score.lossBb > 0 && <> — mất <b>{lossText(score, spot.pool)}</b></>}
      </p>
      <table className="icm-table small">
        <tbody>
          <tr><td>EV {word}</td><td className="numc">{formatEv(r, score.evPlay, spot.pool)}</td></tr>
          <tr><td>EV fold</td><td className="numc">{formatEv(r, score.evFold, spot.pool)}</td></tr>
          <tr><td>EV {word} − fold</td><td className={'numc' + (diff > 0 ? ' ok' : diff < 0 ? ' error' : '')}>{signed(diff, 2)}bb{r.mode === 'icm' ? ' (bb tương đương)' : ''}</td></tr>
          <tr><td>Solver</td><td className="numc">{word} {pct(freq, 0)} / fold {pct(1 - freq, 0)}</td></tr>
        </tbody>
      </table>
      {a.why.length > 0 && <ul className="small dr-why">{a.why.map((t) => <li key={t}>{t}</li>)}</ul>}
    </div>
  );
}

function MiniGrid({ p }: { p: Prepared }) {
  const { r, deal } = p;
  const word = playWord(r.node.action);
  return (
    <div className="panel dr-grid">
      <h3>Range {word} của {r.labels[r.node.hero]} — {HAND_CLASSES[deal.cls].label} được tô viền</h3>
      <RangeGrid range={r.shown} highlight={deal.cls} color={r.node.action === 'open' ? 'var(--raise)' : 'var(--call)'} />
      <p className="muted small">Lời giải Nash push/fold (một người call tối đa), xấp xỉ — không phải solver đầy đủ. Ô ≈ hoà EV hiển thị tần suất của solver.</p>
    </div>
  );
}

function StatsLine({ s, buyIns }: { s: DrillStats; buyIns?: number }) {
  return (
    <>
      <p className="small">
        Quyết định: <b>{s.n}</b> · Accuracy: <b>{s.accuracy.toFixed(1)}</b>/100 · EV mất: <b>{s.lossBb.toFixed(2)}bb</b> ({s.bbPer100.toFixed(1)}bb/100 quyết định)
        {s.icmN > 0 && <> · ICM: {(s.lossShare * 100).toFixed(4)}% pool{buyIns !== undefined && <> = {buyIns.toFixed(4)} buy-in</>}</>}
      </p>
      <p className="small dr-counts">
        {GRADES.map((g) => <span key={g} className={`dr-grade dr-g-${g}`}>{GRADE_LABELS[g]} {s.counts[g]}</span>)}
      </p>
    </>
  );
}

function SessionPanel({ session, buyIns }: { session: DrillRecord[]; buyIns: number }) {
  const s = useMemo(() => drillStats(session), [session]);
  return (
    <div className="panel dr-session">
      <h3>Phiên luyện tập</h3>
      <StatsLine s={s} buyIns={buyIns} />
      <p className="muted small">Accuracy tính theo EV: 100 × (1 − EV mất / EV đặt cược) — tay sát ngưỡng ít ảnh hưởng, tay rõ ràng ảnh hưởng nhiều.</p>
      <button onClick={() => store.set({ session: [], sessionBuyIns: 0, sessionId: newSessionId() })} disabled={!session.length}>Phiên mới</button>
    </div>
  );
}

const dateText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
};

function HistoryPanel({ rows, signedIn, err }: { rows: DrillHistoryRow[]; signedIn: boolean; err: string }) {
  const h = useMemo(() => historySummary(rows), [rows]);
  return (
    <div className="panel dr-history">
      <h3>Lịch sử {signedIn ? '(tài khoản)' : '(trên máy này)'}</h3>
      {!signedIn && <p className="muted small">Chưa đăng nhập: lịch sử lưu trong trình duyệt này (tối đa 500 quyết định). Đăng nhập để lưu vào tài khoản.</p>}
      {err && <p className="error small">{err}</p>}
      {rows.length === 0 ? <p className="muted small">Chưa có quyết định nào.</p> : (
        <div className="scroll-x">
          <table className="icm-table small">
            <thead><tr><th>Phiên / nhóm</th><th className="numc">Số tay</th><th className="numc">Accuracy</th><th className="numc">EV mất (bb)</th></tr></thead>
            <tbody>
              <tr><th colSpan={4}>Phiên gần đây</th></tr>
              {h.sessions.map((x) => <HistoryRow key={x.id} label={dateText(x.start)} s={x.stats} />)}
              <tr><th colSpan={4}>Theo giai đoạn</th></tr>
              {h.byStage.map((x) => <HistoryRow key={x.key} label={DRILL_STAGE_LABELS[x.key]} s={x.stats} />)}
              <tr><th colSpan={4}>Theo loại tình huống</th></tr>
              {h.byNode.map((x) => <HistoryRow key={x.key} label={NODE_LABELS[x.key]} s={x.stats} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HistoryRow({ label, s }: { label: string; s: DrillStats }) {
  return (
    <tr>
      <td>{label}</td><td className="numc">{s.n}</td><td className="numc">{s.accuracy.toFixed(1)}</td><td className="numc">{s.lossBb.toFixed(2)}</td>
    </tr>
  );
}
