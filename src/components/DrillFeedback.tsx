// Feedback of a drill answer (EVs, reasons) and the range grid of the spot: own lazy chunk (perf T-A F-2) with
// lib/drillExplain.ts, not needed for the first paint of the drill. DrillTab starts loading it when the first spot is
// shown, so it is cached long before the first answer.
import { memo, useMemo } from 'react';
import { seatPct } from './DrillVerdict';
import { RangeGrid } from './RangeGrid';
import { Term } from './Term';
import { gradeOf, drillBountyBb, heroDiffBb, ICM_STATIC_NOTE, playersBehind, playWord, SAT_SAFE_AVG, sbFirstIn } from '../lib/drill';
import { explainDecision } from '../lib/drillExplain';
import { rngLine } from '../lib/drillRng';
import { TIMEOUT_LINE } from '../lib/drillTimebank';
import { HAND_CLASSES } from '../lib/hands';
import { fmtBuyIns, pctShare, signed } from '../lib/format';
import type { Answer, Prepared } from './DrillTab';

/** PKO / KO: the ICM pool excludes the bounties (QA B-6 P-10). */
const POOL_NOTE = '(quỹ thưởng, không tính bounty)';

export function Feedback({ p, a }: { p: Prepared; a: Answer }) {
  const { r, deal, spot } = p;
  const { score } = a;
  const { rng, timeout } = a.record.spot;
  const word = playWord(r.node.action), icm = r.mode === 'icm';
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
      {softened && !r.many && playersBehind(r.stacks, r.node) && <p className="small">Lời giải coi như người sau bạn luôn fold. Thật ra họ có thể có bài mạnh, nên fold được chấm nhẹ đi một bậc.</p>}
      {a.over && <p className="small">Điểm chỉ so vào tiền với fold. Ở bàn thật, all-in lại đuổi được người sau bạn, nhưng khi họ vẫn theo thì bạn mất nhiều chip hơn là chỉ call.</p>}
      {rng && <p className={`dr-rng-line small${rng.mixed && !rng.followed && !timeout ? ' warn' : ''}`}>{rngLine(rng, word, !!timeout)}</p>}
      <table className="icm-table small">
        <tbody>
          <tr><td>EV {word} − fold</td><td className={'numc' + (diff > 0 ? ' ok' : diff < 0 ? ' error' : '')}>{signed(diff, 2)}bb{icm && <> (<Term id="bb-equiv">bb tương đương</Term>, chip của bạn)</>}</td></tr>
          <tr><td>{r.many ? 'Tần suất (ước lượng)' : 'Solver'}</td><td className="numc">{word} {Math.round(100 * freq)}% / fold {100 - Math.round(100 * freq)}%</td></tr>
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
      <p className="muted small">{r.many ? 'Stack ngắn: EV tính bằng cách chơi thử hàng nghìn ván, nhiều người có thể cùng call; range đối thủ là ước lượng.' : 'Lời giải Nash push/fold (một người call tối đa), xấp xỉ — không phải solver đầy đủ.'} Ô ≈ hoà EV hiển thị tần suất{r.many ? ' ước lượng' : ' của solver'}.</p>
    </div>
  );
});
