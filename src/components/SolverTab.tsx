import { ComponentType, lazy, Suspense } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { RangeGrid } from './RangeGrid';
import { MultiPushFold } from './MultiPushFold';
import { moduleStore } from './moduleStore';
import { compute } from '../lib/compute';
import { rangePercent } from '../lib/hands';
import { DEFAULT_ITERATIONS } from '../lib/pushfold';
import { workerErrorMessage } from '../lib/workerError';
import type { PushFoldSolution } from '../lib/worker';

const MAX_STACK = 20;
const WARN_STACK = 15;

// The Nash chart view is its own chunk (only loaded when opened). React.lazy caches a failed import for good, so a
// failed load (offline, or a redeploy replaced the hashed chunk) replaces it with a fresh lazy component: the next
// open of the view retries the chunk (QA B-4 R-1).
const loadChartView = (): Promise<{ default: ComponentType }> => import('./NashChart').then(
  (m) => ({ default: m.NashChartView }),
  (e) => { NashChartView = lazy(loadChartView); throw e; },
);
let NashChartView = lazy(loadChartView);

// Kept while the tab is unmounted (switching tabs).
type View = 'multi' | 'hu' | 'chart';
const viewStore = moduleStore({ view: 'multi' as View, /** Bumped by every click on "Nash chart": remounts its error boundary (retry). */ chartOpen: 0 });
const setView = (view: View) => viewStore.set({ view });

/** The chart view with its own error boundary: a failure there leaves the view selector usable ("Thử lại" goes back to the multi view; opening "Nash chart" again retries). */
function ChartView({ attempt }: { attempt: number }) {
  return (
    <ErrorBoundary key={attempt} format={(e) => workerErrorMessage(e.message, 'Nash chart')} onReset={() => setView('multi')}>
      <Suspense fallback={<p className="muted">Đang tải…</p>}><NashChartView /></Suspense>
    </ErrorBoundary>
  );
}

export function SolverTab() {
  const { view, chartOpen } = viewStore.use();
  return (
    <div>
      <div className="row" role="group" aria-label="Chế độ solver">
        <button className={view === 'multi' ? 'active' : ''} aria-pressed={view === 'multi'} onClick={() => setView('multi')}>Nhiều người (theo thiết lập giải)</button>
        <button className={view === 'hu' ? 'active' : ''} aria-pressed={view === 'hu'} onClick={() => setView('hu')}>Heads-up (HU)</button>
        <button className={view === 'chart' ? 'active' : ''} aria-pressed={view === 'chart'} onClick={() => viewStore.set({ view: 'chart', chartOpen: chartOpen + 1 })}>Nash chart</button>
      </div>
      {view === 'multi' ? <MultiPushFold /> : view === 'hu' ? <HuSolver /> : <ChartView attempt={chartOpen} />}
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
          Solver Nash heads-up push/fold: SB all-in hoặc fold, BB call hoặc fold, không có ante. Dùng ma trận equity 169×169 tính trước
          (Monte Carlo{res && ` ${res.samplesPerPair.toLocaleString()} mẫu mỗi cặp`}, có tính card removal) + fictitious play {DEFAULT_ITERATIONS} vòng.
          Push/fold chỉ là mô hình xấp xỉ hợp lý khi stack ≤ {WARN_STACK}bb; stack sâu hơn thì min-raise/limp tốt hơn.
        </p>
        <div className="row">
          <label>Effective stack (stack hiệu dụng): <b>{stack} bb</b></label>
          <input type="range" min={1} max={MAX_STACK} step={0.5} value={stack} onChange={(e) => setStack(+e.target.value)} />
          <button className="primary" disabled={busy} onClick={solve}>{busy ? 'Đang giải…' : 'Solve'}</button>
        </div>
        {stack > WARN_STACK && <p className="error small">Cảnh báo: trên {WARN_STACK}bb, push/fold thuần bỏ lỡ nhiều EV so với chiến lược thực tế (min-raise, limp).</p>}
        {err && <p className="error">{err}</p>}
      </div>
      {res && (
        <div className="two-col">
          <div>
            <h3>SB shove — {rangePercent(res.push).toFixed(1)}% ({res.stack}bb)</h3>
            <RangeGrid range={res.push} color="var(--raise)" />
          </div>
          <div>
            <h3>BB call — {rangePercent(res.call).toFixed(1)}%</h3>
            <RangeGrid range={res.call} color="var(--call)" />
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
