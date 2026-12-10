// "Bàn của tôi" (B-58) controls and plan preview: lazy chunk (with lib/drillTable.ts, shared with the DrillRun engine),
// loaded when the drill's "Bàn" select is on the settings' table. DrillTab keeps only the select, the "Nhập stack từng
// ghế" line, the summary text (planInfo) and the disabled level controls.
import { fmtBb } from './display';
import { DrillConfig } from '../lib/drill';
import { tableMode, tablePko, tablePlan, TablePlan } from '../lib/drillTable';
import { positionLabels } from '../lib/pushfoldMulti';
import { defaultBountyUnits, STAGE_LABELS, TournamentSettings } from '../lib/tournament';

type Cfg = Pick<DrillConfig, 'model' | 'pko' | 'nodes' | 'rotate'>;

/** Plans by settings object and config (both immutable): DrillTab's summary and the panel share one computation. */
const plans = new WeakMap<TournamentSettings, WeakMap<Cfg, TablePlan>>();
function planOf(s: TournamentSettings, c: Cfg): TablePlan {
  let byCfg = plans.get(s);
  if (!byCfg) plans.set(s, byCfg = new WeakMap());
  let p = byCfg.get(c);
  if (!p) byCfg.set(c, p = tablePlan(s, c));
  return p;
}

/** Nodes over a full rotation (every button position), or of the fixed table. */
function nodeCount(s: TournamentSettings, c: Cfg): number {
  if (!c.rotate) return planOf(s, c).nodes.length;
  const n = s.stacks?.length ?? 0;
  let k = 0;
  for (let t = 0; t < n; t++) k += tablePlan(s, c, t).nodes.length;
  return k;
}

/** DrillTab's summary text ("Bàn của tôi · … · k tình huống") and the plan errors (they disable the start button). */
export function planInfo(s: TournamentSettings, c: Cfg): { summary: string; errors: string[] } {
  const p = planOf(s, c);
  if (p.errors.length && !p.game) return { summary: 'Bàn của tôi', errors: p.errors };
  const n = p.seats.length;
  const where = c.rotate ? `bạn ghế ${s.heroSeat} · xoay button` : `bạn ghế ${s.heroSeat} (${p.hero >= 0 ? positionLabels(n)[p.hero] : '?'})`;
  const model = tableMode(c, s) === 'icm' ? 'ICM' : 'chipEV';
  const summary = `Bàn của tôi · ${STAGE_LABELS[s.stage]} · ${n} người · ${where} · ${model}${tablePko(c, s) ? ', PKO' : ''} · ${nodeCount(s, c)} tình huống`;
  return { summary, errors: p.errors };
}

/** Xoay button, the rotation hint and the plan preview (one line per seat in action order). */
export function TablePanel({ draft, settings, set }: { draft: DrillConfig; settings: TournamentSettings; set: (patch: Partial<DrillConfig>) => void }) {
  const p = planOf(settings, draft);
  const g = p.game;
  const labels = g ? positionLabels(g.stacks.length) : [];
  const skipped = new Map(p.skipped.map((x) => [x.pos, x]));
  const units = g?.bounty?.units;
  const drills = p.nodes.map((x) => (x.action === 'open' ? `open shove ở ${labels[x.hero]}` : `call vs ${labels[x.opener]} (${fmtBb(g!.stacks[x.opener])}bb)`));
  return (
    <div className="dr-table-panel">
      <label>
        <input type="checkbox" checked={draft.rotate} onChange={(e) => set({ rotate: e.target.checked })} /> Xoay button{' '}
        <span className="muted small">(stack giữ nguyên, chỉ button đi một ghế mỗi tình huống)</span>
      </label>
      {g && !draft.rotate && p.nodes.length < 3 && (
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
                  {sk && sk.reason === 'deep' && ' — quá sâu cho push/fold (> 20bb), không drill node shove của ghế này'}
                </li>
              );
            })}
          </ul>
          {drills.length > 0 && <p>Sẽ drill{draft.rotate ? ' (button hiện tại)' : ''}: {drills.join('; ')}.</p>}
          {p.skipped.some((x) => x.pos === p.hero) && (
            <p>Không drill open shove của bạn ở {labels[p.hero]}: {p.skipped.find((x) => x.pos === p.hero)!.reason === 'openDepth'
              ? 'ở UTG–CO chỉ open shove khi stack hiệu dụng ≤ 12bb (sâu hơn thì min-raise / fold)'
              : 'stack quá sâu cho push/fold (> 20bb)'}.</p>
          )}
          <p>Ghế sâu hơn 20bb vẫn có trong lời giải (mô hình push/fold, xấp xỉ) nhưng không được drill khi họ shove. Stack không đổi giữa các ván.</p>
          {units && !settings.bounties && (
            <p>Chưa nhập bounty từng ghế: mỗi ghế dùng bounty TB ≈ {fmtBb(defaultBountyUnits(settings))}× (ước lượng theo số người còn lại).</p>
          )}
          {tableMode(draft, settings) === 'chipEV' && draft.model === 'auto' && (
            <p>Mô hình tự động: chipEV ở đầu / giữa giải (ICM giữa giải sẽ xét sau), ICM từ gần bubble.</p>
          )}
        </div>
      )}
    </div>
  );
}
