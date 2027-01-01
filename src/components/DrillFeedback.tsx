// Feedback of a drill answer (grade, EVs, reasons) and the range grid of the spot: own lazy chunk (perf T-A F-2) with
// lib/drillExplain.ts, not needed for the first paint of the drill. DrillTab starts loading it when the first spot is
// shown, so it is cached long before the first answer.
import { memo, useMemo } from 'react';
import { GradeBadge } from './GradeBadge';
import { RangeGrid } from './RangeGrid';
import { Term } from './Term';
import { actName, gradeOf, drillBountyBb, DrillScore, heroDiffBb, ICM_STATIC_NOTE, playersBehind, playWord, SAT_SAFE_AVG, sbFirstIn } from '../lib/drill';
import { explainDecision } from '../lib/drillExplain';
import { rngLine } from '../lib/drillRng';
import { TIMEOUT_LINE } from '../lib/drillTimebank';
import { HAND_CLASSES } from '../lib/hands';
import { fmtBuyIns, pct, pctShare, signed } from '../lib/format';
import type { Answer, Prepared } from './DrillTab';

/** PKO / KO: the ICM pool excludes the bounties (QA B-6 P-10). */
const POOL_NOTE = '(quỹ thưởng, không tính bounty)';

const seatPct = (x: number, sat: number) => pct(x * sat, 1);

/** The loss of the verdict line, bb first (D-3: $EV and % pool are in the EV table's muted row). */
function lossText(s: DrillScore, sat?: number): string {
  const bb = `${s.lossBb.toFixed(2)}bb`;
  // Satellite (B-60): the loss as a share of one seat first; bb at the hero's own average chip value.
  if (s.lossShare === null || sat === undefined) return bb;
  return `≈ ${seatPct(s.lossShare, sat)} một ghế (≈ ${bb} theo giá trị chip trung bình của bạn)`;
}

/** What the verdict and the reasons both say about an answer. */
function answerWords(p: Prepared, a: Answer) {
  const { r } = p;
  const { score } = a;
  const word = playWord(r.node.action);
  const nameOf = (x: DrillScore['action']) => (x === 'play' && a.over ? 'all-in lại' : x === 'fold' && sbFirstIn(r.stacks, r.node) ? 'không shove' : actName(x, word));
  return { r, score, word, nameOf, icm: r.mode === 'icm', timeout: a.record.spot.timeout, rng: a.record.spot.rng };
}

/** The grade and the one line under it; SpotView shows it where the buttons were. */
export function Verdict({ p, a }: { p: Prepared; a: Answer }) {
  const { r, score, nameOf, icm, timeout, rng } = answerWords(p, a);
  const chosen = nameOf(score.action);
  const hand = HAND_CLASSES[p.deal.cls].label;
  return (
    <div className="dr-verdict" aria-live="polite">
      <GradeBadge grade={score.grade} />
      <p className="dr-grade-line">
        {!timeout && score.action === score.best ? <><b>{chosen[0].toUpperCase() + chosen.slice(1)}</b> là lựa chọn tốt nhất với {hand}</> : <>
        {hand}: {timeout ? <>hết giờ, tự fold</> : <>bạn chọn <b>{chosen}</b></>};{' '}
        {/* QA T-B P-6: a mixed hand played by the roll can be a hair under the other action's EV. */}
        {rng?.mixed && rng.followed ? 'EV cao hơn một chút là' : 'tốt nhất là'} <b>{nameOf(score.best)}</b></>}
        {score.lossBb > 0 && <> — mất <b>{lossText(score, r.sat)}</b>{icm && r.sat === undefined && ' tương đương (ICM)'}</>}
      </p>
    </div>
  );
}

export function Feedback({ p, a }: { p: Prepared; a: Answer }) {
  const { r, score, word, icm, timeout, rng } = answerWords(p, a);
  const { deal, spot } = p;
  const softened = !timeout && score.grade !== gradeOf(score.lossBb, score.freqChosen);
  const freq = r.freq[deal.cls];
  const diff = heroDiffBb(r, deal.cls);
  // chipEV: net bb; ICM: $EV "0.98 buy-in (9.80% pool)", ≤ 2 decimals (U-4 / D-3), in one muted row of the table.
  const buyIns = (x: number) => (Number.isFinite(x) ? `${fmtBuyIns(x * spot.pool)} buy-in` : '—');
  // The difference signed as the bb cells ("+0.46", "−0.85"; R-4b / U-5): fmtBuyIns digits, a real minus and a plus.
  const buyInDiff = (x: number) => {
    const t = buyIns(x);
    return !Number.isFinite(x) || /^[—<]/.test(t) ? t : x > 0 ? `+${t}` : t.replace(/^(>?)-/, '$1−');
  };
  const ev = (x: number) => (!Number.isFinite(x) ? '—' : icm ? `${buyIns(x)} (${pctShare(x)} pool)` : `${signed(x - r.stacks[r.node.hero], 2)}bb`);
  const why = useMemo(() => explainDecision(r, deal.cls, spot.game.bounty?.units ?? null, drillBountyBb(spot.game, r)), [r, deal.cls, spot.game]);
  return (
    <>
      {r.sat !== undefined && icm && (
        <p className="small dr-sat">
          Bạn có ≈ {seatPct(score.evFold, r.sat)} một ghế nếu fold; {word} ≈ {seatPct(score.evPlay, r.sat)}.
          {score.best === 'fold' && r.stacks[r.node.hero] >= SAT_SAFE_AVG * spot.settings.avgStackBb && ' Satellite: chip thừa gần như không có giá trị — đừng mạo hiểm ghế.'}
        </p>
      )}
      {timeout && <p className="dr-timeout small">{TIMEOUT_LINE}</p>}
      {score.action === 'fold' && score.best === 'play' && sbFirstIn(r.stacks, r.node) && <p className="small">Phần mất này là so với fold. Nếu ở bàn thật bạn limp thì chưa tính được{softened && ', nên chấm nhẹ đi một bậc'}.</p>}
      {softened && playersBehind(r.stacks, r.node) && <p className="small">Lời giải coi như người sau bạn luôn fold. Thật ra họ có thể có bài mạnh, nên fold được chấm nhẹ đi một bậc.</p>}
      {a.over && <p className="small">Điểm chỉ so vào tiền với fold. Ở bàn thật, all-in lại đuổi được người sau bạn, nhưng khi họ vẫn theo thì bạn mất nhiều chip hơn là chỉ call.</p>}
      {rng && <p className={`dr-rng-line small${rng.mixed && !rng.followed && !timeout ? ' warn' : ''}`}>{rngLine(rng, word, !!timeout)}</p>}
      <table className="icm-table small">
        <tbody>
          <tr><td>EV {word} − fold</td><td className={'numc' + (diff > 0 ? ' ok' : diff < 0 ? ' error' : '')}>{signed(diff, 2)}bb{icm && <> (<Term id="bb-equiv">bb tương đương</Term>, chip của bạn)</>}</td></tr>
          <tr><td>Solver</td><td className="numc">{word} {Math.round(100 * freq)}% / fold {100 - Math.round(100 * freq)}%</td></tr>
          {icm ? (
            <tr className="muted"><td>$EV</td><td className="numc">{`${word} ${ev(score.evPlay)} · fold ${ev(score.evFold)} · ${word} − fold ${buyInDiff(score.evPlay - score.evFold)}${spot.game.bounty ? ` ${POOL_NOTE}` : ''}`}</td></tr>
          ) : <>
            <tr><td>EV {word}</td><td className="numc">{ev(score.evPlay)}</td></tr>
            <tr><td>EV fold</td><td className="numc">{ev(score.evFold)}</td></tr>
          </>}
        </tbody>
      </table>
      {why.length > 0 && <ul className="small dr-why">{why.map((t) => <li key={t}>{t}</li>)}</ul>}
      {icm && <p className="muted small">{ICM_STATIC_NOTE}</p>}
    </>
  );
}

export const MiniGrid = memo(function MiniGrid({ p }: { p: Prepared }) {
  const { r, deal } = p;
  const word = playWord(r.node.action);
  return (
    <div className="panel dr-grid">
      <h3>Range {word} của {r.labels[r.node.hero]} — {HAND_CLASSES[deal.cls].label} được tô viền</h3>
      <RangeGrid range={r.shown} highlight={deal.cls} label={`Range ${word} của ${r.labels[r.node.hero]}`} action={word} />
      <p className="muted small">Lời giải Nash push/fold (một người call tối đa), xấp xỉ — không phải solver đầy đủ. Ô ≈ hoà EV hiển thị tần suất của solver.</p>
    </div>
  );
});
