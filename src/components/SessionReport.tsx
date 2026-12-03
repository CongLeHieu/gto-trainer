// Session report v1 (T-4): totals, breakdowns and the worst mistakes of one drill session, with "Drill lại" of those
// spots. Lazy chunk (with lib/drillReport.ts), loaded when a report is opened.
import { useEffect, useMemo, useRef, useState } from 'react';
import { loadDrillSession } from '../lib/db';
import { DRILL_STAGE_LABELS, DrillRecord, GRADE_LABELS, readRecord } from '../lib/drill';
import {
  betterAction, effectiveOf, positionOf, replaySpot, ReplayItem, ReportGroup, sessionReport, situationText,
} from '../lib/drillReport';
import type { TournamentSettings } from '../lib/tournament';
import { fmtBb } from './display';
import { dateText, SKIPPED_NOTE, StatsLine } from './DrillStatsLine';

interface Props {
  /** The session's records; absent: loaded from the DB by session `id` (signed in, AC 7). */
  records?: DrillRecord[];
  id?: string;
  /** Current session: ICM EV lost in buy-ins (past sessions do not keep it). */
  buyIns?: number;
  /** Current tournament settings: payouts / bounty structure of the replayed spots. */
  settings: TournamentSettings;
  onReplay: (items: ReplayItem[]) => void;
  onClose: () => void;
}

export default function SessionReport(p: Props) {
  const [db, setDb] = useState<{ id?: string; records?: DrillRecord[]; err?: string }>({});
  const { id } = p;
  useEffect(() => {
    if (p.records || !id) return;
    let live = true;
    loadDrillSession(id, readRecord).then((records) => live && setDb({ id, records }), (e: Error) => live && setDb({ id, err: e.message }));
    return () => { live = false; };
  }, [p.records, id]);
  const records = p.records ?? (db.id === id ? db.records : undefined);
  if (records) return <Report {...p} records={records} />;
  return (
    <div className="panel dr-report">
      {db.id === id && db.err ? <p className="error small">Không tải được phiên: {db.err}</p> : <p className="muted small" aria-live="polite">Đang tải phiên…</p>}
      <button onClick={p.onClose}>Đóng báo cáo</button>
    </div>
  );
}

function Report({ records, buyIns, settings, onReplay, onClose }: Props & { records: DrillRecord[] }) {
  const rep = useMemo(() => sessionReport(records), [records]);
  const items = useMemo(() => rep.worst.map((r) => replaySpot(settings, r)).filter((x): x is ReplayItem => x !== null), [rep, settings]);
  const head = useRef<HTMLHeadingElement>(null);
  // Brought into view on open (the history rows are further down); a heading is not a control, so S / C / F / Space
  // keep working.
  useEffect(() => head.current?.focus(), []);
  const unbuilt = rep.worst.length - items.length;
  return (
    <div className="panel dr-report">
      <h3 ref={head} tabIndex={-1}>
        Báo cáo phiên — {rep.start ? dateText(rep.start) : '—'} · {rep.n} quyết định · {rep.minutes} phút
      </h3>
      <StatsLine s={rep.stats} buyIns={buyIns} />
      <GroupTable title="Theo giai đoạn" rows={rep.byStage} />
      <GroupTable title="Theo loại tình huống" rows={rep.byNode} />
      <GroupTable title="Theo vị trí" rows={rep.byPosition} />
      <GroupTable title="Theo stack hiệu dụng" rows={rep.byDepth} />
      <GroupTable title="Theo cấp độ" rows={rep.byLevel} />
      {rep.worst.length === 0 ? <p className="small">Không có lỗi nào từ Inaccuracy trở lên trong phiên này.</p> : (
        <>
          <h4>{rep.worst.length} lỗi nặng nhất</h4>
          <div className="scroll-x">
            <table className="icm-table small dr-worst">
              <thead>
                <tr>
                  <th>#</th><th>Tay</th><th>Vị trí</th><th>Tình huống</th><th className="numc">Stack hiệu dụng</th><th>Giai đoạn</th>
                  <th>Bạn chọn → Nên chọn</th><th>Bậc</th><th className="numc">EV mất</th>
                </tr>
              </thead>
              <tbody>
                {rep.worst.map((r, i) => {
                  const eff = effectiveOf(r);
                  return (
                    <tr key={`${r.created_at}-${i}`}>
                      <td>{i + 1}</td><td><b>{r.hand}</b></td><td>{positionOf(r)}</td><td>{situationText(r)}</td>
                      <td className="numc">{Number.isFinite(eff) ? `${fmtBb(eff)}bb` : '—'}</td><td>{DRILL_STAGE_LABELS[r.stage]}</td>
                      <td>{r.action} → {betterAction(r)}</td>
                      <td><span className={`dr-grade dr-g-${r.grade}`}>{GRADE_LABELS[r.grade]}</span></td>
                      <td className="numc">{r.ev_loss_bb.toFixed(2)}bb{r.ev_loss_icm !== null && <> ({(r.ev_loss_icm * 100).toFixed(4)}% pool)</>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="row">
        {rep.worst.length > 0 && <button className="primary" disabled={!items.length} onClick={() => onReplay(items)}>Drill lại {items.length} lỗi này</button>}
        <button onClick={onClose}>Đóng báo cáo</button>
      </div>
      {rep.worst.length > 0 && (
        <p className="muted small">
          Dựng lại đúng stack, vị trí, bounty và tay; payout theo thiết lập giải hiện tại nên EV có thể khác lúc chơi. Lỗi cũ giữ nguyên bậc
          chấm; lần drill lại được chấm mới.
        </p>
      )}
      {unbuilt > 0 && <p className="muted small">{SKIPPED_NOTE(unbuilt)}</p>}
    </div>
  );
}

function GroupTable({ title, rows }: { title: string; rows: ReportGroup[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h4>{title}</h4>
      <div className="scroll-x">
        <table className="icm-table small">
          <thead>
            <tr><th>Nhóm</th><th className="numc">Số tay</th><th className="numc">Accuracy</th><th className="numc">Best/Correct</th><th className="numc">EV mất (bb)</th></tr>
          </thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.key}>
                <td>{g.label}</td><td className="numc">{g.stats.n}</td><td className="numc">{g.stats.accuracy.toFixed(1)}</td>
                <td className="numc">{g.stats.goodPct.toFixed(0)}%</td><td className="numc">{g.stats.lossBb.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
