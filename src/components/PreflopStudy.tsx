// Preflop Study 15–60bb (B-42, docs/PREFLOP.md §4): one opener sub-game of the tournament settings at a uniform stack,
// solved on demand in the worker (cached there per opener), studied hand by hand — action mix per class, EV of every
// action vs fold, equity vs the opener's range, range summary. chipEV only; postflop is approximated ("xấp xỉ").
// The node logic and texts are in lib/preflopStudy.ts; this file is its own lazy chunk.
import { memo, useEffect, useMemo, useRef } from 'react';
import './preflop.css';
import { useOpenSettings, useTournamentSettings } from './TournamentSettings';
import { fmtBb, fmtSecs, pct, PF_COLORS } from './display';
import { moduleStore } from './moduleStore';
import { computeLatest } from '../lib/compute';
import { lru } from '../lib/lru';
import { HAND_CLASSES } from '../lib/hands';
import { PfAction, preflopGameErrors, preflopKey } from '../lib/preflop';
import {
  actionLabel, fmtEvBb, nodeSolution, nodeTitle, PF_MAX_STACK, PF_MIN_STACK, PF_PUSHFOLD_MAX, PF_QUICK_STACKS, PreflopChoice,
  preflopGameFromSettings, PreflopNode, PreflopNodeKind, preflopNode, preflopReport, PreflopReport, settingsHeroPosition, summaryText,
} from '../lib/preflopStudy';
import { positionLabels } from '../lib/pushfoldMulti';
import { HAND_FILTERS, HandFilter, matchesFilter } from '../lib/study';
import { anteLabel, EVENT_LABELS, hasBounty, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { PreflopSolution } from '../lib/worker';

/** The push/fold Study spot matching a preflop node (§4.5). */
export interface PushFoldLink { stackBb: number; action: 'open' | 'call'; heroFromBb: number; openerFromBb: number }

const WHY = 'Sau flop không được giải mà ước lượng bằng hệ số hiện thực hoá equity.';
const NODES: [PreflopNodeKind, string][] = [['rfi', 'Mở bài (RFI)'], ['vsRaise', 'Gặp open raise'], ['vsJam', 'Gặp open all-in']];

interface Solved { key: string; node: PreflopNode; res: PreflopSolution }

// Module-level: kept while the view is unmounted; a running solve still lands here.
const store = moduleStore({
  choice: { stackBb: 25, kind: 'rfi', heroFromBb: null, openerFromBb: null } as PreflopChoice,
  filter: 'all' as HandFilter,
  solved: null as Solved | null,
  progress: null as [number, number] | null,
  err: '',
  /** Key of the latest request and its controller (Huỷ aborts it in the worker). */
  running: null as { key: string; ctl: AbortController } | null,
  /** A cancelled request is not started again automatically (until the spot changes). */
  cancelledKey: '',
  /** "Vì sao xấp xỉ?" panel: open the first time, then as the user left it. */
  whyOpen: true,
});
type State = ReturnType<typeof store.get>;
const done = (patch: Partial<State> = {}) => store.set({ running: null, progress: null, ...patch });
let autoTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * Sub-games solved this session (main-thread copy of the worker's answers) and the key the view currently wants: a
 * result that lands after the user moved on is kept here but not shown; going back to it needs no request.
 */
const recent = lru<string, Solved>(8);
let wantedKey = '';

/** Hand under the pointer / focus and the clicked hand: read only by the grid and the detail (hover re-renders them only). */
const focus = moduleStore({ hover: -1, selected: -1 });
const setHover = (hover: number) => focus.set({ hover });
function useFocused(): number {
  const { hover, selected } = focus.use();
  return hover >= 0 ? hover : selected;
}

const update = (patch: Partial<PreflopChoice>) => store.set({ choice: { ...store.get().choice, ...patch } });

export function PreflopStudy({ onOpenPushFold }: { onOpenPushFold: (link: PushFoldLink) => void }) {
  const settings = useTournamentSettings();
  const { choice, filter, solved, progress, err, running, cancelledKey, whyOpen } = store.use();
  const n = settings.tableSize;
  const game = useMemo(() => preflopGameFromSettings(settings, choice.stackBb), [settings, choice.stackBb]);
  const node = useMemo(() => preflopNode(n, choice, settingsHeroPosition(settings, n)), [n, choice, settings]);
  const errors = useMemo(() => preflopGameErrors(game), [game]);
  const key = useMemo(() => preflopKey(game, node.opener), [game, node.opener]);

  const solve = () => {
    clearTimeout(autoTimer);
    const st = store.get();
    if (errors.length || st.running?.key === key) return;
    const ctl = new AbortController();
    const solvedNode = node;
    store.set({ running: { key, ctl }, err: '', progress: null, cancelledKey: '' });
    computeLatest<PreflopSolution>('preflop', { kind: 'preflop', game, opener: node.opener }, ({ result, error }) => {
      const current = wantedKey === key;
      if (error !== undefined) return done(current ? { err: workerErrorMessage(error) } : {});
      const s: Solved = { key, node: solvedNode, res: result };
      recent.set(key, s);
      done(current ? { solved: s } : {});
    }, { onProgress: (d, t) => store.set({ progress: [d, t] }), signal: ctl.signal });
  };
  const abort = () => {
    running?.ctl.abort();
    done({ cancelledKey: key });
  };

  // Solved as soon as the opener sub-game changes (debounced for the stack slider); switching hero among the responders
  // of the same opener, or vs raise ↔ vs all-in, keeps the key: no new solve.
  const lastBb = useRef(choice.stackBb);
  useEffect(() => {
    const slider = lastBb.current !== choice.stackBb;
    lastBb.current = choice.stackBb;
    wantedKey = key;
    const st = store.get();
    const hit = recent.get(key);
    if (hit) {
      if (st.solved !== hit) store.set({ solved: hit, err: '' });
      return;
    }
    if (errors.length || st.running?.key === key || st.cancelledKey === key) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(solve, slider ? 250 : 0);
    return () => clearTimeout(autoTimer);
  }, [key, errors.length, cancelledKey]);

  const fresh = solved?.key === key;
  const shownNode = fresh ? node : solved?.node;
  const report = useMemo(() => (solved && shownNode && nodeSolution(solved.res, shownNode) ? preflopReport(null, solved.res, shownNode, solved.res.equities) : null),
    [solved, shownNode]);

  return (
    <div>
      <div className="panel pfs-spot">
        <h2>Study — Preflop 15–60bb <span className="pf-approx" title={WHY}>xấp xỉ</span></h2>
        <SettingsLine settings={settings} />
        <Notices settings={settings} />
        <Controls n={n} node={node} choice={choice} />
        {choice.stackBb <= PF_PUSHFOLD_MAX && (
          <p className="small pf-pushfold-note">
            Ở {fmtBb(choice.stackBb)}bb 3-bet nhỏ chỉ có khi ≤ 1/3 stack; phần all-in / fold được giải chính xác. Study push/fold (chỉ all-in / fold, có ICM + bounty) cho cùng spot:{' '}
            <button onClick={() => onOpenPushFold({
              stackBb: choice.stackBb, action: node.kind === 'rfi' ? 'open' : 'call', heroFromBb: n - 1 - node.hero, openerFromBb: n - 1 - node.opener,
            })}>Mở Study push/fold {fmtBb(choice.stackBb)}bb</button>
          </p>
        )}
        <div className="row">
          {running ? (
            <>
              <span className="muted small pf-status" role="status">Đang giải… {progress ? `${progress[0]}/${progress[1]} vòng lặp` : ''}</span>
              <button onClick={abort}>Huỷ</button>
            </>
          ) : (!fresh || cancelledKey === key) && !errors.length && <button className="primary" onClick={solve}>Solve</button>}
        </div>
        {errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {err && <p className="error">{err}</p>}
      </div>
      {report && solved && <Results r={report} res={solved.res} stale={!fresh} filter={filter} />}
      <details className="panel pfs-why" open={whyOpen} onToggle={(e) => store.set({ whyOpen: e.currentTarget.open })}>
        <summary>Vì sao xấp xỉ?</summary>
        <ul className="muted small">
          <li>{WHY} Người có vị trí nhận 105% equity, không vị trí 88% (±2–4% theo loại tay: đôi, đồng chất, khác chất), tiến dần về 100% khi SPR thấp. Đây là giả định của chúng tôi, chưa phải solver postflop.</li>
          <li>Các nhánh all-in tính chính xác (equity all-in 169×169, hoà chia pot, card removal giữa người open và người theo).</li>
          <li>Mô hình một người theo: người đầu tiên vào pot (3-bet / all-in, hoặc BB call) kết thúc lượt, người sau fold (không squeeze, không pot nhiều người). Vì vậy chỉ BB được call (flat); các vị trí khác chỉ fold / 3-bet / all-in. BB defend có thể quá rộng: hệ số hiện thực hoá chưa phụ thuộc sức mạnh tay.</li>
          <li>Sau 3-bet, người open chỉ có fold / call / all-in. Chỉ chipEV (chưa ICM / bounty). Solver postflop thật: Giai đoạn 4.</li>
        </ul>
      </details>
    </div>
  );
}

function SettingsLine({ settings }: { settings: TournamentSettings }) {
  const openSettings = useOpenSettings();
  const n = settings.tableSize;
  const o = settings.open.openBb;
  return (
    <p className="small pf-settings">
      {tableLabel(n)} · {anteLabel(settings.ante)} · open {fmtBb(o)}bb{n >= 3 ? ` · SB open ${fmtBb(o + 1)}bb (chỉ raise)` : ' (SB/BTN)'}{' '}
      <button className="link small" onClick={() => openSettings()}>Thiết lập giải</button>
    </p>
  );
}

function Notices({ settings }: { settings: TournamentSettings }) {
  const icm = settings.stage !== 'early' && settings.stage !== 'mid';
  const bounty = hasBounty(settings.eventType);
  return (
    <>
      {(icm || bounty) && (
        <p className="warn small pf-notice">
          Thiết lập giải: {[icm ? STAGE_LABELS[settings.stage] : '', bounty ? EVENT_LABELS[settings.eventType] : ''].filter(Boolean).join(', ')} — kết quả ở đây là chipEV, chưa tính ICM / bounty (đợt sau). Với ≤ 20bb dùng Study push/fold.
        </p>
      )}
      {settings.open.sb === 'limpRaise' && settings.tableSize >= 3 && <p className="muted small pf-notice">SB chỉ raise trong đợt này (limp sẽ có sau).</p>}
    </>
  );
}

function Controls({ n, node, choice }: { n: number; node: PreflopNode; choice: PreflopChoice }) {
  const labels = positionLabels(n);
  const heroes = node.kind === 'rfi' ? labels.slice(0, n - 1).map((l, p) => [l, p] as const) : labels.slice(1).map((l, i) => [l, i + 1] as const);
  return (
    <>
      <div className="row">
        <label htmlFor="pfs-stack">Stack mỗi người: <b>{fmtBb(choice.stackBb)} bb</b></label>
        <input id="pfs-stack" type="range" min={PF_MIN_STACK} max={PF_MAX_STACK} step={1} value={choice.stackBb} onChange={(e) => update({ stackBb: +e.target.value })} />
        <span role="group" aria-label="Stack nhanh">
          {PF_QUICK_STACKS.map((s) => (
            <button key={s} className={choice.stackBb === s ? 'active' : ''} aria-pressed={choice.stackBb === s} onClick={() => update({ stackBb: s })}>{s}</button>
          ))}
        </span>
      </div>
      <div className="row" role="radiogroup" aria-label="Tình huống">
        {NODES.map(([k, l]) => (
          <label key={k}><input type="radio" name="pfs-node" checked={choice.kind === k} onChange={() => update({ kind: k })} /> {l}</label>
        ))}
      </div>
      <div className="row">
        <label>Vị trí hero{' '}
          <select aria-label="Vị trí hero" value={n - 1 - node.hero} onChange={(e) => update({ heroFromBb: +e.target.value, openerFromBb: null })}>
            {heroes.map(([l, p]) => <option key={l} value={n - 1 - p}>{l}</option>)}
          </select>
        </label>
        {node.kind !== 'rfi' && (
          <label>Người open{' '}
            <select aria-label="Người open" value={n - 1 - node.opener} onChange={(e) => update({ openerFromBb: +e.target.value })}>
              {labels.slice(0, node.hero).map((l, p) => <option key={l} value={n - 1 - p}>{l}</option>)}
            </select>
          </label>
        )}
      </div>
    </>
  );
}

interface ResultsProps { r: PreflopReport; res: PreflopSolution; stale: boolean; filter: HandFilter }

const Results = memo(function Results({ r, res, stale, filter }: ResultsProps) {
  const inFilter = useMemo(() => HAND_CLASSES.map((h) => matchesFilter(h, filter)), [filter]);
  const opener = r.labels[r.node.opener];
  return (
    <div className="panel pfs-results">
      {stale && <p className="warn small">Tình huống đã thay đổi — đang hiển thị lời giải trước.</p>}
      <h3 className="pf-title">{nodeTitle(r)} <span className="pf-approx" title={WHY}>xấp xỉ</span></h3>
      {r.rare ? (
        <p className="small st-rare" role="note">
          {opener} gần như không open {r.node.kind === 'vsRaise' ? 'raise' : 'all-in'} ở {fmtBb(r.stackBb)}bb ({(r.openerFreq * 100).toFixed(2)}% tay) — tình huống hiếm.
          {r.node.kind === 'vsRaise' ? ' Thử Gặp open all-in hoặc stack sâu hơn.' : ' Thử Gặp open raise hoặc stack nông hơn.'}
        </p>
      ) : <>
        <p className="small pf-summary">{summaryText(r)}</p>
        <div className="row" role="group" aria-label="Lọc tay bài">
          {HAND_FILTERS.map(([f, l]) => (
            <button key={f} className={filter === f ? 'active' : ''} aria-pressed={filter === f} onClick={() => store.set({ filter: f })}>{l}</button>
          ))}
        </div>
        <Grid r={r} inFilter={inFilter} />
        <Legend r={r} />
        <Detail r={r} />
      </>}
      <p className="small muted pf-footer">
        Exploitability {res.exploitability.toFixed(4)} bb / lượt tới {opener} · {res.iterations} vòng lặp · {fmtSecs(res.ms)}{res.cached ? ' (cache)' : ''}
        {!res.converged && ` — chưa đạt mục tiêu ${res.target} bb`}
      </p>
    </div>
  );
});

function Legend({ r }: { r: PreflopReport }) {
  return (
    <p className="small pf-legend">
      {r.actions.map((a, i) => (
        <span key={a} className="pf-legend-item"><span className="nc-swatch" style={{ background: PF_COLORS[a] }} /> {actionLabel(r.node.kind, a, r.sizes[i])}</span>
      ))}
      <span className="muted"> · rê chuột / chạm để xem chi tiết</span>
    </p>
  );
}

interface CellData { label: string; bars: { a: PfAction; f: number }[]; aria: string }

function Grid({ r, inFilter }: { r: PreflopReport; inFilter: boolean[] }) {
  const shown = useFocused();
  const cells = useMemo(() => HAND_CLASSES.map(({ index: h, label }): CellData => {
    const bars = r.actions.map((a, i) => ({ a, f: r.freq[i][h] })).filter((b) => b.f > 0);
    return { label, bars, aria: `${label}: ${bars.map((b) => `${actionLabel(r.node.kind, b.a)} ${Math.round(b.f * 100)}%`).join(', ')}` };
  }), [r]);
  return (
    <div className="grid pf-grid" onMouseLeave={() => setHover(-1)}>
      {cells.map((c, h) => <Cell key={h} h={h} c={c} dim={!inFilter[h]} hl={shown === h} />)}
    </div>
  );
}

const Cell = memo(function Cell({ h, c, dim, hl }: { h: number; c: CellData; dim: boolean; hl: boolean }) {
  return (
    <button
      type="button" className={'cell pf-cell' + (dim ? ' st-dim' : '') + (hl ? ' hl' : '')} aria-label={c.aria} title={c.aria}
      onMouseEnter={() => setHover(h)} onFocus={() => setHover(h)} onBlur={() => setHover(-1)} onClick={() => focus.set({ selected: h })}
    >
      <span className="pf-bars" aria-hidden="true">
        {c.bars.map((b) => <span key={b.a} style={{ width: `${b.f * 100}%`, background: PF_COLORS[b.a] }} />)}
      </span>
      <span className="pf-hand">{c.label}</span>
    </button>
  );
});

function Detail({ r }: { r: PreflopReport }) {
  const h = useFocused();
  if (h < 0) return <p className="small muted pf-detail">Rê chuột hoặc chạm vào một ô để xem tần suất và EV của từng hành động.</p>;
  const hand = HAND_CLASSES[h];
  const eq = r.equityVsOpener?.[h];
  return (
    <div className="pf-detail" aria-live="polite">
      <div className="scroll-x">
        <table className="icm-table st-table">
          <thead>
            <tr><th>{hand.label} ({hand.combos.length} combo)</th><th className="numc">Tần suất</th><th className="numc">EV (so với fold)</th><th /></tr>
          </thead>
          <tbody>
            {r.actions.map((a, i) => (
              <tr key={a}>
                <td><span className="nc-swatch" style={{ background: PF_COLORS[a] }} /> {actionLabel(r.node.kind, a, r.sizes[i])}</td>
                <td className="numc">{pct(r.freq[i][h], 1)}</td>
                <td className={'numc' + (r.evVsFold[i][h] > 0 ? ' ok' : r.evVsFold[i][h] < 0 ? ' error' : '')}>{fmtEvBb(r.evVsFold[i][h])}</td>
                <td>{r.best[h] === i ? '★ tốt nhất' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.node.kind !== 'rfi' && (
        <p className="small">
          Equity vs range {r.node.kind === 'vsRaise' ? 'open' : 'all-in'} của {r.labels[r.node.opener]}: <b>{eq !== undefined && Number.isFinite(eq) ? pct(eq, 1) : '—'}</b>
          <span className="muted"> (all-in equity, card removal)</span>
        </p>
      )}
    </div>
  );
}
