import { useState } from 'react';
import { RangeGrid } from './RangeGrid';
import { compute } from '../lib/compute';
import { rangePercent } from '../lib/hands';
import type { PushFoldResult } from '../lib/pushfold';

export function SolverTab() {
  const [stack, setStack] = useState(10);
  const [res, setRes] = useState<PushFoldResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const solve = async () => {
    setProgress(0);
    const r = await compute<PushFoldResult>({ kind: 'pushfold', stack, iterations: 500 }, setProgress);
    setRes(r);
    setProgress(null);
  };

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Solver Nash heads-up push/fold: SB all-in hoặc fold, BB call hoặc fold. Dùng ma trận equity 169×169 (Monte Carlo, có tính card removal) + fictitious play.
          Lần chạy đầu cần dựng ma trận (~vài giây), các lần sau tức thì.
        </p>
        <div className="row">
          <label>Effective stack: <b>{stack} bb</b></label>
          <input type="range" min={1} max={30} step={0.5} value={stack} onChange={(e) => setStack(+e.target.value)} />
          <button className="primary" disabled={progress !== null} onClick={solve}>
            {progress !== null ? `Đang dựng ma trận ${(progress * 100).toFixed(0)}%` : 'Solve'}
          </button>
        </div>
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
          <p className="muted small">EV của SB: {res.sbEV >= 0 ? '+' : ''}{res.sbEV.toFixed(3)} bb/hand (so với stack trước khi post blind).</p>
        </div>
      )}
    </div>
  );
}
