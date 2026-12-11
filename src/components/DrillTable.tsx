// "Bàn của tôi" (B-58) controls and plan preview: lazy chunk (with lib/drillTableInfo.ts; lib/drillTable.ts is shared with
// the DrillRun engine), loaded when the drill's "Bàn" select is on the settings' table. Its planInfo gives DrillTab the
// summary text and the table errors once the chunk is loaded; DrillTab keeps the select, the "Nhập stack từng ghế" line
// and the disabled level controls.
import { fmtBb } from './display';
import './drillTable.css';
import { DrillConfig, pushFoldSkip } from '../lib/drill';
import { planOf } from '../lib/drillTableInfo';
import { positionLabels } from '../lib/pushfoldMulti';
import { defaultBountyUnits, TournamentSettings } from '../lib/tournament';

export { planInfo } from '../lib/drillTableInfo';

/** Xoay button, the rotation hint and the plan preview (one line per seat in action order). */
export function TablePanel({ draft, settings, set }: { draft: DrillConfig; settings: TournamentSettings; set: (patch: Partial<DrillConfig>) => void }) {
  const p = planOf(settings, draft);
  const g = p.game;
  const labels = g ? positionLabels(g.stacks.length) : [];
  const skipped = new Map(p.skipped.map((x) => [x.pos, x]));
  const heroSkip = skipped.get(p.hero);
  const units = g?.bounty?.units;
  // QA B-58 P-6: a UTG–CO shover deeper than the open-shove rule allows (> 12bb effective) jams a Nash range there that a
  // real player mostly min-raises: said under the list of drilled spots.
  const drills = p.nodes.map((x) => (x.action === 'open' ? `open shove ở ${labels[x.hero]}` : `call vs ${labels[x.opener]} (${fmtBb(g!.stacks[x.opener])}bb)`));
  const nashOnly = p.nodes.filter((x) => x.action === 'call' && pushFoldSkip(g!.stacks, { action: 'open', hero: x.opener, opener: x.opener }) === 'openDepth')
    .map((x) => labels[x.opener]);
  return (
    <div className="dr-table-panel">
      <label>
        <input type="checkbox" checked={draft.rotate} onChange={(e) => set({ rotate: e.target.checked })} /> Xoay button{' '}
        <span className="muted small">(stack giữ nguyên, chỉ button đi một ghế mỗi tình huống)</span>
      </label>
      {g && !draft.rotate && p.nodes.length > 0 && p.nodes.length < 3 && (
        <p className="muted small">Bàn này chỉ có {p.nodes.length} tình huống cho ghế của bạn — bật Xoay button để luyện mọi vị trí.</p>
      )}
      {g && (
        <div className="dr-table-plan muted small">
          <ul>
            {labels.map((l, pos) => {
              const sk = skipped.get(pos);
              return (
                <li key={l}>
                  {l} · ghế {p.seats[pos]} · {fmtBb(g.stacks[pos])}bb{units ? ` · bounty ${fmtBb(units[pos])}×` : ''}
                  {pos === p.hero && <b> (bạn)</b>}
                  {sk && sk.reason === 'deep' && ' — quá sâu cho push/fold (> 20bb), không luyện tình huống ghế này shove'}
                </li>
              );
            })}
          </ul>
          {drills.length > 0 && <p>Sẽ drill{draft.rotate ? ' (button hiện tại)' : ''}: {drills.join('; ')}.</p>}
          {nashOnly.length > 0 && (
            <p>Đối thủ shove từ UTG–CO với stack hiệu dụng trên 12bb ({nashOnly.join(', ')}): range shove ở đây là Nash push/fold, thực tế stack này thường min-raise hơn là shove.</p>
          )}
          {heroSkip && (
            <p>Không drill open shove của bạn ở {labels[p.hero]}: {heroSkip.reason === 'openDepth'
              ? 'ở UTG–CO chỉ open shove khi stack hiệu dụng ≤ 12bb (sâu hơn thì min-raise / fold)'
              : 'stack quá sâu cho push/fold (> 20bb)'}.</p>
          )}
          <p>Ghế sâu hơn 20bb vẫn có trong lời giải (mô hình push/fold, kém chính xác khi {'>'} 20bb) nhưng không được drill khi họ shove. Stack không đổi giữa các ván.</p>
          {units && !settings.bounties && (
            <p>Chưa nhập bounty từng ghế: mỗi ghế dùng bounty TB ≈ {fmtBb(defaultBountyUnits(settings))}× (ước lượng theo số người còn lại).</p>
          )}
          {g.mode === 'chipEV' && draft.model === 'auto' && (
            <p>Mô hình tự động: chipEV ở đầu / giữa giải (ICM giữa giải sẽ xét sau), ICM từ gần bubble.</p>
          )}
        </div>
      )}
    </div>
  );
}
