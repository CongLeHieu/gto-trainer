// The grade of a drill answer and the one line under it, where the buttons were (DrillRun.tsx). In the chunk of the drill,
// so it is there with the press; the explanation under the table is the lazy DrillFeedback chunk.
import { GradeBadge } from './GradeBadge';
import { actName, DrillScore, playWord, sbFirstIn } from '../lib/drill';
import { HAND_CLASSES } from '../lib/hands';
import { pct } from '../lib/format';
import type { Answer, Prepared } from './DrillTab';

export const seatPct = (x: number, sat: number) => pct(x * sat, 1);

/** The loss of the verdict line, bb first (D-3: $EV and % pool are in the EV table's muted row). */
function lossText(s: DrillScore, sat?: number): string {
  const bb = `${s.lossBb.toFixed(2)}bb`;
  // Satellite (B-60): the loss as a share of one seat first; bb at the hero's own average chip value.
  if (s.lossShare === null || sat === undefined) return bb;
  return `≈ ${seatPct(s.lossShare, sat)} một ghế (≈ ${bb} theo giá trị chip trung bình của bạn)`;
}

/** The grade and the one line under it. */
export function Verdict({ p, a }: { p: Prepared; a: Answer }) {
  const { r } = p;
  const { score } = a;
  const { rng, timeout } = a.record.spot;
  const nameOf = (x: DrillScore['action']) => (x === 'play' && a.over ? 'all-in lại' : x === 'fold' && sbFirstIn(r.stacks, r.node) ? 'không shove' : actName(x, playWord(r.node.action)));
  const chosen = nameOf(score.action);
  const hand = HAND_CLASSES[p.deal.cls].label;
  return (
    <div className="dr-verdict">
      <GradeBadge grade={score.grade} />
      <p className="dr-grade-line">
        {!timeout && score.action === score.best ? <><b>{chosen[0].toUpperCase() + chosen.slice(1)}</b> là lựa chọn tốt nhất với {hand}</> : <>
        {hand}: {timeout ? <>hết giờ, tự fold</> : <>bạn chọn <b>{chosen}</b></>};{' '}
        {/* QA T-B P-6: a mixed hand played by the roll can be a hair under the other action's EV. */}
        {rng?.mixed && rng.followed ? 'EV cao hơn một chút là' : 'tốt nhất là'} <b>{nameOf(score.best)}</b></>}
        {score.lossBb > 0 && <> — mất <b>{lossText(score, r.sat)}</b>{r.mode === 'icm' && r.sat === undefined && ' tương đương (ICM)'}</>}
      </p>
    </div>
  );
}
