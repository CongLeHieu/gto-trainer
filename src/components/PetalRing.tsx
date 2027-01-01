import { DrillGrade, isGood } from '../lib/drill';

/** The moves of one exercise as the painted petals of a plate: one petal per move (look "men lam"). */
const C = 134, AT = { outer: 125, inner: 82 };
const pt = (r: number, t: number) => `${(C + r * Math.sin(t)).toFixed(1)} ${(C - r * Math.cos(t)).toFixed(1)}`;

/** `marks`: the grades of the moves made: good = blue, a little off = brown, wrong = brown and cracked, null (not graded) = a light wash. */
export function PetalRing({ total, marks, unit }: { total: number; marks: readonly (DrillGrade | null)[]; unit: string }) {
  const d = (2 * Math.PI) / total, w = AT.outer - AT.inner, r = (x: number) => AT.outer - w * x;
  const near = marks.filter((m) => m === 'inaccuracy').length, wrong = marks.filter((m) => m && m !== 'inaccuracy' && !isGood(m)).length;
  // A few petals only: they keep the shape of one of twelve instead of spreading over the whole rim.
  const wide = Math.min(1, total / 12);
  return (
    <svg className="petal-ring" viewBox="0 0 268 268" role="img" aria-label={`Đã đi ${marks.length} trên ${total} ${unit}${near ? `, ${near} hơi lệch` : ''}${wrong ? `, ${wrong} sai` : ''}`}>
      <circle cx={C} cy={C} r={132} className="plate" />
      {Array.from({ length: total }, (_, i) => {
        const mid = d * (i + .5), half = (d / 2) * wide, a = (x: number) => mid + half * x, m = marks[i];
        return (
          <g key={i} className={m === undefined ? undefined : m === null ? 'on wash' : isGood(m) ? 'on' : 'off'}>
            <path d={`M${pt(AT.inner, a(-1))}Q${pt(r(.38), a(-.96))} ${pt(AT.outer, mid)}Q${pt(r(.38), a(.96))} ${pt(AT.inner, a(1))}`} />
            {m !== undefined && <path className="paint" d={`M${pt(r(.92), a(-.4))}Q${pt(r(.5), a(-.6))} ${pt(r(.28), mid)}Q${pt(r(.5), a(.6))} ${pt(r(.92), a(.4))}Z`} />}
            {m && m !== 'inaccuracy' && !isGood(m) && <path className="crack" d={`M${pt(r(.2), mid)}L${pt(r(.5), a(.14))}L${pt(r(.66), a(-.14))}L${pt(r(1), mid)}`} />}
          </g>
        );
      })}
      <circle cx={C} cy={C} r={78} className="rim" /><circle cx={C} cy={C} r={73} className="rim thin" />
      <text x={C} y={142} className="count">{marks.length}/{total}</text>
      <text x={C} y={166} className="unit">{unit}</text>
    </svg>
  );
}
