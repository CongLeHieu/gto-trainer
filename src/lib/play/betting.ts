// No-limit hold'em betting for any number of players: who acts, what he may do, when a street ends. The rules only, no strategy; the
// tournament run plays its hands with small raises on it (docs/TRAINER.md §7.1). Seats are in action order before the flop (UTG … SB, BB).
// Chips in big blinds. Pure: every action returns a new state.

const EPS = 1e-9;

export interface Betting {
  /** Chips behind, and in front on this street. */
  behind: number[];
  bet: number[];
  /** Put in over the whole hand, antes left out. */
  paid: number[];
  inHand: boolean[];
  /** Acted since the last full raise: he may still call or fold, not raise again. */
  acted: boolean[];
  /** Seats in the order they act on this street. */
  order: number[];
  /** The bet to match, and the least a raise must add to it. */
  level: number;
  step: number;
  /** Whose turn it is; null: the street is over. */
  turn: number | null;
}

/** What the seat to act may do. `raise`: the total bet of the street he may make, `max` = all-in; null: he cannot. */
export interface Legal { fold: boolean; check: boolean; call: number; raise: { min: number; max: number } | null }
export type Move = { kind: 'fold' } | { kind: 'check' } | { kind: 'call' } | { kind: 'raise'; to: number };

const canAct = (s: Betting, p: number) => s.inHand[p] && s.behind[p] > EPS;
/** What seat p must match: no more than the biggest stack still in can put in (a big blind who is all-in for 0.4bb costs 0.4bb). */
const matchFor = (s: Betting, p: number) => Math.min(s.level, Math.max(0, ...s.order.filter((q) => q !== p && s.inHand[q]).map((q) => s.bet[q] + s.behind[q])));
const owes = (s: Betting, p: number) => matchFor(s, p) - s.bet[p] > EPS;

/** The next seat with something to decide, after seat `from` in the order of the street (null: from the start). */
function nextTurn(s: Betting, from: number | null): number | null {
  if (s.inHand.filter(Boolean).length < 2) return null;
  const n = s.order.length, at = from === null ? -1 : s.order.indexOf(from);
  const others = (p: number) => s.order.some((q) => q !== p && canAct(s, q));
  for (let i = 1; i <= n; i++) {
    const p = s.order[(at + i) % n];
    // against players who are all-in there is nothing to decide but a call
    if (canAct(s, p) && (owes(s, p) || (!s.acted[p] && others(p)))) return p;
  }
  return null;
}

/** Before the flop: `live` = stacks after the antes, `blind` = the blinds posted from them (chips.ts posts). */
export function startPreflop(live: readonly number[], blind: readonly number[]): Betting {
  const n = live.length;
  const s: Betting = {
    behind: live.map((x, p) => x - blind[p]), bet: [...blind], paid: [...blind], inHand: live.map(() => true), acted: live.map(() => false),
    order: live.map((_, p) => p), level: 1, step: 1, turn: null,
  };
  return { ...s, turn: nextTurn(s, null) };
}

/** After the flop the small blind acts first; heads-up the big blind does. */
export const postflopOrder = (n: number): number[] => (n === 2 ? [1, 0] : Array.from({ length: n }, (_, i) => (n - 2 + i) % n));

/** The next street: the bets go to the middle. */
export function nextStreet(s: Betting): Betting {
  const n = s.bet.length, out: Betting = { ...s, bet: s.bet.map(() => 0), acted: s.bet.map(() => false), order: postflopOrder(n), level: 0, step: 1, turn: null };
  return { ...out, turn: nextTurn(out, null) };
}

export function legal(s: Betting): Legal {
  const p = s.turn;
  if (p === null) throw new Error('Không đến lượt ai');
  const all = s.bet[p] + s.behind[p], toCall = Math.max(0, Math.min(matchFor(s, p), all) - s.bet[p]);
  const answered = s.order.some((q) => q !== p && canAct(s, q));
  // he has acted: only a full raise since then lets him raise again, also when several short all-ins add up to one (TDA 47)
  const open = !s.acted[p] || s.level - s.bet[p] >= s.step - EPS;
  const raise = open && answered && all > s.level + EPS ? { min: Math.min(all, s.level + s.step), max: all } : null;
  return { fold: toCall > EPS, check: toCall <= EPS, call: toCall, raise };
}

export function act(s: Betting, m: Move): Betting {
  const p = s.turn, can = legal(s);
  if (p === null) throw new Error('Không đến lượt ai');
  const out: Betting = { ...s, behind: [...s.behind], bet: [...s.bet], paid: [...s.paid], inHand: [...s.inHand], acted: [...s.acted] };
  const put = (to: number) => { const x = to - out.bet[p]; out.bet[p] = to; out.paid[p] += x; out.behind[p] = Math.max(0, out.behind[p] - x); };
  out.acted[p] = true;
  if (m.kind === 'fold') out.inHand[p] = false;
  else if (m.kind === 'check') { if (!can.check) throw new Error('Không check được'); }
  else if (m.kind === 'call') { if (can.call <= EPS) throw new Error('Không có gì để call'); put(s.bet[p] + can.call); }
  else {
    if (!can.raise || m.to < can.raise.min - EPS || m.to > can.raise.max + EPS) throw new Error('Cỡ raise không hợp lệ');
    const by = m.to - s.level;
    put(m.to);
    // an all-in for less than a full raise does not let those who have acted raise again
    if (by >= s.step - EPS) { out.step = by; out.acted = out.acted.map((_, q) => q === p); }
    out.level = m.to;
  }
  return { ...out, turn: nextTurn(out, p) };
}

/** Players still in, and whether the rest of the board just comes (nobody, or one player, has chips to bet). */
export const playersIn = (s: Betting): number[] => s.inHand.flatMap((x, p) => (x ? [p] : []));
export const allInHand = (s: Betting): boolean => s.turn === null && playersIn(s).filter((p) => canAct(s, p)).length < 2;
