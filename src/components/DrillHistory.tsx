// Drill history panel (B-6; T-4: "Báo cáo" per recent session). Own lazy chunk: below the fold, its rows load
// asynchronously anyway, and it keeps the DrillTab chunk within its size budget.
import { ReactNode, useMemo } from 'react';
import type { DrillHistoryRow } from '../lib/db';
import { DRILL_STAGE_LABELS, DrillStats, historySummary, NODE_LABELS } from '../lib/drill';
import { dateText } from './DrillStatsLine';

export default function HistoryPanel({ rows, signedIn, err, onReport }: {
  rows: DrillHistoryRow[]; signedIn: boolean; err: string; onReport: (sessionId: string) => void;
}) {
  const h = useMemo(() => historySummary(rows), [rows]);
  return (
    <div className="panel dr-history">
      <h3>Lịch sử {signedIn ? '(tài khoản)' : '(trên máy này)'}</h3>
      {!signedIn && <p className="muted small">Chưa đăng nhập: lịch sử lưu trong trình duyệt này (tối đa 500 quyết định). Đăng nhập để lưu vào tài khoản.</p>}
      {err && <p className="error small">{err}</p>}
      {rows.length === 0 ? <p className="muted small">Chưa có quyết định nào.</p> : (
        <div className="scroll-x">
          <table className="icm-table small">
            <thead><tr><th>Phiên / nhóm</th><th className="numc">Số tay</th><th className="numc">Accuracy</th><th className="numc">EV mất (bb)</th><th /></tr></thead>
            <tbody>
              <tr><th colSpan={5}>Phiên gần đây</th></tr>
              {h.sessions.map((x) => (
                <HistoryRow key={x.id} label={dateText(x.start)} s={x.stats}>
                  <button className="small" onClick={() => onReport(x.id)}>Báo cáo</button>
                </HistoryRow>
              ))}
              <tr><th colSpan={5}>Theo giai đoạn</th></tr>
              {h.byStage.map((x) => <HistoryRow key={x.key} label={DRILL_STAGE_LABELS[x.key]} s={x.stats} />)}
              <tr><th colSpan={5}>Theo loại tình huống</th></tr>
              {h.byNode.map((x) => <HistoryRow key={x.key} label={NODE_LABELS[x.key]} s={x.stats} />)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HistoryRow({ label, s, children }: { label: string; s: DrillStats; children?: ReactNode }) {
  return (
    <tr>
      <td>{label}</td><td className="numc">{s.n}</td><td className="numc">{s.accuracy.toFixed(1)}</td><td className="numc">{s.lossBb.toFixed(2)}</td><td>{children}</td>
    </tr>
  );
}
