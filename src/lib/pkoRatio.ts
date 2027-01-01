// PKO bounty vs stack (B-61): the mean bounty of the seats in play, its value in bb and the ratio to a reference
// stack, with the Push/Fold / Study copy. Main thread only (not in the worker bundle). Pure module.
import { fmtBb } from './format';
import { bountyBb } from './pushfoldMulti';
import type { TournamentSettings } from './tournament';

/** Mean bounty of a table vs a reference stack: mean units, its value in bb (bountyBb × units) and bb / refBb. */
export interface BountyRatio { meanUnits: number; bb: number; ratio: number }

/** bountyRatio of the units in play (`units`, e.g. the game's bounty units) vs `refBb`; null without a bounty event. */
export function bountyRatio(s: TournamentSettings, units: readonly number[], refBb: number): BountyRatio | null {
  const one = bountyBb(s);
  if (one === null || !units.length) return null;
  const meanUnits = units.reduce((a, b) => a + b, 0) / units.length;
  const bb = meanUnits * one;
  return { meanUnits, bb, ratio: bb / refBb };
}

const x2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** "Bounty TB ≈ 21.2 bb (1.41× bounty khởi điểm) ≈ 1.06× stack TB ở bàn" (`ref`: what refBb is, e.g. "stack TB ở bàn"). */
export const bountyRatioText = (r: BountyRatio, ref: string): string =>
  r.bb === 0 ? 'Bounty ≈ 0bb: chỉ còn 2 người, người thắng lấy cả hai bounty nên bounty không làm đổi quyết định'
  : `Bounty TB ≈ ${fmtBb(r.bb)} bb (${x2(r.meanUnits)}× bounty khởi điểm) ≈ ${x2(r.ratio)}× ${ref}`;

/** Warning when the ratio is above 1 (`ref` as in bountyRatioText). */
export const bountyRatioWarn = (ref: string): string =>
  `Bounty lớn hơn ${ref}: ghế cover được người khác sẽ shove / call rất rộng — thực tế với stack ngắn trong PKO, nhưng xem kỹ ai cover ai.`;

/** Title of the disabled bounty checkbox and the note shown with uniform stacks. */
export const PKO_SEATS_TITLE = 'PKO cần stack từng ghế (ai cover ai)';
export const PKO_SEATS_NOTE = 'PKO cần stack từng ghế (ai cover ai): khi mọi người cùng stack, ai cũng cover nhau nên bounty bị phóng đại.';
