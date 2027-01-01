// Small pieces shared by the postflop lab and "Tra cứu → Sau flop".
import { RANKS, rankOf, SUIT_SYMBOLS, suitOf } from '../lib/cards';
import { HAND_CLASSES } from '../lib/hands';
import { largestRemainder } from '../lib/num';
import type { ClassMix, PostflopAction } from '../lib/postflop/postflop';
import type { HandCell } from './HandGrid';

/** Whole percentages of a strategy row that add up to 100 (no "Check 100% · Bet 1%"). */
export const pcts = (freqs: readonly number[]) => largestRemainder(freqs.map((f) => f * 100), 100).map((p) => `${p}%`);

/** Bet / raise sizes get stronger fills as they grow; check and call share the passive colour. */
export function actionColors(actions: readonly Pick<PostflopAction, 'kind'>[]): string[] {
  const aggressive = actions.filter((a) => a.kind === 'bet' || a.kind === 'raise').length;
  let k = 0;
  return actions.map((a) => {
    // fold is hatched: its plain fill is as dark as an empty cell (QA P4-0 D-1)
    if (a.kind === 'fold') return 'repeating-linear-gradient(135deg, var(--act-fold) 0 3px, color-mix(in srgb, var(--act-fold) 45%, #fff) 3px 6px)';
    if (a.kind === 'check' || a.kind === 'call') return 'var(--act-call)';
    if (a.kind === 'allin') return 'var(--act-allin)';
    const shade = aggressive > 1 ? 55 + Math.round((45 * k++) / (aggressive - 1)) : 100;
    return `color-mix(in srgb, var(--act-raise) ${shade}%, #3a2600)`;
  });
}

export const cardLabel = (c: number) => `${RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;

/** Grid cells with the action mix of every hand class (classMix); styles: postflopLab.css, `.pfl-grid`. */
export const mixCells = (mix: readonly ClassMix[], labels: readonly string[], colors: readonly string[]): HandCell[] => HAND_CLASSES.map((h) => {
  const m = mix[h.index];
  if (!(m.weight > 0)) return { className: 'pfl-out', aria: `${h.label}: không có ở nút này`, content: <span>{h.label}</span> };
  return {
    aria: `${h.label}: ${pcts(m.freqs).map((p, i) => `${labels[i]} ${p}`).join(', ')}`,
    content: <>
      <span className="pfl-mix" aria-hidden="true">
        {m.freqs.map((f, i) => (f > 0.005 ? <span key={i} style={{ flexGrow: f, background: colors[i] }} /> : null))}
      </span>
      <span className="on-fill-label">{h.label}</span>
    </>,
  };
});
