// Which decision of the preflop solution a seat at the table is at, from what happened before it (docs/TRAINER.md §7.1). The solution
// has at most three players in a pot; what goes beyond it (a second caller, a raise after two callers) has no decision there: null.
import { nodeKey, PreflopNodeSolution, PreflopOpenerResult, PREFLOP_CALL_NODES, PREFLOP_SEAT_NODES } from '../preflop';

/** An action that puts chips in, in order; folds are left out. `call` of the SB first in is a limp, of the BB after it a check. */
export interface LineAct { seat: number; kind: 'call' | 'raise' | 'allin' }

/** The key of the decision of `seat` after `line`; `line[0]` is the opener. null: the solution has none. */
export function lineKey(line: readonly LineAct[], seat: number): string | null {
  const [open, a, b, c, d, ...rest] = line, k = open?.seat;
  if (!open) return 'open';
  if (rest.length) return null;
  const key = (name: string, j?: number, i?: number) => nodeKey(name, j, i);
  if (open.kind === 'call') {
    if (!a) return key('vsLimp', seat);
    if (!b) return seat === k ? key(a.kind === 'allin' ? 'vsLimpJam' : 'vsIso', a.seat) : null;
    return !c && b.kind === 'allin' && seat === a.seat ? key('vsLimpRaise', seat) : null;
  }
  if (open.kind === 'allin') {
    if (!a) return key('vsJam', seat);
    if (b) return !c && a.kind === 'call' && b.kind === 'allin' && seat === a.seat ? key('callVsReJam', a.seat, b.seat) : null;
    return key(a.kind === 'allin' ? 'vsReJam' : 'vsJamCall', a.seat, seat);
  }
  if (!a) return key('vsRaise', seat);
  const j = a.seat;
  if (a.kind === 'call') {
    if (!b) return key('vsCall', j, seat);
    const i = b.seat;
    if (b.kind === 'call') return null;
    const jam = b.kind === 'allin';
    if (!c) return seat === k ? key(jam ? 'vsSqueezeJam' : 'vsSqueeze', j, i) : seat === j ? key(jam ? 'callVsSqueezeJam' : 'callVsSqueeze', j, i) : null;
    if (c.seat === k && !d) {
      if (seat === j) return key(jam ? 'callVsJamCalled' : c.kind === 'call' ? 'callVsCalled' : 'callVsBackJam', j, i);
      return seat === i && !jam && c.kind === 'allin' ? key('squeezeVsJam', j, i) : null;
    }
    if (c.seat === j && !d) return seat === i && c.kind === 'allin' ? key('squeezeVsCallJam', j, i) : null;
    return d && seat === i && c.kind === 'allin' && d.kind === 'call' ? key('squeezeVsBoth', j, i) : null;
  }
  if (a.kind === 'allin') {
    if (!b) return seat === k ? key('vsResponderJam', j) : key('coldJam', j, seat);
    return !c && seat === k ? key(b.kind === 'allin' ? 'vsColdReJam' : 'vsColdCall', j, b.seat) : null;
  }
  if (!b) return seat === k ? key('vs3bet', j) : key('cold3bet', j, seat);
  if (b.seat !== k) {
    if (b.kind !== 'allin') return null;
    if (!c) return seat === k ? key('vsCold4bet', j, b.seat) : seat === j ? key('threeBetVsCold', j, b.seat) : null;
    return !d && c.seat === k && c.kind === 'call' && seat === j ? key('threeBetVsBoth', j, b.seat) : null;
  }
  if (!c) return seat === j ? key(b.kind === 'allin' ? 'vs4bet' : 'vs4betRaise', j) : null;
  return !d && c.kind === 'allin' && seat === k ? key('vs5bet', j) : null;
}

/** The strategy and values at a decision key (`lineKey`). */
export function atKey(res: PreflopOpenerResult, key: string): PreflopNodeSolution | null {
  if (key === 'open') return res.open;
  const [name, ...at] = key.split(':'), [j, i] = at.map(Number);
  if ((PREFLOP_SEAT_NODES as readonly string[]).includes(name)) return res[name as (typeof PREFLOP_SEAT_NODES)[number]][j] ?? null;
  if ((PREFLOP_CALL_NODES as readonly string[]).includes(name)) return res.calls[name as (typeof PREFLOP_CALL_NODES)[number]][j]?.[i] ?? null;
  return res.extra?.[key] ?? null;
}

/** What follows a 3-bet: the solver has it once alone and once with a short seat i all-in beside the two ("vs3bet+i:j"). */
const AFTER_THREE_BET = ['vs3bet', 'vs4bet', 'vs4betRaise', 'vs5bet'] as const;
/**
 * The solution as it fits this hand after seat j's 3-bet or all-in. A result counts a very short blind as all-in beside them when he mostly
 * is (preflopStudy.ts besideShort); at the table he has acted: `short` is the seat that came in for less than the 3-bet, null: nobody did.
 */
export function asPlayed<T extends PreflopOpenerResult>(res: T, j: number, short: number | null): T {
  const { extra, beside } = res;
  if (!extra || (short === null && !beside)) return res;
  const out: T = { ...res }, set = (name: (typeof AFTER_THREE_BET)[number] | 'vsResponderJam', x: PreflopNodeSolution | null) => { (out[name] = res[name].slice())[j] = x; };
  const threeBet = beside?.threeBet.slice() ?? res.vsRaise.map(() => null), jam = beside?.jam.slice() ?? res.vsRaise.map(() => null);
  if (short !== null) {
    for (const name of AFTER_THREE_BET) set(name, extra[`${name}+${short}:${j}`] ?? null);
    threeBet[j] = short;
  } else if (extra[`vs3bet:${j}`]) {
    for (const name of AFTER_THREE_BET) set(name, extra[`${name}:${j}`] ?? null);
    threeBet[j] = null;
  }
  // a call of the all-in has its own decision (vsColdCall)
  if (extra[`vsResponderJam:${j}`]) { set('vsResponderJam', extra[`vsResponderJam:${j}`]); jam[j] = null; }
  return { ...out, beside: { threeBet, jam } };
}
