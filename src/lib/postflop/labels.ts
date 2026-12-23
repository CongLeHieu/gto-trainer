// Labels of the postflop lab's tree view (src/components/PostflopLab.tsx), kept pure so they can be tested. UI text is
// Vietnamese; chip amounts are in bb.
import { fmtBb } from '../format';
import type { PostflopAction, PostflopSolution } from './postflop';

/**
 * Button / breadcrumb label of an action. `x`: contributions at the node, `player`: who acts, `pot`: pot at the start of
 * the solve, `base`: contributions at the start of the node's street (`streetStart`). Bet, raise and all-in amounts
 * count from the start of the street, as players say them (QA P4-1 P-1: on the river they used to include the turn's
 * chips); a bet also shows its share of the pot (QA P4-0 P-7).
 */
export function actionLabel(a: PostflopAction, x: [number, number], player: 0 | 1, pot: number, base: [number, number]): string {
  switch (a.kind) {
    case 'fold': return 'Fold';
    case 'check': return 'Check';
    case 'call': return `Call ${fmtBb(a.to - x[player])} bb`;
    case 'bet': return `Bet ${Math.round(((a.to - x[player]) / (pot + x[0] + x[1])) * 100)}% pot · ${fmtBb(a.to - base[player])} bb`;
    case 'raise': return `Raise lên ${fmtBb(a.to - base[player])} bb`;
    case 'allin': return `All-in ${fmtBb(a.to - base[player])} bb`;
  }
}

/**
 * Note after an action that ends the play, or null when the action leads to more decisions. A chance node whose rivers
 * go straight to showdown follows either a called all-in or, with no chips behind (stack 0), a check (QA P4-1 T-2).
 */
export function endNote(sol: PostflopSolution, a: PostflopAction): string | null {
  const n = sol.nodes[a.child];
  if (n.type === 'decision') return null;
  if (n.type !== 'chance') return 'kết thúc';
  if (sol.nodes[n.children[0]]?.type === 'decision') return null;
  return a.kind === 'call' ? 'all-in, chia nốt river' : 'hết chip, chia nốt river';
}

/**
 * Header facts of a node: pot now, effective stack behind (once any bet is called) and, when no bet is pending, the
 * stack-to-pot ratio (QA P4-1 P-5).
 */
export function potLabel(pot: number, stack: number, x: [number, number]): string {
  const now = pot + x[0] + x[1];
  const behind = Math.max(0, stack - Math.max(x[0], x[1]));
  const spr = x[0] === x[1] && now > 0 ? ` (SPR ${fmtBb(behind / now)})` : '';
  return `pot ${fmtBb(now)} bb · còn ${fmtBb(behind)} bb${spr}`;
}

/** Exploitability for display: a converged tiny tree can come out at -1e-12, which must not read "-0.00" (QA P4-1 T-4). */
export const fmtExploitability = (e: number) => Math.max(0, e).toFixed(2);
