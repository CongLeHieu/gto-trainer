// Session aggregates line of the tournament drill, shared by the session panel (DrillTab) and the session report
// (SessionReport, lazy chunk).
import { DrillStats, GRADES, GRADE_LABELS } from '../lib/drill';

export function StatsLine({ s, buyIns }: { s: DrillStats; buyIns?: number }) {
  return (
    <>
      <p className="small">
        Quyết định: <b>{s.n}</b> · Accuracy: <b>{s.accuracy.toFixed(1)}</b>/100 · EV mất: <b>{s.lossBb.toFixed(2)}bb</b> ({s.bbPer100.toFixed(1)}bb/100 quyết định)
        {s.icmN > 0 && <> · ICM: {(s.lossShare * 100).toFixed(4)}% pool{buyIns !== undefined && <> = {buyIns.toFixed(4)} buy-in</>}</>}
      </p>
      {s.n > 0 && (
        <p className="small dr-good">
          Best/Correct: <b>{s.goodPct.toFixed(0)}%</b>
          {s.hardN > 0 && <> · Tay khó: <b>{((100 * s.hardGood) / s.hardN).toFixed(0)}%</b> Best/Correct ({s.hardN} tay)</>}
        </p>
      )}
      <p className="small dr-counts">
        {GRADES.map((g) => <span key={g} className={`dr-grade dr-g-${g}`}>{GRADE_LABELS[g]} {s.counts[g]}</span>)}
      </p>
    </>
  );
}

/** Local date and time of an ISO timestamp (the raw string when it does not parse). */
export const dateText = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
};

/** Replay items skipped (record does not rebuild, or no longer a real decision under the current settings). */
export const SKIPPED_NOTE = (s: number) => `Bỏ qua ${s} tình huống: với thiết lập hiện tại không còn là quyết định thật.`;
