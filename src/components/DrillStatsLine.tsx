// Session aggregates line and the stats table row of the tournament drill, shared by the session panel and the history
// table (DrillTab) and the session report (SessionReport, lazy chunk).
import type { ReactNode } from 'react';
import { GradeBadge } from './GradeBadge';
import { fmtSecs } from './display';
import { Term } from './Term';
import { DrillStats, GRADES, GOOD_LABEL } from '../lib/drill';
import { fmtBuyIns, fmtFloor, pctShare } from '../lib/format';

/** Name of the EV-loss rate (D-4): EV lost per 100 decisions (quyết định). */
export const EV_RATE = 'EV mất /100 QĐ';
/** Accuracy as shown everywhere (D-4): an integer out of 100, rounded down (fmtFloor: never shows a threshold not reached). */
export const accText = (s: Pick<DrillStats, 'accuracy'>) => fmtFloor(s.accuracy);
/** Decisions from which the EV-loss rate per 100 is shown: below, one hand would read as "109bb /100 QĐ" (ux D-4). */
export const RATE_MIN_N = 10;

export function StatsLine({ s, buyIns, minN = 1 }: { s: DrillStats; buyIns?: number; /** Decisions from which the accuracy is shown. */ minN?: number }) {
  const modes = modesText(s);
  return (
    <>
      <p className="small">
        {/* No decision yet: dashes, not a perfect score (UX-1 B-52). */}
        Quyết định: <b>{s.n}</b> · <Term id="accuracy">Accuracy</Term>: <b>{s.n >= minN ? accText(s) : '—'}</b>{s.n >= minN && '/100'} · <Term id="ev-loss">EV mất</Term>: <b>{s.n ? `${s.lossBb.toFixed(2)}bb` : '—'}</b>
        {/* D-4: one name for the loss rate (the old bb-per-100 label read as a win rate), in the same item from RATE_MIN_N on. */}
        {s.n >= RATE_MIN_N && <> ({s.bbPer100.toFixed(1)}bb /100 QĐ)</>}
        {s.icmN > 0 && <> · ICM: {pctShare(s.lossShare)}{' '}<Term id="pool">pool</Term>{buyIns !== undefined && <> = {fmtBuyIns(buyIns)} buy-in</>}</>}
      </p>
      {s.n > 0 && (
        <p className="small dr-good">
          <Term id="grades">{GOOD_LABEL}</Term>: <b>{fmtFloor(s.goodPct)}%</b>
          {s.hardN > 0 && <> · <Term id="hard-hand">Tay khó</Term>: <b>{fmtFloor(s.hardGoodPct)}%</b> {GOOD_LABEL} ({s.hardN} tay)</>}
        </p>
      )}
      {modes && <p className="small dr-modes-stats">{modes}</p>}
      <p className="small dr-counts">
        {GRADES.map((g) => <GradeBadge key={g} grade={g}>{s.counts[g]}</GradeBadge>)}
      </p>
    </>
  );
}

/**
 * RNG / speed stats (T-B): "Đúng tần suất x/y tay hỗn hợp · Thời gian TB: 3.2 s · Hết giờ: n" (parts with data only).
 * The mean time of the timed answers is added when untimed answers (replays, no timebank) are mixed in (QA T-B R-4); the
 * EV lost to timeouts and the EV lost without them when timeouts cost EV (QA T-B P-5: the loss of a hand never played).
 */
export const modesText = (s: DrillStats): string => [
  s.mixedN > 0 && `Đúng tần suất ${s.mixedFollowed}/${s.mixedN} tay hỗn hợp`,
  s.msN > 0 && `Thời gian TB: ${fmtSecs(s.msSum / s.msN)}${s.timedMsN > 0 && s.timedMsN < s.msN ? ` (có timebank: ${fmtSecs(s.timedMsSum / s.timedMsN)})` : ''}`,
  s.timedN > 0 && `Hết giờ: ${s.timeouts}${s.timeoutLossBb > 0
    ? ` (mất ${s.timeoutLossBb.toFixed(2)}bb; EV mất không tính hết giờ: ${Math.max(0, s.lossBb - s.timeoutLossBb).toFixed(2)}bb)` : ''}`,
].filter(Boolean).join(' · ');

/**
 * A stats table row: label, decisions, accuracy, Best/Correct % (`good`), EV lost (bb), then `children` (extra cells,
 * e.g. the history's "Báo cáo" cell).
 */
export function StatsRow({ label, s, good, children }: { label: string; s: DrillStats; good?: boolean; children?: ReactNode }) {
  return (
    <tr>
      <td>{label}</td><td className="numc">{s.n}</td><td className="numc">{accText(s)}</td>
      {good && <td className="numc">{fmtFloor(s.goodPct)}%</td>}
      <td className="numc">{s.lossBb.toFixed(2)}</td>{children}
    </tr>
  );
}

/** A breakdown table of a session report (nothing without rows). */
export function GroupTable({ title, rows }: { title: string; rows: readonly { key: string; label: string; stats: DrillStats }[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h4>{title}</h4>
      <div className="scroll-x">
        <table className="icm-table small">
          <thead>
            <tr><th>Nhóm</th><th className="numc">Số QĐ</th><th className="numc">Accuracy /100</th><th className="numc">{GOOD_LABEL}</th><th className="numc">EV mất (bb)</th></tr>
          </thead>
          <tbody>
            {rows.map((g) => <StatsRow key={g.key} label={g.label} s={g.stats} good />)}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Replay items skipped (record does not rebuild, or no longer a real decision under the current settings). */
export const SKIPPED_NOTE = (s: number) => `Bỏ qua ${s} tình huống: với thiết lập hiện tại không còn là quyết định thật.`;
