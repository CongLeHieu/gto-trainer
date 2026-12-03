// Session report v1 (T-4): totals, breakdowns and the worst mistakes of one drill session, with "Drill lại" of those
// spots. Lazy chunk (with lib/drillReport.ts), loaded when a report is opened.
import { useEffect, useMemo, useRef, useState } from 'react';
import { DRILL_SESSION_MAX, loadDrillSession } from '../lib/db';
import { DRILL_STAGE_LABELS, DrillRecord, GRADE_LABELS, LOCAL_HISTORY_MAX, readRecord } from '../lib/drill';
import {
  betterAction, effectiveOf, positionOf, replayGroups, replaySpot, ReplayItem, ReportGroup, sessionReport, situationText,
} from '../lib/drillReport';
import type { TournamentSettings } from '../lib/tournament';
import { fmtBb } from './display';
import { dateText, SKIPPED_NOTE, StatsLine } from './DrillStatsLine';

interface Props {
  /** The session's records; absent: loaded from the DB by session `id` (signed in, AC 7). */
  records?: DrillRecord[];
  id?: string;
  /** The signed-in user the DB rows are loaded for ('' signed out): key of the loaded-session cache. */
  owner: string;
  /** Signed in: the session's saves still in flight; the DB rows are loaded once they have landed. */
  wait?: Promise<unknown>;
  /** The local history (signed out) lost the session's oldest decisions to its cap (QA T-A R-5). */
  partial?: boolean;
  /** Current session: ICM EV lost in buy-ins (past sessions do not keep it). */
  buyIns?: number;
  /** Current tournament settings: payouts / bounty structure of the replayed spots. */
  settings: TournamentSettings;
  /** Non-empty: "Drill lại" is disabled for this reason (no drill running and the draft config is invalid, QA T-A R-6). */
  blocked: string;
  /** "Drill lại": the rebuilt spots grouped by game (one solve per group, perf T-A F-3). */
  onReplay: (groups: ReplayItem[][]) => void;
  onClose: () => void;
}

/**
 * Past sessions loaded from the DB, by owner and session id (the last CACHE_MAX; perf T-A F-6: reopening a report does
 * not load it again). A past session no longer changes; the current one is always read from memory.
 */
const CACHE_MAX = 5;
const loaded = new Map<string, DrillRecord[]>();

export default function SessionReport(p: Props) {
  const { id, owner, wait } = p;
  const cacheKey = `${owner}:${id}`;
  const [db, setDb] = useState<{ key?: string; records?: DrillRecord[]; err?: string }>({});
  const cached = !p.records && id ? loaded.get(cacheKey) : undefined;
  useEffect(() => {
    if (p.records || !id || loaded.has(cacheKey)) return;
    let live = true;
    (wait ?? Promise.resolve()).then(() => loadDrillSession(id, readRecord)).then(
      (records) => {
        loaded.set(cacheKey, records);
        if (loaded.size > CACHE_MAX) loaded.delete(loaded.keys().next().value!);
        if (live) setDb({ key: cacheKey, records });
      },
      (e: Error) => live && setDb({ key: cacheKey, err: e.message }),
    );
    return () => { live = false; };
  }, [p.records, id, cacheKey, wait]);
  const records = p.records ?? cached ?? (db.key === cacheKey ? db.records : undefined);
  if (records) {
    // Signed out, a session cut by the local cap; signed in, a session with more rows than the query returns.
    const cut = p.partial ? `Lịch sử trên máy chỉ giữ ${LOCAL_HISTORY_MAX} quyết định gần nhất: báo cáo chỉ gồm ${records.length} quyết định còn lại của phiên.`
      : !p.records && records.length >= DRILL_SESSION_MAX ? `Chỉ hiển thị ${DRILL_SESSION_MAX} quyết định đầu của phiên.` : '';
    return <Report {...p} records={records} cut={cut} />;
  }
  return (
    <div className="panel dr-report">
      {db.key === cacheKey && db.err ? <p className="error small">Không tải được phiên: {db.err}</p> : <p className="muted small" aria-live="polite">Đang tải phiên…</p>}
      <button onClick={p.onClose}>Đóng báo cáo</button>
    </div>
  );
}

/** Action words of the worst-mistakes table (QA T-A P-9): Vietnamese, the poker term in brackets. */
const ACTION_WORDS: Record<string, string> = { shove: 'tất tay (shove)', call: 'theo (call)', fold: 'bỏ (fold)' };
const actionWord = (a: string) => ACTION_WORDS[a] ?? a;

function Report({ records, buyIns, settings, blocked, onReplay, onClose, cut }: Props & { records: DrillRecord[]; cut: string }) {
  const rep = useMemo(() => sessionReport(records), [records]);
  // Replay spots cached per record (QA T-A R-8 / perf F-4): with the current-session report open, an answer only
  // rebuilds the worst records not seen before; a settings change rebuilds them all. Grouped by game on click.
  const built = useMemo(() => new WeakMap<DrillRecord, ReplayItem | null>(), [settings]);
  const items = useMemo(() => rep.worst.map((r) => {
    let x = built.get(r);
    if (x === undefined) {
      x = replaySpot(settings, r);
      built.set(r, x);
    }
    return x;
  }).filter((x): x is ReplayItem => x !== null), [rep, built, settings]);
  const head = useRef<HTMLHeadingElement>(null);
  // Brought into view on open (the history rows are further down); a heading is not a control, so S / C / F / Space
  // keep working.
  useEffect(() => head.current?.focus(), []);
  const unbuilt = rep.worst.length - items.length;
  const changed = items.filter((x) => x.changed).length;
  const rs = rep.replay;
  return (
    <div className="panel dr-report">
      <h3 ref={head} tabIndex={-1}>
        Báo cáo phiên — {rep.start ? dateText(rep.start) : '—'} · {rep.n} quyết định · {rep.minutes ? rep.minutes : '< 1'} phút
      </h3>
      {cut && <p className="muted small">{cut}</p>}
      {/* Replays are a selection of past mistakes: not in the totals and the first four tables (QA T-A P-5). */}
      <StatsLine s={rep.stats} buyIns={rs ? undefined : buyIns} />
      {rs && (
        <p className="small">
          Drill lại (không tính vào các số trên): {rs.n} quyết định · Best/Correct {rs.goodPct.toFixed(0)}% · EV mất {rs.lossBb.toFixed(2)}bb
        </p>
      )}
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
                  <th>Bạn chọn → Nên chọn</th><th>Bậc</th>
                  <th className="numc" title={EV_TITLE}>EV mất</th>
                </tr>
              </thead>
              <tbody>
                {rep.worst.map((r, i) => {
                  const eff = effectiveOf(r);
                  return (
                    <tr key={`${r.created_at}-${i}`}>
                      <td>{i + 1}</td><td><b>{r.hand}</b></td><td>{positionOf(r)}</td><td>{situationText(r)}</td>
                      <td className="numc">{Number.isFinite(eff) ? `${fmtBb(eff)}bb` : '—'}</td><td>{DRILL_STAGE_LABELS[r.stage]}</td>
                      <td>{actionWord(r.action)} → {actionWord(betterAction(r))}</td>
                      <td><span className={`dr-grade dr-g-${r.grade}`}>{GRADE_LABELS[r.grade]}</span></td>
                      <td className="numc">
                        {r.ev_loss_bb.toFixed(2)}bb
                        {r.ev_loss_icm !== null && <> ({(r.ev_loss_icm * 100).toFixed(4)}% {r.spot?.bounties ? 'quỹ thưởng' : 'pool'})</>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="row">
        {rep.worst.length > 0 && (
          <button className="primary" disabled={!items.length || !!blocked} onClick={() => onReplay(replayGroups(items))}>Drill lại {items.length} lỗi này</button>
        )}
        <button onClick={onClose}>Đóng báo cáo</button>
      </div>
      {rep.worst.length > 0 && blocked && <p className="warn small">Sửa cấu hình drill trước khi drill lại: {blocked}</p>}
      {rep.worst.length > 0 && (
        <p className="muted small">
          Dựng lại đúng stack, vị trí, số bounty và tay; payout và cấu trúc bounty (tỉ lệ, progressive) theo thiết lập giải hiện tại, nên EV
          có thể khác lúc chơi. Lỗi cũ giữ nguyên bậc chấm; lần drill lại được chấm mới.
        </p>
      )}
      {changed > 0 && (
        <p className="warn small">
          {changed} tình huống được chơi với thiết lập giải khác (payout, số giải trả, loại giải hoặc bounty) — kết quả drill lại có thể khác.
        </p>
      )}
      {unbuilt > 0 && <p className="muted small">{SKIPPED_NOTE(unbuilt)}</p>}
    </div>
  );
}

/** Tooltip of the worst-mistakes EV column (QA T-A P-7): the ranking is by bb, and ICM bb depend on the hero's stack. */
const EV_TITLE = 'Xếp theo EV mất (bb). ICM: quy ra bb theo giá trị chip của chính bạn, nên cùng một lỗi trông nặng hơn khi stack lớn và nhẹ hơn khi stack ngắn; % quỹ thưởng là phần tiền thưởng mất.';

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
