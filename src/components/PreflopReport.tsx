// Session report of the preflop drill (B-45b): totals, breakdowns and the worst mistakes of one session, with "Drill lại"
// of those spots. Lazy chunk, loaded when a report is opened.
import { useEffect, useMemo, useRef } from 'react';
import { dateText, fmtBb } from './display';
import { GroupTable, StatsLine } from './DrillStatsLine';
import { GRADE_LABELS } from '../lib/drill';
import { PfdDecision, pfdReplay, PfdReplay, pfdReport, PFD_HISTORY_MAX } from '../lib/drillPreflopHistory';
import { EV_TIE_BB } from '../lib/study';
import type { TournamentSettings } from '../lib/tournament';

interface Props {
  records: PfdDecision[];
  /** The history holds only the newest decisions and this is its oldest session: some may be missing. */
  partial: boolean;
  /** Current settings: payouts and stage of the ICM mistakes drilled again. */
  settings: TournamentSettings;
  onReplay: (items: PfdReplay[]) => void;
  onClose: () => void;
}

export default function PreflopReport({ records, partial, settings, onReplay, onClose }: Props) {
  const rep = useMemo(() => pfdReport(records), [records]);
  const items = useMemo(() => rep.worst.map((r) => pfdReplay(settings, r)), [rep, settings]);
  const changed = items.filter((x) => x.changed).length;
  const head = useRef<HTMLHeadingElement>(null);
  // Brought into view on open; a heading is not a control, so the drill's keys keep working.
  useEffect(() => head.current?.focus(), []);
  const rs = rep.replay;
  return (
    <div className="panel dr-report">
      <h3 ref={head} tabIndex={-1}>Báo cáo phiên — {rep.start ? dateText(rep.start) : '—'} · {rep.n} quyết định · {rep.minutes || '< 1'} phút</h3>
      {partial && <p className="muted small">Lịch sử chỉ gồm {PFD_HISTORY_MAX} quyết định gần nhất: báo cáo có thể thiếu các tay đầu phiên.</p>}
      <StatsLine s={rep.stats} />
      {rs && <p className="small">Drill lại (không tính vào các số trên): {rs.n} quyết định · Best/Correct {rs.goodPct.toFixed(0)}% · EV mất {rs.lossBb.toFixed(2)}bb</p>}
      <GroupTable title="Theo loại tình huống" rows={rep.byKind} />
      <GroupTable title="Theo vị trí" rows={rep.byPosition} />
      <GroupTable title="Theo stack" rows={rep.byStack} />
      <GroupTable title="Theo cấp độ" rows={rep.byLevel} />
      {!rep.worst.length ? <p className="small">Không có lỗi nào mất từ {EV_TIE_BB}bb trở lên trong phiên này.</p> : (
        <>
          <h4>{rep.worst.length} lỗi nặng nhất</h4>
          <div className="scroll-x">
            <table className="icm-table small dr-worst">
              <thead><tr><th>#</th><th>Tay</th><th>Tình huống</th><th>Bạn chọn → Nên chọn</th><th>Bậc</th><th className="numc">EV mất</th></tr></thead>
              <tbody>
                {rep.worst.map((r, i) => (
                  <tr key={`${r.created_at}-${i}`}>
                    <td>{i + 1}</td><td><b>{r.hand}</b></td>
                    <td>{r.spot.title}<span className="muted"> · {fmtBb(r.stack_bb)}bb · {r.model === 'icm' ? 'ICM' : 'chipEV'}</span></td>
                    <td>{r.spot.timeout ? 'hết giờ: ' : ''}{r.spot.act} → {r.spot.bestAct}</td>
                    <td><span className={`dr-grade dr-g-${r.grade}`}>{GRADE_LABELS[r.grade]}</span></td>
                    <td className="numc">{r.ev_loss_bb.toFixed(2)}bb</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="row">
        {items.length > 0 && <button className="primary" onClick={() => onReplay(items)}>Drill lại {items.length} lỗi này</button>}
        <button onClick={onClose}>Đóng báo cáo</button>
      </div>
      {items.length > 0 && (
        <p className="muted small">
          Dựng lại đúng bàn, ante, cỡ open, stack, vị trí và tay lúc chơi, không có timebank. Tay ICM lấy payout và giai đoạn theo thiết lập giải hiện tại.
        </p>
      )}
      {changed > 0 && <p className="warn small">{changed} tay ICM được chơi với thiết lập giải khác — kết quả drill lại có thể khác.</p>}
    </div>
  );
}
