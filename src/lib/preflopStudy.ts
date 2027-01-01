// Preflop Study (Phase 3 batch 1a, docs/PREFLOP.md §4; batch 2 nodes §9.3): the game of the tournament settings at a
// uniform stack, the node the user picked (RFI / facing an open raise / facing an open all-in; facing a 3-bet / 3-bet
// shove / 4-bet / 4-bet shove / 5-bet shove) and the node report shown by the UI (PreflopStudy.tsx). Pure; runs on the
// main thread on a solved opener sub-game (preflop.ts, solved in the worker).
import { callProb, nodePositions, positionLabels, RARE_NODE, seatOrder, settingsHero, TieEquityMatrix, vsRange } from './chips';
import { fmtBb, fmtInt, pct, pctShare, signed } from './format';
import { HAND_CLASSES, rangeWeight } from './hands';
import { clamp, largestRemainder } from './num';
import {
  mapCallNodes, PfAction, PreflopCallNode, PreflopCallNodes, PreflopGame, PreflopNodeSolution, PreflopOpenerResult, PREFLOP_REACH_EPS, PreflopSeatNode, PREFLOP_TARGET, tableDepth,
} from './preflop';
import { PF_GRID } from './preflopGrid';
import type { PreflopGridNote, PreflopSource } from './preflopService';
import { hasSeatStacks, settingsSeatOrder } from './pushfoldMulti';
import { STAGE_LABELS, type TournamentSettings } from './tournament';

const N = 169;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);

/**
 * Study node kinds. First decisions: 'rfi' (the opener), 'vsRaise' / 'vsJam' (a responder facing the open). Batch 2
 * (B-44, §9.3): the opener facing the responder's 3-bet ('vs3bet'), his jam over the raise ('vs3betJam') or his 5-bet
 * jam over the opener's 4-bet ('vs5bet'); the 3-bettor facing the opener's 4-bet to size ('vs4bet') or 4-bet jam
 * ('vs4betJam'). SB limp (B-46, §10; settings `open.sb` = 'limpRaise'; always SB vs BB): the BB behind the limp ('vsLimp'),
 * the limper facing the BB's raise ('vsIso') or all-in ('vsLimpJam'), the BB facing the limper's all-in over his raise
 * ('vsLimpRaise'). Cold calls (B-47): somebody called the open before the hero ('vsCall'), and the squeeze over that call as
 * the opener, the caller and the squeezer meet it (names of PREFLOP_CALL_NODES).
 */
export type PreflopNodeKind = PreflopPairKind | PreflopColdNode;
/** The kinds between the opener and one other seat. */
type PreflopPairKind = 'rfi' | 'vsRaise' | 'vsJam' | 'vs3bet' | 'vs3betJam' | 'vs4bet' | 'vs4betJam' | 'vs5bet' | PreflopLimpKind;
type PreflopSeatKind = Exclude<PreflopPairKind, 'rfi'>;
export type PreflopLimpKind = 'vsLimp' | 'vsIso' | 'vsLimpJam' | 'vsLimpRaise';
export type PreflopFacingKind = Exclude<PreflopNodeKind, 'rfi'>;
export const PF_LIMP_KINDS: readonly PreflopLimpKind[] = ['vsLimp', 'vsIso', 'vsLimpJam', 'vsLimpRaise'];
export const PF_SEAT_KINDS: readonly PreflopSeatKind[] = ['vsRaise', 'vsJam', 'vs3bet', 'vs3betJam', 'vs4bet', 'vs4betJam', 'vs5bet', ...PF_LIMP_KINDS];
/** A node after the SB's limp. */
export const isLimpKind = (kind: PreflopNodeKind): kind is PreflopLimpKind => (PF_LIMP_KINDS as readonly PreflopNodeKind[]).includes(kind);

/** The kinds with a third player that can be studied; the solver's other ones are rarer answers inside the same lines. */
export const PF_COLD_KINDS = ['vsCall', 'vsSqueeze', 'callVsSqueeze', 'squeezeVsJam', 'squeezeVsCallJam', 'vsSqueezeJam', 'callVsSqueezeJam', 'cold3bet', 'coldJam'] as const satisfies readonly PreflopCallNode[];
export type PreflopColdNode = (typeof PF_COLD_KINDS)[number];
/** A node after somebody cold-called, 3-bet or jammed over the open in front of the hero. */
export const isCallKind = (kind: PreflopNodeKind): kind is PreflopColdNode => (PF_COLD_KINDS as readonly PreflopNodeKind[]).includes(kind);

/** The result field of each seat kind (seat-indexed by the responder). */
export const PF_KIND_NODE: Record<PreflopSeatKind, PreflopSeatNode> = {
  vsRaise: 'vsRaise', vsJam: 'vsJam', vs3bet: 'vs3bet', vs3betJam: 'vsResponderJam', vs4bet: 'vs4betRaise', vs4betJam: 'vs4bet', vs5bet: 'vs5bet',
  vsLimp: 'vsLimp', vsIso: 'vsIso', vsLimpJam: 'vsLimpJam', vsLimpRaise: 'vsLimpRaise',
};

/** Kinds whose hero is the opener (he picks the responder he faces); the others' hero is a responder (he picks the opener). */
export const isOpenerHero = (kind: PreflopNodeKind): boolean => kind === 'rfi' || kind === 'vs3bet' || kind === 'vs3betJam' || kind === 'vs5bet'
  || kind === 'vsIso' || kind === 'vsLimpJam' || kind === 'vsSqueeze' || kind === 'vsSqueezeJam';
/** A later node: neither the first decision (RFI) nor facing the open (raise, all-in or the SB's limp). */
export const isAfterRaise = (kind: PreflopNodeKind): boolean => kind !== 'rfi' && kind !== 'vsRaise' && kind !== 'vsJam' && kind !== 'vsLimp' && kind !== 'vsCall' && kind !== 'cold3bet' && kind !== 'coldJam';
/** A node settled by an all-in: call or fold, no play after the flop. */
export const isCallVsJam = (kind: PreflopNodeKind): boolean => kind === 'vsJam' || kind === 'vs3betJam' || kind === 'vs4betJam' || kind === 'vs5bet'
  || kind === 'vsLimpJam' || kind === 'vsLimpRaise' || kind === 'squeezeVsJam' || kind === 'squeezeVsCallJam' || kind === 'vsSqueezeJam' || kind === 'callVsSqueezeJam' || kind === 'coldJam';

/**
 * What the user picked. Positions are counted from the BB (0 = BB, 1 = SB, 2 = BTN …) so they survive table changes;
 * heroFromBb null = the settings' hero seat; openerFromBb null = the default opener for the hero (the position just
 * before the hero; BB: the BTN); villainFromBb (opener-hero kinds after the open: the responder who 3-bet / jammed)
 * null or absent = defaultResponder. After a cold call the picks are the opener, the caller (`callerFromBb`, default
 * defaultCaller) and, for the opener and the caller, the seat that squeezed (`villainFromBb`).
 */
export interface PreflopChoice { stackBb: number; kind: PreflopNodeKind; heroFromBb: number | null; openerFromBb: number | null; villainFromBb?: number | null; callerFromBb?: number | null; /** The stacks of the settings, seat by seat, instead of `stackBb` (B-48). */ perSeat?: boolean }

/**
 * A node: the hero (who decides), the opener (whose sub-game it is) and the responder of the result's seat-indexed
 * nodes (absent = the hero; RFI: unused). After a cold call: `caller`, and the responder is the seat that acts behind him.
 */
export interface PreflopNode { kind: PreflopNodeKind; hero: number; opener: number; responder?: number; caller?: number }

/**
 * The place in Study of a scored uniform-stack decision, for a table with the settings' `own` game; null when that game is another one
 * (ante, open size, heads-up, the opener's seat missing). A sub-game only depends on the seats from the opener on, except for the pot of a classic ante.
 */
export function studyChoice(plan: { game: PreflopGame; node: PreflopNode }, own: PreflopGame): PreflopChoice | null {
  const { game, node } = plan, seat = (p: number) => game.n - 1 - p;
  const sbOpens = node.opener === game.n - 2;
  if (game.stacks || (game.n === 2) !== (own.n === 2) || seat(node.opener) > own.n - 1 || game.openBb !== own.openBb || game.ante.type !== own.ante.type
    || Math.abs(game.ante.amount - own.ante.amount) > 1e-9 || (game.ante.type === 'classic' && game.n !== own.n) || (sbOpens && !!game.sbLimp !== !!own.sbLimp)) return null;
  return {
    stackBb: game.stackBb, kind: node.kind, heroFromBb: seat(node.hero), openerFromBb: seat(node.opener),
    villainFromBb: node.responder === undefined ? null : seat(node.responder), callerFromBb: node.caller === undefined ? null : seat(node.caller),
  };
}

/** The responder seat of a node (index into the result's seat-indexed nodes). */
export const responderOf = (node: PreflopNode): number => node.responder ?? node.hero;
/** The other player of a facing node: the responder when the hero is the opener, else the opener. */
export const villainOf = (node: PreflopNode): number =>
  (isOpenerHero(node.kind) || node.hero === node.caller ? responderOf(node) : ['squeezeVsCallJam', 'cold3bet', 'coldJam'].includes(node.kind) ? node.caller! : node.opener);

/** The node kinds and their labels, as shown by Preflop Study and the Ranges import (one wording, B-81). */
export const PF_NODE_LABELS: readonly (readonly [PreflopNodeKind, string])[] = [['rfi', 'Open (RFI)'], ['vsRaise', 'Gặp open raise'], ['vsJam', 'Gặp open shove']];
/** Batch 2 (B-44) node kinds of Preflop Study, after a raise. */
export const PF_LATER_NODE_LABELS: readonly (readonly [PreflopNodeKind, string])[] = [
  ['vs3bet', 'Gặp 3-bet'], ['vs3betJam', 'Gặp 3-bet shove'], ['vs4bet', 'Gặp 4-bet'], ['vs4betJam', 'Gặp 4-bet shove'], ['vs5bet', 'Gặp 5-bet shove'],
];

/** The nodes with a third player (B-47). */
export const PF_CALL_NODE_LABELS: readonly (readonly [PreflopColdNode, string])[] = [
  ['vsCall', 'Gặp open và call'], ['cold3bet', 'Gặp open và 3-bet'], ['coldJam', 'Gặp open và 3-bet shove'], ['vsSqueeze', 'Open, gặp squeeze'], ['vsSqueezeJam', 'Open, gặp squeeze shove'], ['callVsSqueeze', 'Call open, gặp squeeze'],
  ['callVsSqueezeJam', 'Call open, gặp squeeze shove'], ['squeezeVsJam', 'Squeeze, người open shove'], ['squeezeVsCallJam', 'Squeeze, người call shove'],
];
/** The nodes after the SB's limp (B-46), offered when the settings let the SB limp. */
export const PF_LIMP_NODE_LABELS: readonly (readonly [PreflopLimpKind, string])[] = [
  ['vsLimp', 'BB gặp SB limp'], ['vsIso', 'SB limp, gặp raise'], ['vsLimpJam', 'SB limp, gặp shove'], ['vsLimpRaise', 'BB raise limp, gặp shove'],
];

/** The situations as the views list them, one line per group. */
export const PF_NODE_GROUPS: readonly (readonly [string, readonly (readonly [PreflopNodeKind, string])[]])[] = [
  ['Quyết định đầu', PF_NODE_LABELS], ['Bị raise lại', PF_LATER_NODE_LABELS], ['Có cold call, squeeze', PF_CALL_NODE_LABELS], ['SB limp', PF_LIMP_NODE_LABELS],
];

/** Uniform-stack range of the UI (the solver accepts 10–100). */
export const PF_MIN_STACK = 15;
export const PF_MAX_STACK = 60;
/** The quick stack buttons and the snapping slider: the grid stacks (QA P3-1b R-9: one list). */
export const PF_QUICK_STACKS: readonly number[] = PF_GRID.stacks;
/** The push/fold Study covers ≤ 20bb: below this the view links to it. */
export const PF_PUSHFOLD_MAX = 20;
/** A class is "mixed" when no action reaches this frequency. */
export const PF_PURE = 0.9;
/**
 * A shown facing node whose opener range is below this share of hands gets the "range rất hẹp" note (QA P3-1b P-5):
 * there the EVs move by up to ±0.4bb between two equally valid solves (grid vs fresh), the frequencies do not.
 */
export const PF_NARROW_RANGE = 0.03;
/**
 * The same note on the nodes after a raise (QA B-44a R-3), with a lower threshold: the villain's range there (a 3-bet,
 * a 4-bet, a 5-bet jam) is narrow by nature, so the 3% of the first nodes would fire almost always.
 */
export const PF_NARROW_LATER = 0.01;

/** The solver game of the settings: table size, antes, open size and whether the SB may limp; every seat holds `stackBb`, or with `perSeat` (and stacks in the settings) its own. */
export function preflopGameFromSettings(s: TournamentSettings, stackBb: number, perSeat = false): PreflopGame {
  const stacks = perSeat && hasSeatStacks(s) ? settingsSeatOrder(s, s.stacks!.length).map((i) => s.stacks![i]) : undefined;
  return { ...(stacks ? { n: stacks.length, stackBb: tableDepth(stacks), stacks } : { n: s.tableSize, stackBb }), ante: { ...s.ante }, openBb: s.open.openBb, ...(s.open.sb === 'limpRaise' ? { sbLimp: true } : {}) };
}

/** The SB's options in the settings line: "SB limp hoặc raise 3bb" / "SB chỉ raise 3bb"; heads-up the SB is the button. `n`: the players at the table (own stacks: fewer than its seats). */
export function sbText(s: Pick<TournamentSettings, 'tableSize' | 'open'>, n: number = s.tableSize): string {
  const size = n >= 3 ? s.open.openBb + 1 : s.open.openBb;
  return `${n >= 3 ? 'SB' : 'SB/BTN'} ${s.open.sb === 'limpRaise' ? 'limp hoặc raise' : 'chỉ raise'} ${fmtBb(size)}bb`;
}

/** Position (action order) of the settings' hero seat at a table of n with the settings' button, else the BTN. */
export function settingsHeroPosition(s: TournamentSettings, n: number): number {
  const b = Number.isInteger(s.buttonSeat) && s.buttonSeat >= 1 && s.buttonSeat <= n ? s.buttonSeat - 1 : 0;
  return settingsHero(s, { seats: seatOrder(n, b).map((i) => i + 1) });
}

/** Default opener facing an open: the position just before the hero; the BB faces the BTN (n ≥ 3). */
export const defaultOpener = (n: number, hero: number): number => (hero === n - 1 && n >= 3 ? n - 3 : hero - 1);

/**
 * Default opener of a facing node kind: vs a raise `defaultOpener`; vs an all-in the BB faces the SB (the most studied
 * jam node, B-63), any other hero the position just before him (heads-up: position 0 either way).
 */
export const defaultOpenerOf = (n: number, kind: PreflopNodeKind, hero: number): number =>
  kind === 'vsJam' && hero === n - 1 ? n - 2 : defaultOpener(n, hero);

/**
 * Default responder an opener faces after his raise (opener-hero kinds): the BTN for an opener before it (the most
 * common 3-bettor in position), else the BB.
 */
export const defaultResponder = (n: number, opener: number): number => (opener < n - 3 ? n - 3 : n - 1);

/** Default cold caller between the opener and the seat behind him: the BTN, else the last seat before that one. */
export const defaultCaller = (n: number, opener: number, behind: number): number => (opener < n - 3 && behind > n - 3 ? n - 3 : behind - 1);

/** The node of a kind after a cold call: opener k, caller c, seat i behind him. */
export const callNode = (kind: PreflopColdNode, k: number, c: number, i: number): PreflopNode => ({
  kind, opener: k, caller: c, responder: i, hero: kind === 'vsSqueeze' || kind === 'vsSqueezeJam' ? k : kind === 'callVsSqueeze' || kind === 'callVsSqueezeJam' ? c : i,
});

/** The hero position asked for (settings or the picked one), rounded into the table; may be one no node of this kind has. */
export const requestedHero = (n: number, c: Pick<PreflopChoice, 'heroFromBb'>, heroDefault: number): number =>
  clamp(Math.round(c.heroFromBb === null ? heroDefault : n - 1 - c.heroFromBb), 0, n - 1);

/**
 * The node for a table of n: RFI hero ∈ UTG..SB (opener = hero); facing nodes hero ∈ first responder..BB and the
 * opener before the hero. `heroDefault` (position) is used when heroFromBb is null. Facing an open, a hero at position
 * 0 (who never faces one: from the settings, or picked on the RFI node and carried over) becomes the BB (B-63), not
 * the rare "UTG+1 vs UTG".
 */
export function preflopNode(n: number, c: Pick<PreflopChoice, 'kind' | 'heroFromBb' | 'openerFromBb' | 'villainFromBb' | 'callerFromBb'>, heroDefault: number): PreflopNode {
  if (isLimpKind(c.kind)) return limpNode(n, c.kind);
  const raw = requestedHero(n, c, heroDefault);
  if (isCallKind(c.kind)) {
    // Three seats in order: opener < caller < the seat behind; the hero's own seat first, the others fitted around it.
    const seat = (fromBb: number | null | undefined, lo: number, hi: number, fallback: number) => clamp(Math.round(fromBb == null ? fallback : n - 1 - fromBb), lo, hi);
    if (isOpenerHero(c.kind)) {
      const k = clamp(raw, 0, n - 3), i = seat(c.villainFromBb, k + 2, n - 1, n - 1);
      return callNode(c.kind, k, seat(c.callerFromBb, k + 1, i - 1, defaultCaller(n, k, i)), i);
    }
    if (c.kind === 'callVsSqueeze' || c.kind === 'callVsSqueezeJam') {
      const call = clamp(raw, 1, n - 2);
      return callNode(c.kind, seat(c.openerFromBb, 0, call - 1, call - 1), call, seat(c.villainFromBb, call + 1, n - 1, n - 1));
    }
    const i = raw < 2 ? n - 1 : raw, k = seat(c.openerFromBb, 0, i - 2, Math.max(0, i === n - 1 ? n - 4 : i - 2));
    return callNode(c.kind, k, seat(c.callerFromBb, k + 1, i - 1, defaultCaller(n, k, i)), i);
  }
  if (isOpenerHero(c.kind)) {
    const { hero } = nodePositions(n, true, raw, null);
    if (c.kind === 'rfi') return { kind: c.kind, hero, opener: hero };
    const v = c.villainFromBb ?? null;
    const responder = v === null ? defaultResponder(n, hero) : clamp(Math.round(n - 1 - v), hero + 1, n - 1);
    return { kind: c.kind, hero, opener: hero, responder };
  }
  const hero = raw === 0 ? n - 1 : raw;
  return { kind: c.kind, ...nodePositions(n, false, hero, c.openerFromBb, (h) => defaultOpenerOf(n, c.kind, h)) };
}

/** The only node of a limp kind: the SB (heads-up: the button) limped and the BB is behind him. */
export const limpNode = (n: number, kind: PreflopLimpKind): PreflopNode =>
  (isOpenerHero(kind) ? { kind, hero: n - 2, opener: n - 2, responder: n - 1 } : { kind, hero: n - 1, opener: n - 2 });

/**
 * The note next to "Vị trí hero" when the node shows another hero (`shown`, the node's) than the one `asked`
 * (requestedHero): facing an open "UTG không gặp open → BB", on RFI "BB không open → SB" (FIX-1 T-7); else null.
 */
export function heroNote(n: number, kind: PreflopNodeKind, asked: number, shown: number): string | null {
  if (shown === asked || isLimpKind(kind)) return null;
  const labels = positionLabels(n);
  return `${labels[asked]} ${isOpenerHero(kind) ? 'không open' : 'không gặp open'} → ${labels[shown]}`;
}

/**
 * The opener to keep when the hero changes on a facing node (QA P3-1a R-2): the picked opener stays while it still acts
 * before the new hero, so switching between responders of the same opener needs no new solve; else null (default).
 */
export function keepOpener(n: number, c: Pick<PreflopChoice, 'kind' | 'openerFromBb'>, heroFromBb: number): number | null {
  if (isOpenerHero(c.kind) || c.openerFromBb === null) return null;
  return n - 1 - c.openerFromBb < n - 1 - heroFromBb ? c.openerFromBb : null;
}

/** The responder to keep when the opener-hero changes (the picked one while it still acts after him); else null (default). */
export function keepVillain(c: Pick<PreflopChoice, 'villainFromBb'>, heroFromBb: number): number | null {
  const v = c.villainFromBb ?? null;
  return v !== null && v < heroFromBb ? v : null;
}

/** The solved node of a sub-game (null when the result does not have it, e.g. no 4-bet to size at this stack). */
export function nodeSolution(res: PreflopOpenerResult, node: PreflopNode): PreflopNodeSolution | null {
  if (node.kind === 'rfi') return res.open;
  if (isCallKind(node.kind)) return res.calls[node.kind][node.caller!]?.[responderOf(node)] ?? null;
  return res[PF_KIND_NODE[node.kind]][responderOf(node)] ?? null;
}

/** From this share of his hands on a short seat behind the 3-bettor counts as in the pot. */
const SHORT_IN = 0.5;
/**
 * Own stacks: a very short seat behind the 3-bettor (a 2–3bb blind) mostly goes all-in too, so what follows is played beside him. The opener's
 * and the 3-bettor's answers are then those with him in; the ones without him, which hardly come up, move to `extra` (resultProfile still has them).
 */
export function besideShort(res: PreflopOpenerResult): PreflopOpenerResult {
  if (!res.stacks || !res.extra) return res;
  const { n, stacks, calls } = res, extra = { ...res.extra }, out = { ...res, extra };
  const often = (j: number, has: (i: number) => boolean, act: PfAction, key: 'cold3bet' | 'coldJam'): number | null => {
    let seat: number | null = null, most = SHORT_IN;
    for (let i = j + 1; i < n; i++) {
      const f = has(i) ? rangeWeight(actionFreq(calls[key][j][i], act) ?? new Float64Array(N)) : 0;
      if (f >= most) { most = f; seat = i; }
    }
    return seat;
  };
  const swap = (key: PreflopSeatNode, j: number, to: PreflopNodeSolution | null) => {
    const old = out[key][j];
    if (old) extra[`${key}:${j}`] = old;
    (out[key] = out[key].slice())[j] = to;
  };
  const seats = Array.from({ length: n }, (_, j) => j);
  const threeBet = seats.map((j) => often(j, (i) => !!extra[`vs3bet+${i}:${j}`], 'allin', 'cold3bet'));
  const jam = seats.map((j) => often(j, (i) => stacks[i] < stacks[j] && !!calls.vsColdCall[j][i], 'call', 'coldJam'));
  for (const j of seats) {
    if (threeBet[j] !== null) for (const key of ['vs3bet', 'vs4bet', 'vs4betRaise', 'vs5bet'] as const) swap(key, j, extra[`${key}+${threeBet[j]}:${j}`] ?? null);
    if (jam[j] !== null) swap('vsResponderJam', j, calls.vsColdCall[j][jam[j]!]);
  }
  return { ...out, beside: { threeBet, jam } };
}
/** The short seat all-in beside the two players of a node (besideShort), or null. */
export function besideSeat(res: Pick<PreflopOpenerResult, 'beside'>, node: PreflopNode): number | null {
  const by = node.kind === 'vs3betJam' ? res.beside?.jam : ['vs3bet', 'vs4bet', 'vs4betJam', 'vs5bet'].includes(node.kind) ? res.beside?.threeBet : null;
  return by?.[responderOf(node)] ?? null;
}

/** What the action puts in (bb to; NaN without it). */
export const actionSize = (s: { actions: PfAction[]; sizes: number[] } | null | undefined, a: PfAction): number => {
  const i = s ? s.actions.indexOf(a) : -1;
  return i >= 0 ? s!.sizes[i] : NaN;
};
const actionFreq = (s: PreflopNodeSolution | null, a: PfAction): Float64Array | null => {
  const i = s ? s.actions.indexOf(a) : -1;
  return i >= 0 ? s!.freq[i] : null;
};
const times = (a: ArrayLike<number>, b: ArrayLike<number> | null): number[] => Array.from(a, (x, h) => x * (b ? b[h] : 0));

/**
 * The hero's own reach of a node per class (the probability of his own earlier actions; null = 1, a first decision):
 * the opener's raise (× his 4-bet for vs 5-bet) or limp, the responder's 3-bet or raise over the limp.
 */
export function heroReach(res: PreflopOpenerResult, node: PreflopNode): number[] | null {
  const j = responderOf(node), c = node.caller ?? -1;
  const raise = actionFreq(res.open, 'raise');
  const threeBet = actionFreq(res.vsRaise[j] ?? null, 'raise');
  switch (node.kind) {
    case 'rfi': case 'vsRaise': case 'vsJam': case 'vsLimp': case 'vsCall': case 'cold3bet': case 'coldJam': return null;
    case 'callVsSqueeze': case 'callVsSqueezeJam': return Array.from(actionFreq(res.vsRaise[c], 'call') ?? new Float64Array(N));
    case 'squeezeVsJam': case 'squeezeVsCallJam': return Array.from(actionFreq(res.calls.vsCall[c][j], 'raise') ?? new Float64Array(N));
    case 'vsIso': case 'vsLimpJam': return Array.from(actionFreq(res.open, 'call') ?? new Float64Array(N));
    case 'vsLimpRaise': return Array.from(actionFreq(res.vsLimp[j] ?? null, 'raise') ?? new Float64Array(N));
    case 'vs3bet': case 'vs3betJam': case 'vsSqueeze': case 'vsSqueezeJam': return raise ? Array.from(raise) : null;
    case 'vs5bet': return raise ? times(raise, actionFreq(res.vs3bet[j] ?? null, 'raise')) : null;
    case 'vs4bet': case 'vs4betJam': return threeBet ? Array.from(threeBet) : null;
  }
}

export interface PreflopActionSummary { action: PfAction; size: number; pct: number; combos: number }

/** Options closer than this in EV (bb) are ties: which one is on top is noise. */
export const BEST_TIE_BB = 0.05;
/** From this stack an all-in is not named the best play while a smaller one that beats folding is within smallPlayBb of it. */
export const DEEP_JAM_BB = 20;
/** From this stack the model jams more than anyone does. */
export const VERY_DEEP_JAM_BB = 30;
/**
 * Up to VERY_DEEP_JAM_BB the smaller play of a hand people do shove there (pairs, AK, AQ, AJ) must be one the solution makes, or its
 * best reads against its own table (77 in the SB: all-in 97 %; realism 5, P-8). Of other hands, A5o first in, the all-in is no lesson;
 * over a raise it is one below VERY_DEEP_JAM_BB, with any hand (JTs in the CO at 20bb: all-in 99 %).
 */
const SMALL_PLAYED = 0.1;
const SHOVED = HAND_CLASSES.map((c) => c.type === 'pair' || (c.hi === 12 && c.lo >= 9)); // 12 = A, 9 = J
const smallPlayBb = (stackBb: number) => (stackBb >= 40 ? 0.5 : stackBb >= VERY_DEEP_JAM_BB ? 0.2 : 0.1);

export interface PreflopReport {
  node: PreflopNode;
  labels: string[];
  /** Stack of every seat; with `stacks` the most the hero can lose to the villain (first in: to the biggest stack behind him). */
  stackBb: number;
  stacks?: readonly number[];
  /** The seat all-in beside the two (besideShort). */
  beside?: number;
  actions: PfAction[];
  sizes: number[];
  /** Per action, 169: frequency rounded to 3 decimals (each row sums to 1). */
  freq: number[][];
  /** Per action, 169: EV minus the EV of the base action (`base`) in bb. */
  evVsFold: number[][];
  /** The action the EVs are relative to: fold, or the check where the hero cannot fold (BB behind a limp). */
  base: 'fold' | 'check';
  /** Per class: index (in `actions`) of the best action: the highest EV; within BEST_TIE_BB of it the most played one (from DEEP_JAM_BB not an all-in). */
  best: number[];
  /** Per class: true when `best` was named by the deep-stack rule (a smaller play over a tied all-in, DEEP_JAM_BB / SMALL_PLAY_BB). */
  bestDeep?: boolean[];
  /**
   * Per action: % of the hands reaching the node and combos (first decisions: of the 1326 hands, combos sum to 1326;
   * batch 2 nodes: weighted by the hero's own reach, `reachFreq`).
   */
  summary: PreflopActionSummary[];
  /** Classes (reached: own reach ≥ PREFLOP_REACH_EPS) with no action ≥ PF_PURE. */
  mixed: number;
  /** Facing nodes: all-in equity of each class vs the villain's range at the node (card removal); NaN when none. */
  equityVsOpener: number[] | null;
  /** The hero's own reach per class (heroReach; null = a first decision). Classes below PREFLOP_REACH_EPS never get here. */
  reach: number[] | null;
  /** Share of hands (0..1) the hero brings to the node (1 for a first decision). */
  reachFreq: number;
  /** Facing nodes: the villain's range at the node is below RARE_NODE of hands, or the hero (almost) never gets here. */
  rare: boolean;
  /**
   * Not rare and the villain's range is narrow (EVs unstable, P-5): below PF_NARROW_RANGE of hands on vsRaise / vsJam,
   * below PF_NARROW_LATER on the nodes after a raise (QA B-44a R-3).
   */
  narrow: boolean;
  /** Share of hands (0..1) of the villain's range at the node (facing nodes; RFI: the hero's raise + all-in). */
  openerFreq: number;
  /** The size the hero faces (bb to): the open, the 3-bet, the 4-bet, or the villain's all-in; NaN on RFI. */
  facingSize: number;
  /** The opener's raise size (bb; NaN without a raise branch) and all-in (his live stack). */
  openSize: number;
  openerAllIn: number;
  exploitability: number;
  iterations: number;
  converged: boolean;
  target: number;
}

/** Rounds a strategy row (per action) to 3 decimals keeping the sum at 1: the largest entry absorbs the rounding. */
function roundRow(vals: number[]): number[] {
  const r = vals.map((v) => Math.round(v * 1000) / 1000);
  const top = r.indexOf(Math.max(...r));
  r[top] = Math.round((r[top] + 1 - r.reduce((a, b) => a + b, 0)) * 1000) / 1000;
  return r;
}

/**
 * The opener's range reaching each responder seat j at a facing node kind (index = seat; null for j ≤ the opener): his
 * raise / jam frequency × P(the responders between him and j all fold | he holds h), from their strategies at that node
 * kind (card removal opener ↔ each responder, as the solver). The fold-through product is built seat by seat.
 */
export function openerRanges(m: TieEquityMatrix, res: PreflopOpenerResult, kind: 'vsRaise' | 'vsJam'): (number[] | null)[] {
  const a = res.open.actions.indexOf(kind === 'vsJam' ? 'allin' : 'raise');
  const f = a >= 0 ? res.open.freq[a] : new Float64Array(N);
  const through = new Float64Array(N).fill(1);
  return Array.from({ length: res.n }, (_, j) => {
    if (j <= res.k) return null;
    const range = Array.from(f, (x, h) => x * through[h]);
    const s = res[kind][j];
    if (s && j < res.n - 1) for (let h = 0; h < N; h++) through[h] *= callProb(m, h, s.freq[0]);
    return range;
  });
}

/** Equity of every class vs `range`; an empty range gives NaN everywhere without the 169² pass (QA B-44a F-3, same output). */
const equityVs = (m: TieEquityMatrix, range: ArrayLike<number>): number[] => {
  let any = false;
  for (let x = 0; x < N && !any; x++) any = range[x] > 0;
  return any ? Array.from({ length: N }, (_, h) => vsRange(m, h, range)[1]) : new Array<number>(N).fill(NaN);
};

/**
 * The villain's range the hero faces at a facing node kind, per responder seat j (null where the node does not exist):
 * vs an open, the opener's range reaching j (openerRanges); vs the responder's 3-bet / jam / 5-bet jam, j's 3-bet /
 * jam / 3-bet × 5-bet jam frequency; vs the opener's 4-bet / 4-bet jam, his range reaching j × that action.
 */
export function villainRanges(
  m: TieEquityMatrix, res: PreflopOpenerResult, kind: PreflopSeatKind, reachRaise?: (number[] | null)[],
): (number[] | null)[] {
  if (kind === 'vsLimp') return res.vsLimp.map((s) => (s ? Array.from(actionFreq(res.open, 'call')!) : null)); // nobody between the SB and the BB
  if (kind === 'vsRaise' || kind === 'vsJam') return openerRanges(m, res, kind).map((r, j) => (r && res[kind][j] ? r : null));
  const reach = kind === 'vs4bet' || kind === 'vs4betJam' ? (reachRaise ?? openerRanges(m, res, 'vsRaise')) : null;
  return Array.from({ length: res.n }, (_, j) => (j > res.k && res[PF_KIND_NODE[kind]][j] ? laterRange(res, kind, j, reach?.[j] ?? null) : null));
}

/**
 * The villain's range at a node after a raise, for responder j: j's 3-bet / jam / 3-bet × 5-bet jam frequency, or the
 * opener's range `reach` (his raise reaching j; default: his raise frequency alone) × his 4-bet / 4-bet jam.
 */
function laterRange(res: PreflopOpenerResult, kind: Exclude<PreflopSeatKind, 'vsRaise' | 'vsJam' | 'vsLimp'>, j: number, reach: ArrayLike<number> | null): number[] {
  const vr = res.vsRaise[j] ?? null, none = new Float64Array(N);
  switch (kind) {
    case 'vs3bet': return Array.from(actionFreq(vr, 'raise') ?? none);
    case 'vs3betJam': return Array.from(actionFreq(vr, 'allin') ?? none);
    case 'vs5bet': return times(actionFreq(vr, 'raise') ?? none, actionFreq(res.vs4betRaise[j] ?? null, 'allin'));
    case 'vsIso': case 'vsLimpJam': return Array.from(actionFreq(res.vsLimp[j] ?? null, kind === 'vsIso' ? 'raise' : 'allin') ?? none);
    case 'vsLimpRaise': return times(actionFreq(res.open, 'call') ?? none, actionFreq(res.vsIso[j] ?? null, 'allin'));
    default: // vs4bet / vs4betJam
      return times(reach ?? actionFreq(res.open, 'raise') ?? none, actionFreq(res.vs3bet[j] ?? null, kind === 'vs4bet' ? 'raise' : 'allin'));
  }
}

/**
 * The villain's range after a cold call by c, for the seat i behind him: facing the open and the call, the opener's raise that
 * got through to there (`reach`: reaching c); over a squeeze, the all-in or raise of the one who made it.
 */
function callRange(res: PreflopOpenerResult, kind: PreflopColdNode, c: number, i: number, reach: ArrayLike<number> | null): number[] {
  const none = new Float64Array(N), open = reach ?? actionFreq(res.open, 'raise') ?? none, behind = res.calls.vsCall[c][i];
  switch (kind) {
    case 'cold3bet': return Array.from(actionFreq(res.vsRaise[c], 'raise') ?? none);
    case 'coldJam': return Array.from(actionFreq(res.vsRaise[c], 'allin') ?? none);
    case 'vsCall': return Array.from(open);
    case 'vsSqueeze': case 'callVsSqueeze': return Array.from(actionFreq(behind, 'raise') ?? none);
    case 'vsSqueezeJam': case 'callVsSqueezeJam': return Array.from(actionFreq(behind, 'allin') ?? none);
    case 'squeezeVsJam': return times(open, actionFreq(res.calls.vsSqueeze[c][i], 'allin'));
    case 'squeezeVsCallJam': return times(actionFreq(res.vsRaise[c], 'call') ?? none, actionFreq(res.calls.callVsSqueeze[c][i], 'allin'));
  }
}
/** Share of hands (0..1) seat c cold-calls the open with. */
export const coldCallFreq = (res: PreflopOpenerResult, c: number): number => rangeWeight(actionFreq(res.vsRaise[c], 'call') ?? new Float64Array(N));

/** Equity of the hero's classes vs the villain's range, per facing node kind (index = responder seat; after a cold call [caller][seat]). */
export type PreflopEquities = Record<PreflopSeatKind, (number[] | null)[]> & { calls: PreflopCallNodes<number[]> };

/**
 * The facing nodes' equities of a solved sub-game: computed once in the worker (which holds the matrix) and sent with
 * the result, so the page does not load the equity matrix.
 */
export function preflopEquities(m: TieEquityMatrix, res: PreflopOpenerResult): PreflopEquities {
  const reachRaise = openerRanges(m, res, 'vsRaise');
  const of = (kind: PreflopSeatKind) => villainRanges(m, res, kind, reachRaise).map((range) => (range ? equityVs(m, range) : null));
  // Facing the open and a call, every seat behind the caller meets the same opener's range: one pass per caller.
  const opens = reachRaise.map((reach, c) => {
    const call = actionFreq(res.vsRaise[c], 'call');
    return reach && call && equityVs(m, reach.map((x, h) => x * callProb(m, h, call)));
  });
  const calls = mapCallNodes(res.n, (key, c, i) => {
    const kind = PF_COLD_KINDS.find((x) => x === key);
    return !kind || !res.calls[kind][c][i] ? null : kind === 'vsCall' ? opens[c] ?? null : equityVs(m, callRange(res, kind, c, i, reachRaise[c]));
  });
  return { ...Object.fromEntries(PF_SEAT_KINDS.map((kind) => [kind, of(kind)])), calls } as PreflopEquities;
}

/** The chips at stake between the hero and the villain of a node, bb (PreflopReport.stackBb). */
export function nodeDepth(g: { stackBb: number; stacks?: readonly number[] }, node: PreflopNode): number {
  if (!g.stacks) return g.stackBb;
  return Math.min(g.stacks[node.hero], node.kind === 'rfi' ? Math.max(...g.stacks.slice(node.hero + 1)) : g.stacks[villainOf(node)]);
}

/** The node report of a solved sub-game; equities vs the opener's range from `eqs` (preflopEquities, sent by the worker). */
export function preflopReport(res: PreflopOpenerResult, node: PreflopNode, eqs?: PreflopEquities): PreflopReport {
  const sol = nodeSolution(res, node);
  if (!sol) throw new Error('Tình huống không có trong lời giải');
  const nA = sol.actions.length, stackBb = nodeDepth(res, node);
  const freq: number[][] = Array.from({ length: nA }, () => new Array<number>(N));
  for (let h = 0; h < N; h++) {
    const row = roundRow(sol.freq.map((f) => f[h]));
    for (let a = 0; a < nA; a++) freq[a][h] = row[a];
  }
  const fold = sol.actions.indexOf('fold');
  // A blind already all-in has one "action".
  const zero = sol.ev[fold >= 0 ? fold : Math.max(0, sol.actions.indexOf('call'))];
  const evVsFold = sol.ev.map((e) => Array.from(e, (v, h) => v - zero[h]));
  // Among options within a tie of the top EV, the one the solver plays most (realism review 2, D-5: QQ "best: all-in 39bb"
  // while it 3-bets small 92% of the time at the same EV).
  const bestDeep: boolean[] = new Array(N).fill(false);
  const mustPlay = (h: number) => stackBb <= VERY_DEEP_JAM_BB && (SHOVED[h] || (node.kind !== 'rfi' && stackBb < VERY_DEEP_JAM_BB));
  const best = Array.from({ length: N }, (_, h) => {
    let top = 0;
    for (let a = 1; a < nA; a++) if (sol.ev[a][h] > sol.ev[top][h] + 1e-12) top = a;
    let b = top;
    for (let a = 0; a < nA; a++) if (sol.ev[top][h] - sol.ev[a][h] < BEST_TIE_BB && freq[a][h] > freq[b][h]) b = a;
    if (sol.actions[b] !== 'allin' || stackBb < DEEP_JAM_BB) return b;
    // Deep, as good as equal, and one of them risks the whole stack: the lesson is the smaller play, not the jam.
    let small = -1;
    for (let a = 0; a < nA; a++) {
      if (sol.actions[a] !== 'allin' && sol.actions[a] !== 'fold' && evVsFold[a][h] > 0 && sol.ev[top][h] - sol.ev[a][h] < smallPlayBb(stackBb) && (!mustPlay(h) || freq[a][h] >= SMALL_PLAYED) && (small < 0 || freq[a][h] > freq[small][h])) small = a;
    }
    // Nobody shoves 40bb over an open and a call with aces: the squeeze is the play, whatever a model that never squeezes there says.
    const raise = sol.actions.indexOf('raise');
    if (small < 0 && node.kind === 'vsCall' && stackBb >= 40 && raise >= 0 && evVsFold[raise][h] > 0) small = raise;
    if (small < 0) return b;
    bestDeep[h] = true;
    return small;
  });
  const reach = heroReach(res, node);
  const reachFreq = reach ? rangeWeight(reach) : 1;
  const rw = (h: number) => (reach ? reach[h] : 1);
  const summary = sol.actions.map((action, a) => {
    let combos = 0;
    for (let h = 0; h < N; h++) combos += COMBOS[h] * rw(h) * freq[a][h];
    return { action, size: sol.sizes[a], pct: reachFreq > 0 ? (combos / (1326 * reachFreq)) * 100 : 0, combos };
  });
  let mixed = 0;
  for (let h = 0; h < N; h++) if (!(rw(h) < PREFLOP_REACH_EPS) && freq.every((f) => f[h] < PF_PURE)) mixed++;
  let equityVsOpener: number[] | null = null;
  let openerFreq: number;
  let facingSize = NaN;
  const j = responderOf(node);
  if (node.kind === 'rfi') {
    openerFreq = 1 - rangeWeight(res.open.freq[res.open.actions.indexOf('fold')]);
  } else if (node.kind === 'vsRaise' || node.kind === 'vsJam' || node.kind === 'vsLimp') {
    const a = res.open.actions.indexOf(node.kind === 'vsJam' ? 'allin' : node.kind === 'vsLimp' ? 'call' : 'raise');
    openerFreq = a >= 0 ? rangeWeight(res.open.freq[a]) : 0;
    facingSize = res.open.sizes[a] ?? NaN;
    equityVsOpener = eqs?.[node.kind][node.hero] ?? null;
  } else if (isCallKind(node.kind)) {
    const { kind } = node, c = node.caller!, over = res.calls.vsCall[c][j];
    // How often the node comes up is the rarer of the two: the caller's range or the villain's.
    const cold = kind === 'cold3bet' || kind === 'coldJam';
    openerFreq = Math.min(cold ? 1 : coldCallFreq(res, c), rangeWeight(callRange(res, kind, c, j, null)));
    facingSize = kind === 'vsCall' ? actionSize(res.open, 'raise') : kind === 'squeezeVsJam' ? actionSize(res.open, 'allin')
      : cold || kind === 'squeezeVsCallJam' ? actionSize(res.vsRaise[c], kind === 'cold3bet' ? 'raise' : 'allin')
        : actionSize(over, kind === 'vsSqueeze' || kind === 'callVsSqueeze' ? 'raise' : 'allin');
    equityVsOpener = eqs?.calls[kind][c][j] ?? null;
  } else {
    // The villain's range at the node (rangeWeight of villainRanges, without the matrix: the reach of the seats between
    // the opener and j is left out of the share — it only scales the opener's 4-bet ranges, never makes them appear).
    const vr = res.vsRaise[j] ?? null, v3 = res.vs3bet[j] ?? null;
    openerFreq = rangeWeight(laterRange(res, node.kind, j, null));
    // The raise the hero faces: j's 3-bet or raise over the limp, the opener's 4-bet, else the villain's all-in (his live stack).
    const by = node.kind === 'vsIso' || node.kind === 'vsLimpJam' ? res.vsLimp[j] ?? null : isOpenerHero(node.kind) ? vr : v3;
    facingSize = node.kind === 'vs4betJam' || node.kind === 'vsLimpRaise' ? actionSize(res.open, 'allin')
      : actionSize(by, node.kind === 'vs3bet' || node.kind === 'vs4bet' || node.kind === 'vsIso' ? 'raise' : 'allin');
    equityVsOpener = eqs?.[node.kind][j] ?? null;
  }
  const beside = besideSeat(res, node);
  const rare = node.kind !== 'rfi' && (openerFreq < RARE_NODE || reachFreq < RARE_NODE);
  return {
    node, labels: res.labels, stackBb, ...(res.stacks ? { stacks: res.stacks } : {}), ...(beside === null ? {} : { beside }), actions: sol.actions, sizes: sol.sizes, freq, evVsFold, base: fold >= 0 ? 'fold' : 'check', best, bestDeep, summary, mixed,
    equityVsOpener, reach, reachFreq, rare, facingSize,
    narrow: node.kind !== 'rfi' && !rare && openerFreq < (isAfterRaise(node.kind) ? PF_NARROW_LATER : PF_NARROW_RANGE), openerFreq,
    openSize: actionSize(res.open, 'raise'), openerAllIn: actionSize(res.open, 'allin'),
    exploitability: res.exploitability, iterations: res.iterations, converged: res.converged, target: res.target,
  };
}

// ---------------------------------------------------------------------------------------------
// Texts (Vietnamese UI, English poker terms)
// ---------------------------------------------------------------------------------------------

/**
 * Action name at a node: the hero's raise is "Raise" first in or over a limp, "3-bet" facing an open, "4-bet" facing a
 * 3-bet, with its size when given; 'call' is "Limp" first in and "Check" behind a limp.
 */
export function actionLabel(kind: PreflopNodeKind, a: PfAction, size?: number): string {
  const name = a === 'fold' ? 'Fold' : a === 'call' ? (kind === 'rfi' ? 'Limp' : kind === 'vsLimp' ? 'Check' : 'Call') : a === 'allin' ? 'All-in'
    : kind === 'rfi' || kind === 'vsLimp' ? 'Raise' : kind === 'vs3bet' ? '4-bet' : kind === 'vsCall' ? 'Squeeze' : '3-bet';
  return size !== undefined && size > 0 && (a === 'raise' || a === 'allin') ? `${name} ${fmtBb(size)}bb` : name;
}

/** What the hero faces, as in titles and the equity line: "open", "3-bet shove", "4-bet" … (FACING_WHAT[kind]). */
export const FACING_WHAT: Record<PreflopFacingKind, string> = {
  vsRaise: 'open', vsJam: 'shove', vs3bet: '3-bet', vs3betJam: '3-bet shove', vs4bet: '4-bet', vs4betJam: '4-bet shove', vs5bet: '5-bet shove',
  vsLimp: 'limp', vsIso: 'raise', vsLimpJam: 'shove', vsLimpRaise: 'limp-shove',
  vsCall: 'open', vsSqueeze: 'squeeze', callVsSqueeze: 'squeeze', vsSqueezeJam: 'squeeze shove', callVsSqueezeJam: 'squeeze shove', squeezeVsJam: 'shove', squeezeVsCallJam: 'shove', cold3bet: '3-bet', coldJam: '3-bet shove',
};

/**
 * "BTN open (RFI) — 25bb — chipEV" / "BB vs BTN open 2bb — 25bb — chipEV" / "BB vs BTN shove — 25bb — chipEV";
 * "BB vs SB limp — …", "SB limp, gặp BB raise 3bb — …"; batch 2: "UTG vs BTN 3-bet 6bb — 60bb — chipEV", "BTN vs UTG 4-bet 15bb — …", "UTG vs BTN 5-bet shove — …".
 */
export function nodeTitle(r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'openSize'> & Partial<Pick<PreflopReport, 'facingSize' | 'stacks'>>, model = 'chipEV'): string {
  const { node, labels } = r;
  const own = r.stacks && ((p: number) => `${labels[p]} ${fmtBb(r.stacks![p])}bb`);
  const tail = `— ${own ? (node.kind === 'rfi' ? own(node.hero) : `${own(node.hero)}, ${own(villainOf(node))}`) : `${fmtBb(r.stackBb)}bb`} — ${model}`;
  if (node.kind === 'rfi') return `${labels[node.hero]} open (RFI) ${tail}`;
  const size = node.kind === 'vsRaise' || node.kind === 'vsCall' ? r.openSize : ['vs3bet', 'vs4bet', 'vsIso', 'vsSqueeze', 'callVsSqueeze', 'cold3bet'].includes(node.kind) ? (r.facingSize ?? NaN) : NaN;
  const what = Number.isFinite(size) ? `${FACING_WHAT[node.kind]} ${fmtBb(size)}bb` : FACING_WHAT[node.kind];
  if (isCallKind(node.kind)) {
    const [k, c, i] = [node.opener, node.caller!, responderOf(node)].map((p) => labels[p]);
    const line = node.kind === 'cold3bet' || node.kind === 'coldJam' ? `${i} vs ${k} open, ${c} ${what}` : node.kind === 'vsCall' ? `${i} vs ${k} ${what}, ${c} call`
      : node.hero === node.opener ? `${k} open, ${c} call, gặp ${i} ${what}` : node.hero === node.caller ? `${c} call open của ${k}, gặp ${i} ${what}`
        : `${i} squeeze (${k} open, ${c} call), gặp ${labels[villainOf(node)]} ${what}`;
    return `${line} ${tail}`;
  }
  if (node.kind === 'vsIso' || node.kind === 'vsLimpJam') return `${labels[node.hero]} limp, gặp ${labels[villainOf(node)]} ${what} ${tail}`;
  return `${labels[node.hero]} vs ${labels[villainOf(node)]} ${what} ${tail}`;
}

const pct1 = (x: number) => `${x.toFixed(1)}%`;

/** What the hero did to reach a node after a raise (summaryText base, rareText). */
const REACH_WHAT: Partial<Record<PreflopNodeKind, string>> = {
  vs3bet: 'open raise', vs3betJam: 'open raise', vs5bet: 'open raise rồi 4-bet nhỏ', vs4bet: '3-bet nhỏ', vs4betJam: '3-bet nhỏ',
  vsIso: 'limp', vsLimpJam: 'limp', vsLimpRaise: 'raise sau khi SB limp',
  vsSqueeze: 'open raise', vsSqueezeJam: 'open raise', callVsSqueeze: 'call open', callVsSqueezeJam: 'call open', squeezeVsJam: 'squeeze', squeezeVsCallJam: 'squeeze',
};

/**
 * Range summary: RFI "Raise 18.6% (247/1326 combo) · All-in 0.8% · Fold 80.6%"; facing "Defend 42.1% = Call 30.2% ·
 * 3-bet 8.1% · All-in 3.8% · Fold 57.9%"; then "hỗn hợp: N loại tay" (hand classes of 169) or "không có tay hỗn hợp".
 * Parts that round to 0.0% are left out, and "Defend X =" only heads two or more non-fold parts (QA B-44a U-6). After a
 * raise the shares are of the hands the hero brings to the node, and the text says so: "UTG đến đây với 19.1% số tay
 * (open raise). Trong các tay đó: …".
 */
export function summaryText(r: Pick<PreflopReport, 'node' | 'summary' | 'mixed'> & Partial<Pick<PreflopReport, 'reach' | 'reachFreq' | 'labels'>>): string {
  const kind = r.node.kind;
  const shown = (x: number) => x >= 0.05;
  const foldPct = r.summary.find((s) => s.action === 'fold')?.pct ?? 0; // no fold behind a limp
  const plays = r.summary.filter((s) => s.action !== 'fold' && shown(s.pct));
  const parts = plays.map((s) => `${actionLabel(kind, s.action)} ${pct1(s.pct)}${kind === 'rfi' && s.action === 'raise' ? ` (${s.combos.toFixed(0)}/1326 combo)` : ''}`);
  const head = kind !== 'rfi' && kind !== 'vsLimp' && plays.length > 1 ? [`Defend ${pct1(100 - foldPct)} = ${parts.join(' · ')}`] : parts;
  const all = [...head, ...(shown(foldPct) || !plays.length ? [`Fold ${pct1(foldPct)}`] : []), r.mixed > 0 ? `hỗn hợp: ${r.mixed} loại tay` : 'không có tay hỗn hợp'];
  const who = r.labels?.[r.node.hero] ?? 'Hero';
  const of = r.reach ? `${who} đến đây với ${pct1((r.reachFreq ?? 0) * 100)} số tay (${REACH_WHAT[kind] ?? 'hành động trước'}). Trong các tay đó: ` : '';
  return `${of}${all.join(' · ')}`;
}

/** A node the sub-game lacks at this stack (missingNodeText): why, and the node to look at instead (a button in the view). */
export interface MissingNode { text: string; target: PreflopNodeKind; targetLabel: string }

const kindLabel = (k: PreflopNodeKind) => PF_NODE_GROUPS.flatMap(([, list]) => list).find(([x]) => x === k)![1];

/** With a stack per seat: the opener who has no small raise, the caller who cannot call the open (their labels), a seat whose all-in is no bigger than the open, a BB all-in from posting, and whether the SB may limp. */
export interface ShortSeats { limps: boolean; opener?: string; caller?: string; covered?: boolean; posted?: boolean }
export function shortSeats(res: PreflopOpenerResult, node: PreflopNode): ShortSeats {
  const has = (s: PreflopNodeSolution | null | undefined, a: PfAction) => !!s?.actions.includes(a), c = node.caller, bb = res.vsLimp[res.n - 1];
  return {
    limps: has(res.open, 'call'),
    ...(has(res.open, 'raise') ? {} : { opener: res.labels[node.opener] }),
    ...(c === undefined || has(res.vsRaise[c], 'call') ? {} : { caller: res.labels[c] }),
    // His all-in, not his stack: the ante is gone already.
    ...(res.stacks && actionSize(res.vsRaise[responderOf(node)], 'allin') <= actionSize(res.open, 'raise') ? { covered: true } : {}),
    ...(bb && !has(bb, 'allin') ? { posted: true } : {}),
  };
}

/**
 * The message of a facing node the sub-game does not have at this stack (nodeSolution null): no small 3-bet (above a
 * third of the stack: jam only) or no 4-bet to size (above half of the stack: the 4-bet is the jam). `threeBet`: the
 * node's responder (the 3-bettor) has a small 3-bet in the sub-game. The target is a node that exists with the same hero
 * and villain (QA B-44a T-1 / T-2 / R-4 / P-5): the villain's shove node, or the hero's own all-in column. `line`: what
 * short seats cannot do in a sub-game with own stacks (shortSeats).
 */
export function missingNodeText(r: { kind: PreflopNodeKind; stackBb: number; hero: string; villain: string; threeBet: boolean; players?: number; line?: ShortSeats }): MissingNode {
  const S = `${fmtBb(r.stackBb)}bb`;
  const to = (text: string, target: PreflopNodeKind): MissingNode => ({ text, target, targetLabel: kindLabel(target) });
  const { limps, opener, caller, covered, posted } = r.line ?? {};
  if (isLimpKind(r.kind) && posted) return to('Blind và ante đã lấy hết chip của BB: sau limp không còn gì để quyết định.', isOpenerHero(r.kind) ? 'rfi' : 'vsLimp');
  if (isLimpKind(r.kind) && limps) return to('BB còn quá ít chip để raise nhỏ sau limp: chỉ check hoặc all-in.', isOpenerHero(r.kind) ? 'vsLimpJam' : 'vsLimp');
  if (isLimpKind(r.kind)) return to('Thiết lập giải đang để SB chỉ raise nên không có tình huống limp — đổi SB thành "Limp hoặc raise" trong Thiết lập giải.', 'rfi');
  if (r.kind === 'vsRaise' || opener) return to(`${opener ?? r.villain} còn quá ít chip để raise nhỏ: chỉ all-in hoặc fold.`, isOpenerHero(r.kind) ? 'rfi' : 'vsJam');
  if (isCallKind(r.kind)) {
    if (r.players === 2) return to('Tay đôi chỉ có hai người nên không có ai call trước bạn.', 'vsRaise');
    if (caller && r.kind !== 'cold3bet' && r.kind !== 'coldJam') {
      return to(`${caller} không call open được vì ${caller} hoặc người open còn quá ít chip: chỉ all-in hoặc fold.`, isOpenerHero(r.kind) ? 'rfi' : r.kind.startsWith('callVs') ? 'vsRaise' : 'coldJam');
    }
    if (r.kind === 'vsSqueezeJam' || r.kind === 'callVsSqueezeJam' || (covered && (r.kind === 'vsSqueeze' || r.kind === 'callVsSqueeze'))) {
      return to(`All-in của ${r.villain} không lớn hơn cỡ open: bạn đã theo đủ, không còn gì để quyết định.`, isOpenerHero(r.kind) ? 'rfi' : 'vsRaise');
    }
    if (r.kind === 'cold3bet') return to(`Ở ${S} ${r.villain} không có 3-bet nhỏ (3-bet > 1/3 stack): chỉ all-in.`, 'coldJam');
    if (r.kind === 'vsSqueeze') return to(`Ở ${S} ${r.villain} không có squeeze nhỏ (squeeze > 1/3 stack): chỉ all-in.`, 'vsSqueezeJam');
    if (r.kind === 'callVsSqueeze') return to(`Ở ${S} ${r.villain} không có squeeze nhỏ (squeeze > 1/3 stack): chỉ all-in.`, 'callVsSqueezeJam');
    return to(`Ở ${S} bạn (${r.hero}) không có squeeze nhỏ (squeeze > 1/3 stack): squeeze là all-in, xem cột All-in khi gặp open và call.`, 'vsCall');
  }
  if (r.kind === 'vs4bet' || r.kind === 'vs4betJam') {
    // The hero is the 3-bettor.
    return r.threeBet
      ? to(`Ở ${S} ${r.villain} không có 4-bet nhỏ (4-bet > 1/2 stack): 4-bet là all-in.`, 'vs4betJam')
      : to(`Ở ${S} bạn (${r.hero}) không có 3-bet nhỏ (3-bet > 1/3 stack): 3-bet là all-in — xem cột All-in khi gặp open raise.`, 'vsRaise');
  }
  // The hero is the opener (vs3bet / vs3betJam / vs5bet).
  if (r.kind === 'vs3betJam' || covered) return to(`All-in của ${r.villain} không lớn hơn cỡ open của bạn: bạn đã theo đủ, không còn gì để quyết định.${covered && r.hero !== 'SB' ? ' Chọn người 3-bet khác để xem tiếp.' : ''}`, 'rfi');
  if (!r.threeBet) return to(`${r.villain} không có 3-bet nhỏ ở ${S} (3-bet > 1/3 stack): chỉ all-in.`, 'vs3betJam');
  return to(`Ở ${S} bạn (${r.hero}) không có 4-bet nhỏ vs ${r.villain} (4-bet > 1/2 stack): 4-bet của bạn là all-in — xem cột All-in khi gặp 3-bet.`, 'vs3bet');
}

/** What the hero can do over a 3-bet to size at a real table and not in the model. */
export const COLD_3BET_NOTE = 'Bàn thật bạn còn call hoặc 4-bet nhỏ được. Mô hình chỉ có fold và all-in, nên các tay hay call (JJ–TT, AQs khi có vị trí) nằm trong fold hoặc all-in ở đây.';
/** What a seat other than the BB cannot do behind a caller in the model (PREFLOP.md §1). */
export const noOvercallText = (hero: string): string =>
  `Bàn thật ${hero} còn call thêm được (pot 3 người). Mô hình chỉ cho BB call sau người đã call, nên tay lẽ ra call nằm trong fold hoặc squeeze.`;

/**
 * A rare node: the villain (almost) never takes the action — vs an open, with a hint to the other open node — or, after
 * a raise, the hero (almost) never gets here.
 */
export function rareText(r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'stacks' | 'openerFreq' | 'reachFreq'>): string {
  const { node, labels } = r;
  const heroSide = r.reachFreq < RARE_NODE;
  if (isCallKind(node.kind) && !heroSide) return `${labels[node.caller!]} gần như không ${node.kind === 'cold3bet' ? '3-bet' : node.kind === 'coldJam' ? '3-bet shove' : 'call'} open của ${labels[node.opener]} rồi gặp tình huống này ở ${fmtBb(r.stackBb)}bb (${pct(r.openerFreq)} tay). Thử một stack khác hoặc vị trí khác.`;
  const who = labels[heroSide ? node.hero : villainOf(node)];
  const what = node.kind === 'vsRaise' ? 'open raise' : node.kind === 'vsJam' ? 'open shove' : node.kind === 'vsLimp' ? 'limp' : heroSide
    ? REACH_WHAT[node.kind]!
    : FACING_WHAT[node.kind as PreflopFacingKind];
  const hint = node.kind === 'vsRaise' ? ' Thử "Gặp open shove" hoặc stack sâu hơn.' : node.kind === 'vsJam' ? ' Thử "Gặp open raise" hoặc stack nông hơn.' : '';
  const depth = r.stacks ? `với stack ${fmtBb(r.stacks[heroSide ? node.hero : villainOf(node)])}bb` : `ở ${fmtBb(r.stackBb)}bb`;
  return `${who} gần như không ${what} ${depth} (${pct(heroSide ? r.reachFreq : r.openerFreq)} tay) — tình huống hiếm.${hint}`;
}

/**
 * Whole percentages of a strategy row (frequencies summing to 1) that sum to exactly 100 (QA P3-1b P-7: the grid's
 * 0.5% steps rounded one by one gave "Fold 100%, Raise 1%"): largest remainder, ties to the smaller frequency, so a
 * 99.5 / 0.5 row reads 99 / 1.
 */
export function pctRow(f: readonly number[]): number[] {
  const tot = f.reduce((a, b) => a + b, 0);
  const raw = f.map((x) => (tot > 0 ? (x / tot) * 100 : 0));
  // Remainders compared at 1e-6: float noise (0.145 × 100 = 14.4999…) must not break a .5 / .5 tie.
  return largestRemainder(raw, tot > 0 ? 100 : 0, (a, b) => raw[a] - raw[b] || a - b, { eps: 1e-9, remScale: 1e6 });
}

/** Own stacks: a short seat is all-in beside the two players of the table on screen. */
export const besideText = (r: Pick<PreflopReport, 'labels' | 'stacks'>, seat: number): string =>
  `${r.labels[seat]} chỉ có ${fmtBb(r.stacks![seat])}bb và hầu như luôn all-in ở đây, nên bảng này tính ${r.labels[seat]} đã nằm trong pot. Bạn và người kia vẫn đánh tiếp phần chip còn lại.`;

/** Beside a squeeze from 50bb: the raise the solution lacks (drill and Study). */
export const SMALL_4BET_NOTE = 'Bàn thật ở đây bạn còn 4-bet nhỏ được; lời giải chỉ có call, all-in hoặc fold.';

/** The SB limped and was raised: the raise the solution lacks (drill and Study). */
export const LIMP_RAISE_NOTE = 'Bàn thật ở đây bạn còn limp rồi raise lại cỡ nhỏ được; lời giải chỉ có call, all-in hoặc fold.';

/** Own stacks: a seat with no more than this behind the hero pulls the model towards all-ins that nobody makes from DEEP_SHOVE_BB on. */
const SHORT_SEAT_BB = 10;
export const DEEP_SHOVE_BB = 25;
/** The hero could shove 25bb or more over (or into) somebody while a short stack is still to act. */
export const shortBehind = (stacks: readonly number[] | undefined, node: PreflopNode, stackBb: number): boolean =>
  !!stacks && (node.kind === 'rfi' || node.kind === 'vsRaise') && stackBb >= DEEP_SHOVE_BB && stacks.some((x, p) => p > node.hero && x <= SHORT_SEAT_BB);
/** First in, deep, and the solution shoves some hands because of a short stack behind: as good as a raise there, not what people do. */
export const shovesForShort = (r: Pick<PreflopReport, 'node' | 'stacks' | 'stackBb' | 'summary'>): boolean =>
  r.node.kind === 'rfi' && shortBehind(r.stacks, r.node, r.stackBb) && (r.summary.find((x) => x.action === 'allin')?.pct ?? 0) >= 1;
export const SHOVES_FOR_SHORT_TEXT = 'Phía sau có người còn ít chip nên trong mô hình all-in và raise nhỏ gần ngang nhau. Ngoài đời hãy raise nhỏ: all-in cả stack sâu chỉ để đánh với một stack ngắn là mạo hiểm thừa, vì người stack sâu phía sau vẫn có thể có bài mạnh.';
/** The hero's last chips went in with his blind and ante. */
export const NO_DECISION_TEXT = 'Blind và ante đã lấy hết chip của bạn: bạn all-in sẵn, không có gì để quyết định.';

/** Facing an open: the solution (almost) never 3-bets small here, which real tables do with their best hands. */
export const raisesLittle = (r: Partial<Pick<PreflopReport, 'node' | 'summary' | 'stacks'>>): boolean => {
  const up = r.summary?.find((x) => x.action === 'raise');
  return (r.node?.kind === 'vsRaise' || r.node?.kind === 'vsCall') && !!up && up.pct < (r.stacks ? 4 : 1);
};
export const RAISES_LITTLE_TEXT = 'Lời giải ở đây gần như không 3-bet nhỏ: nó thích call hoặc all-in với các tay rất mạnh, một phần vì đối thủ trong mô hình chưa quen gặp 3-bet ở đây. Ngoài đời 3-bet hoặc squeeze nhỏ với AA, KK, QQ, AK là cách chơi chuẩn, và màn luyện luôn chấm là ổn.';

/** Facing an open at 20–30bb: the solution shoves more hands than published ones, by small margins (docs/PREFLOP.md §2.1, Limits). */
export const jamsALot = (r: Partial<Pick<PreflopReport, 'node' | 'summary' | 'stackBb'>>): boolean =>
  r.node?.kind === 'vsRaise' && (r.stackBb ?? 0) >= 20 && (r.summary?.find((x) => x.action === 'allin')?.pct ?? 0) > 15;
export const jamsALotText = (r: Pick<PreflopReport, 'node' | 'labels'>): string => 'Lời giải ở đây all-in rộng hơn các lời giải lớn đã công bố: nó tính giá trị của call hơi thấp với tay mạnh.'
  + (r.node.opener === r.labels.length - 2 ? '' : ' Nhiều tay all-in ở đây chỉ hơn call một chút, nên call với A9s, A8o vẫn là cách chơi bình thường.');

/** The BB facing an open from 40bb: the solution folds fewer hands than any published one (docs/PREFLOP.md §2.1, Limits). */
export const foldsLittle = (r: Partial<Pick<PreflopReport, 'node' | 'summary' | 'stackBb' | 'stacks' | 'labels'>>): boolean =>
  r.node?.kind === 'vsRaise' && r.node.hero === (r.labels?.length ?? 0) - 1 && ((r.stackBb ?? 0) >= 40 || (!!r.stacks && (r.stackBb ?? 0) >= 5)) && (r.summary?.find((x) => x.action === 'fold')?.pct ?? 100) < 10;
export const FOLDS_LITTLE_TEXT = 'Lời giải ở đây fold quá ít: nó tính giá trị của bài rác hơi cao. Bàn thật fold những tay yếu nhất như 72o, 43o là bình thường, và 3-bet với chúng không phải bài học của bảng này.';

/** The SB facing an early open on a short stack: too loose (docs/PREFLOP.md §2.1, Limits). */
export const sbLoose = (r: Partial<Pick<PreflopReport, 'node' | 'stackBb' | 'labels'>>): boolean =>
  r.node?.kind === 'vsRaise' && r.node.hero === (r.labels?.length ?? 0) - 2 && r.node.opener <= 1 && (r.labels?.length ?? 0) >= 6 && (r.stackBb ?? 0) <= 25 && (r.stackBb ?? 0) >= 10;
export const SB_LOOSE_TEXT = 'SB chơi trước open của vị trí sớm ở đây hơi rộng so với thực tế: các tay biên như A2o, A9o fold cũng được.';

/** The note of a narrow facing node (PF_NARROW_RANGE): "Range của BTN rất hẹp (1.2% tay) — …". */
export const narrowRangeText = (opener: string, openerFreq: number): string =>
  `Range của ${opener} rất hẹp (${(openerFreq * 100).toFixed(1)}% tay) — EV ở đây nhạy với làm tròn / hội tụ (±0.4bb); xem tần suất hơn là EV.`;

/**
 * An EV difference rounded as shown (2 decimals; −0.004 → 0, no −0): the sign and the colour follow the displayed value,
 * as study.ts `signed` (QA P3-1a T-4: "−0.00bb" in red read as a loss).
 */
export const shownEv = (x: number): number => +x.toFixed(2) || 0;

/** EV difference in bb with an explicit sign ("+0.52bb", "−1.20bb", "+0.00bb" for anything that rounds to 0). */
export const fmtEvBb = (x: number): string => (Number.isFinite(x) ? `${signed(x, 2, { forceSign: true })}bb` : '—');

// ---------------------------------------------------------------------------------------------
// Shipped grid vs on-demand solve (B-43, docs/PREFLOP.md §8.5)
// ---------------------------------------------------------------------------------------------

/** Badge `.pf-source`: where the chart on screen comes from (neither is "more exact": same solver, same model). */
export const PF_SOURCE: Record<PreflopSource, { label: string; tip: string }> = {
  grid: {
    label: 'Dữ liệu tính sẵn',
    tip: 'Giải trước bằng cùng solver và cùng mô hình xấp xỉ (exploitability ≤ 0.002 bb sau khi làm tròn), tần suất làm tròn 0.5%. Nhanh hơn; độ chính xác ngang giải trực tiếp.',
  },
  solve: { label: 'Giải trực tiếp', tip: 'Giải ngay trên máy bạn cho thiết lập / stack này.' },
};

/** Settings off the grid: every stack is solved when chosen. */
export const PF_OFF_GRID_NOTICE = 'Thiết lập này không có dữ liệu tính sẵn (có sẵn: open 2 / 2.2 / 2.5bb; BB ante 1bb, ante cổ điển 12.5% hoặc không ante; stack 15/20/25/30/40/50/60bb) — mỗi stack được giải khi chọn (vài giây).';

/** A grid setting that had to be solved on demand (gridNote of the worker's answer). */
export function gridNoteText(note: PreflopGridNote): string {
  return note === 'fetch'
    ? 'Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp.'
    : 'Dữ liệu tính sẵn không đọc được hoặc không khớp phiên bản solver — đã giải trực tiếp.';
}

/**
 * Footer of a grid answer: the decoded profile's exploitability and the build's iterations; "chưa đạt mục tiêu" when
 * it is above the on-demand target (the loader does not serve such a file, R-1; kept honest if one ever shows).
 */
export function gridFooterText(exploitability: number, opener: string, iterations: number, converged = true): string {
  return `Dữ liệu tính sẵn · exploitability ${exploitability.toFixed(4)} bb / khi fold tới ${opener} (sau làm tròn) · giải trước ${iterations} vòng lặp`
    + (converged ? '' : ` — chưa đạt mục tiêu ${PREFLOP_TARGET} bb`);
}

/** The "Stack khác" input: a whole stack in the UI range that is not a grid stack (those are on the slider); else null. */
export function otherStack(input: string): number | null {
  const s = Number(input);
  return input.trim() !== '' && Number.isInteger(s) && s >= PF_MIN_STACK && s <= PF_MAX_STACK && !PF_QUICK_STACKS.includes(s) ? s : null;
}

/**
 * Why the "Stack khác" input cannot be solved (QA P3-1b R-7), or null (empty input, or a valid stack): a grid stack
 * has its quick button; anything else is outside the whole 15–60bb stacks.
 */
export function otherStackHint(input: string): string | null {
  if (input.trim() === '' || otherStack(input) !== null) return null;
  const s = Number(input);
  return PF_QUICK_STACKS.includes(s)
    ? `${s}bb có dữ liệu tính sẵn — chọn nút ${s}.`
    : `Nhập stack nguyên từ ${PF_MIN_STACK} đến ${PF_MAX_STACK}bb.`;
}

/** Index of the grid stack nearest to `stackBb` (the snapping slider's thumb; ties to the smaller stack). */
export function nearestGridStack(stackBb: number): number {
  let b = 0;
  PF_QUICK_STACKS.forEach((s, i) => { if (Math.abs(s - stackBb) < Math.abs(PF_QUICK_STACKS[b] - stackBb)) b = i; });
  return b;
}

/** A class whose action mix moves at least this much between chipEV and ICM (total variation) is marked on the grid. */
export const PF_ICM_MOVED = 0.2;

/**
 * ICM answer vs the chipEV answer at the same node (B-44b): per action the % of the hands reaching the node in each, and
 * the classes (reached in both) whose mix moved ≥ PF_ICM_MOVED. `chipReach` (QA B-44b T-2): 'none' — chipEV never
 * reaches the node (its percentages are not shares of anything), 'rare' — it reaches it with a handful of hands
 * (chipPct of hands), else 'ok'. `ownRanges` (P-6): a node after the hero's own first action, where each model's
 * percentages are of its own (different) reaching range.
 */
export interface IcmComparison {
  rows: { action: PfAction; icm: number; chip: number }[]; moved: boolean[]; movedCount: number; chipFreq: (number | null)[][];
  chipReach: 'ok' | 'rare' | 'none'; chipPct: number; ownRanges: boolean;
}

export function icmComparison(icm: PreflopReport, chip: PreflopReport): IcmComparison {
  const at = icm.actions.map((a) => chip.actions.indexOf(a));
  const rows = icm.summary.map((s, i) => ({ action: s.action, icm: s.pct, chip: at[i] >= 0 ? chip.summary[at[i]].pct : 0 }));
  const reached = (r: PreflopReport, h: number) => r.reach === null || r.reach[h] >= PREFLOP_REACH_EPS;
  const moved = HAND_CLASSES.map((_, h) => {
    if (!reached(icm, h) || !reached(chip, h)) return false;
    let tv = 0;
    icm.actions.forEach((_, i) => (tv += Math.abs(icm.freq[i][h] - (at[i] >= 0 ? chip.freq[at[i]][h] : 0))));
    return tv / 2 >= PF_ICM_MOVED;
  });
  const chipFreq = icm.actions.map((_, i) => HAND_CLASSES.map((_, h) => (at[i] >= 0 && reached(chip, h) ? chip.freq[at[i]][h] : null)));
  // The node's chipEV likelihood: the hero's reach after a raise, else the villain's range at the node.
  const chipPct = icm.node.kind === 'rfi' ? 1 : Math.min(chip.reachFreq, chip.openerFreq);
  // 'none' below RARE_NODE (chip.rare: practically never reached), 'rare' below one grid step (PREFLOP_REACH_EPS).
  const chipReach = chip.rare ? 'none' : chipPct < PREFLOP_REACH_EPS ? 'rare' : 'ok';
  return { rows, moved, movedCount: moved.filter(Boolean).length, chipFreq, chipReach, chipPct, ownRanges: icm.reach !== null };
}

/** A change of an action's share between chipEV and ICM shown with its size (percentage points) from this many points. */
const PF_ICM_DELTA_SHOWN = 5;

/**
 * One line, in the summary's order (plays first, fold last; QA B-44b U-6): "chipEV → ICM: Call 47.3% → 61.2% (+13.9
 * điểm %) · 3-bet 0.3% → 6.7% · Fold 34.2% → 32.1% · 59 loại tay đổi ≥ 20% (◥ ở góc ô)" — every action ≥ 0.05% in either
 * model, the change in points when ≥ PF_ICM_DELTA_SHOWN. A chipEV node that is never or rarely reached says so instead
 * of percentages (T-2).
 */
export function icmComparisonText(c: IcmComparison, kind: PreflopNodeKind, model = 'ICM'): string {
  const head = `chipEV → ${model}`;
  if (c.chipReach === 'none') return `${head}: chipEV không đến được tình huống này (chỉ xảy ra khi tính ${model}) — không có tần suất chipEV để so sánh.`;
  if (c.chipReach === 'rare') return `${head}: chipEV hiếm khi đến tình huống này (${pctShare(c.chipPct, 1)} tay) — so sánh tần suất không có ý nghĩa.`;
  const order = [...c.rows.filter((r) => r.action !== 'fold'), ...c.rows.filter((r) => r.action === 'fold')];
  const parts = order.filter((r) => r.icm >= 0.05 || r.chip >= 0.05).map((r) => {
    const d = r.icm - r.chip;
    return `${actionLabel(kind, r.action)} ${pct1(r.chip)} → ${pct1(r.icm)}${Math.abs(d) >= PF_ICM_DELTA_SHOWN ? ` (${signed(d, 1)} điểm %)` : ''}`;
  });
  const moved = c.movedCount ? `${c.movedCount} loại tay đổi ≥ ${PF_ICM_MOVED * 100}% (◥ ở góc ô)` : `không loại tay nào đổi ≥ ${PF_ICM_MOVED * 100}%`;
  const base = c.ownRanges ? ' — % của range đến được tình huống trong từng mô hình (hai range khác nhau)' : '';
  return `${head}: ${parts.join(' · ')} · ${moved}${base}`;
}

const ICM_OFF_PREFIX = 'ICM không áp dụng: ';

/**
 * Why the ICM model is off for a spot (null: available; QA B-44b T-1 / U-5): the settings' reason (no payouts, a
 * satellite with everyone seated…) with one "ICM không áp dụng:" prefix, or — on settings where ICM applies — the stack,
 * naming the grid stacks to pick.
 */
export function icmOffText(reason: string | null, gridStack: boolean): string | null {
  if (reason !== null) return reason.startsWith(ICM_OFF_PREFIX) ? reason : ICM_OFF_PREFIX + reason;
  if (gridStack) return null;
  return `ICM chỉ có ở các mức stack tính sẵn — chọn ${PF_QUICK_STACKS.slice(0, -1).join(', ')} hoặc ${PF_QUICK_STACKS[PF_QUICK_STACKS.length - 1]}bb.`;
}

/**
 * The ICM situation an answer uses (QA B-44b U-7 / P-3): stage, players left, and the stacks — the table uniform at the
 * stack on screen, the other tables (the field) at the settings' average stack. "Bubble · còn 165/1000 người · bàn này
 * stack đều 25bb, các bàn khác theo stack trung bình 40bb".
 */
export function icmSituationText(s: Pick<TournamentSettings, 'stage' | 'playersLeft' | 'fieldSize' | 'avgStackBb' | 'tableSize' | 'stacks'>, stackBb: number, perSeat = false): string {
  const field = s.playersLeft > (perSeat ? s.stacks!.length : s.tableSize) ? `, các bàn khác theo stack trung bình ${fmtBb(s.avgStackBb)}bb` : '';
  return `${STAGE_LABELS[s.stage]} · còn ${fmtInt(s.playersLeft)}/${fmtInt(s.fieldSize)} người · bàn này ${perSeat ? 'theo stack từng ghế' : `stack đều ${fmtBb(stackBb)}bb`}${field}`;
}
