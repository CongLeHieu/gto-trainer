// Feedback explanation of a drill answer (B-6; split out of drill.ts in the T-A fix, perf F-2): only the lazy
// DrillFeedback chunk uses it, so it is not in the DrillTab chunk. Pure module.
import { heroDiffBb } from './drill';
import { fmtBb, fmtBf, pct } from './format';
import { EV_TIE_BB, StudyReport } from './study';

type ChipUnits = Partial<Pick<StudyReport, 'chipValue' | 'heroChipValue' | 'mode'>>;

/**
 * Short reasons for the feedback card (Vietnamese): equity vs break-even (call), fold equity and equity when called
 * (shove), ICM pressure (bubble factor / risk premium of the hero's confrontations), bounty coverage. `bountyBb`: value
 * of a 1× bounty in bb (drillBountyBb), null without bounties.
 */
export function explainDecision(
  r: Pick<StudyReport, 'node' | 'labels' | 'stacks' | 'equity' | 'pCalled' | 'breakEven' | 'mode' | 'bf' | 'diffBb' | 'many' | 'vsShove' | 'needShare'> & Partial<Pick<StudyReport, 'bounty'>> & ChipUnits,
  cls: number, bounties: number[] | null, bountyBb: number | null,
): string[] {
  const out: string[] = [];
  const { node, labels, stacks } = r;
  const hero = labels[node.hero];
  const eq = r.equity[cls];
  const d = heroDiffBb(r, cls);
  const tie = Number.isFinite(d) && Math.abs(d) < EV_TIE_BB;
  // B-65(a): the verdict comes from the hand's own EV difference (the grading unit), not from equity vs break-even
  // (measured vs the rounded villain range and averaged over every class: they can disagree by noise).
  let tieShown = false;
  const behind = Array.from({ length: stacks.length - 1 - node.hero }, (_, i) => node.hero + 1 + i);
  if (node.action === 'call' && r.vsShove && Number.isFinite(eq)) {
    const verdict = tie ? 'gần như ngang fold' : d > 0 ? 'call có lời' : 'chưa đủ để call';
    tieShown = tie;
    out.push(`Equity của tay này vs range shove của ${labels[node.opener]}: ${pct(r.vsShove[cls], 1)}.${behind.length ? ` Tính cả người sau có thể vào thêm, trung bình bạn ăn ${pct(eq, 1)} số chip mình tranh được${r.needShare ? `, cần ${pct(r.needShare[cls], 1)} để hoà vốn${r.mode === 'chipEV' && !r.bounty ? '' : ' nếu chỉ tính chip'} (nhiều người vào thì pot lớn hơn, nên cần ít hơn)` : ''}` : ''} → ${verdict}.`);
  } else if (node.action === 'call') {
    if (Number.isFinite(r.breakEven) && Number.isFinite(eq)) {
      const verdict = tie ? '≈ ngang EV (solver trộn call / fold)' : d > 0 ? 'đủ' : 'không đủ';
      tieShown = tie;
      // Equal at 1 decimal but not a tie: one more decimal so the two numbers do not read the same.
      const dec = !tie && pct(eq, 1) === pct(r.breakEven, 1) ? 2 : 1;
      out.push(`Equity của tay này vs range shove của ${labels[node.opener]}: ${pct(eq, dec)}; cần ≈ ${pct(r.breakEven, dec)} để call có lời${r.mode === 'icm' ? ' (theo ICM)' : ' (pot odds)'} → ${verdict}.`);
    }
  } else if (r.pCalled) {
    const pc = r.pCalled[cls];
    out.push(`Shove: các người sau fold ${pct(1 - pc, 1)} (ăn blind + ante ngay); bị call ${pct(pc, 1)}${Number.isFinite(eq) ? `, khi đó equity ≈ ${pct(eq, 1)}` : ''}.`);
  }
  if (r.mode === 'icm' && r.bf.length) {
    const worst = r.bf.reduce((a, b) => (b.bf > a.bf ? b : a));
    if (Number.isFinite(worst.bf)) {
      out.push(`ICM: bubble factor của ${hero} vs ${labels[worst.vs]} ≈ ${fmtBf(worst.bf)} (cần thêm ≈ ${pct(worst.rp, 1)} equity so với chipEV khi không có tiền chết) — thua all-in mất nhiều $ hơn thắng được, nên ${node.action === 'call' ? 'call' : 'shove'} chặt hơn chipEV.`);
    }
  }
  if (bounties && bountyBb !== null) {
    const vs = node.action === 'open' ? behind : r.many ? [node.opener, ...behind] : [node.opener];
    const covered = vs.filter((j) => stacks[node.hero] >= stacks[j]);
    if (covered.length) {
      const best = covered.reduce((a, j) => (bounties[j] > bounties[a] ? j : a), covered[0]);
      out.push(`Bounty: ${hero} cover ${covered.map((j) => labels[j]).join(', ')} — thắng all-in và loại họ được thêm bounty (vd. ${labels[best]} ${fmtBb(bounties[best])}× ≈ ${fmtBb(bounties[best] * bountyBb)}bb), nên chơi rộng hơn.`);
    } else {
      out.push(`Bounty: ${hero} bị cover nên không lấy được bounty; đối thủ ${node.action === 'call' ? 'shove' : 'call'} rộng hơn vì bounty trên đầu ${hero}.`);
    }
  }
  if (tie && !tieShown) out.push(`Tay này gần như hoà EV (|chênh lệch| < ${EV_TIE_BB}bb): cả hai hành động đều chấp nhận được.`);
  return out;
}
