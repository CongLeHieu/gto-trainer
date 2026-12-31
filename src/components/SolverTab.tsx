import { ErrorBoundary } from './ErrorBoundary';
import { PUSH_FOLD_REAL_BB, PUSH_FOLD_REAL_NOTE } from '../lib/study';
import { lazyRetry, Loading } from './lazyRetry';
import { RangeGrid } from './RangeGrid';
import { MultiPushFold } from './MultiPushFold';
import { GridPlaceholder } from './GridPlaceholder';
import { moduleStore } from './moduleStore';
import { compute } from '../lib/compute';
import { rangePercent } from '../lib/hands';
import { DEFAULT_ITERATIONS } from '../lib/pushfold';
import { workerErrorMessage } from '../lib/workerError';
import { fmtInt } from '../lib/format';
import type { PushFoldSolution } from '../lib/worker';
import { Term } from './Term';

const MAX_STACK = 20;
const WARN_STACK = PUSH_FOLD_REAL_BB;

// The Nash chart view is its own chunk (only loaded when opened); a failed load is retried by "Thử lại" (QA B-4 R-1).
const NashChartView = lazyRetry(() => import('./NashChart').then((m) => ({ default: m.NashChartView })));

// Kept while the tab is unmounted (switching tabs).
type View = 'multi' | 'hu' | 'chart';
const viewStore = moduleStore({ view: 'multi' as View });
const VIEWS: [View, string][] = [['multi', 'Nhiều người (theo thiết lập giải)'], ['hu', 'Heads-up (HU)'], ['chart', 'Nash chart']];

export function SolverTab() {
  const { view } = viewStore.use();
  return (
    <div>
      <h2 className="view-title">Bảng push/fold</h2>
      <div className="row" role="group" aria-label="Chế độ solver">
        {VIEWS.map(([v, label]) => (
          <button key={v} className={view === v ? 'active' : ''} aria-pressed={view === v} onClick={() => viewStore.set({ view: v })}>{label}</button>
        ))}
      </div>
      {view === 'multi' ? <MultiPushFold /> : view === 'hu' ? <HuSolver /> : (
        // Own error boundary: a failure in the chart view leaves the view selector usable.
        <ErrorBoundary>
          <Loading fallback={<p className="muted">Đang tải…</p>}><NashChartView /></Loading>
        </ErrorBoundary>
      )}
    </div>
  );
}

// Module-level: the HU result and a running solve survive tab switches and the HU / multi toggle (QA B-3 R-6).
const hu = moduleStore({ stack: 10, res: null as PushFoldSolution | null, busy: false, err: '' });

function HuSolver() {
  const { stack, res, busy, err } = hu.use();
  const setStack = (v: number) => hu.set({ stack: v });

  const solve = async () => {
    hu.set({ busy: true, err: '' });
    try {
      hu.set({ res: await compute<PushFoldSolution>({ kind: 'pushfold', stack, iterations: DEFAULT_ITERATIONS }) });
    } catch (e) {
      hu.set({ err: workerErrorMessage((e as Error).message) });
    } finally {
      hu.set({ busy: false });
    }
  };

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Heads-up cuối giải, chỉ có blind (SB shove hoặc fold, BB call hoặc fold) — mô hình tham khảo; bàn có ante, ICM hoặc PKO: dùng "Nhiều người (theo thiết lập giải)". Dùng ma trận equity 169×169 tính trước
          (Monte Carlo{res && ` ${fmtInt(res.samplesPerPair)} mẫu mỗi cặp`}, có tính card removal) + fictitious play {DEFAULT_ITERATIONS} vòng.
          Push/fold sát bàn thật khi <Term id="effective-stack">stack hiệu dụng</Term> ≤ {WARN_STACK}bb; stack sâu hơn thì min-raise/limp tốt hơn.
        </p>
        <div className="row">
          <label htmlFor="hu-stack">Stack hiệu dụng: <b>{stack} bb</b></label>
          <input id="hu-stack" type="range" min={1} max={MAX_STACK} step={0.5} value={stack} onChange={(e) => setStack(+e.target.value)} />
          <button className="primary" disabled={busy} onClick={solve}>{busy ? 'Đang giải…' : 'Giải'}</button>
        </div>
        {stack > WARN_STACK && <p className="warn small">{PUSH_FOLD_REAL_NOTE}</p>}
        {err && <p className="error">{err}</p>}
      </div>
      {!res && (
        <div className="two-col">
          <GridPlaceholder title="SB shove" />
          <GridPlaceholder title="BB call" />
        </div>
      )}
      {res && (
        <div className="two-col">
          <div>
            <h3>SB shove — {rangePercent(res.push).toFixed(1)}% ({res.stack}bb)</h3>
            <RangeGrid range={res.push} label="Range shove của SB" action="shove" />
          </div>
          <div>
            <h3>BB call — {rangePercent(res.call).toFixed(1)}%</h3>
            <RangeGrid range={res.call} label="Range call của BB" action="call" />
          </div>
          <p className="muted small">
            EV của SB: {res.sbEV >= 0 ? '+' : ''}{res.sbEV.toFixed(3)} bb/hand, tính từ stack trước khi post blind (fold ngay = −0.5bb,
            tức hơn fold ngay {(res.sbEV + 0.5).toFixed(3)}bb).
          </p>
        </div>
      )}
    </div>
  );
}
