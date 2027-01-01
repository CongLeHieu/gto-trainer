// What the push/fold solver (pushfoldMulti.ts) and the preflop solver (preflop.ts) share: position labels and seat
// order, the chip accounting of a preflop hand with uniform blinds (SB 0.5, BB 1) and BB / classic antes (what each
// seat posts, final stacks of the steal, showdown and split-pot terminals), the tie matrix and the combo-pair tables of
// the equity matrix (vsRange / callProb). Its own small module so the preflop path of the worker loads neither the
// push/fold solver's chunk nor icm.ts (QA P3-1a F-10).
import { clamp } from './num';
import { EquityMatrix, N_CLASSES } from './pushfold';
import type { AnteType, TournamentSettings } from './tournament';

const N = N_CLASSES;

/** The part of a game the chip accounting needs: every seat's stack (bb, action order, BB last) and the ante. */
export interface ChipGame { stacks: number[]; ante: { type: AnteType; amount: number } }

const SB = 0.5;
const BB = 1;
const EPS = 1e-9;

/** Position (action order) of the dealer button at a table of `n`: the SB heads-up. */
export const buttonPos = (n: number): number => (n === 2 ? 0 : n - 3);

/** Position names in action order for an N-handed table. */
export function positionLabels(n: number): string[] {
  if (n === 2) return ['SB', 'BB'];
  if (n <= 6) return ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].slice(6 - n);
  return ['UTG', ...Array.from({ length: n - 7 }, (_, i) => `UTG+${i + 1}`), 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
}

/** Every position name, in action order. */
export const POSITION_ORDER: readonly string[] = positionLabels(9);

/** Seat (0-based) of each position in action order for a table of n with the button at seat index b. */
export function seatOrder(n: number, b: number): number[] {
  return Array.from({ length: n }, (_, p) => (n === 2 ? b + p : b + 3 + p) % n);
}

/** Position (action order) of the settings' hero seat in `seats` (1-based seats in action order), else the BTN. */
export function settingsHero(s: Pick<TournamentSettings, 'heroSeat'>, { seats }: { seats: number[] }): number {
  const p = seats.indexOf(s.heroSeat);
  return p >= 0 ? p : Math.max(0, seats.length - 3);
}

/**
 * Hero and opener positions (action order) of a Study node at a table of n, rounded and clamped to a valid node. First
 * in (push/fold open, preflop RFI): hero ∈ UTG..SB, opener = hero. Facing an opener: hero ∈ first responder..BB and the
 * opener before the hero, from `openerFromBb` (counted from the BB) or, when null, `defaultOpener(hero)`.
 */
export function nodePositions(
  n: number, firstIn: boolean, heroRaw: number, openerFromBb: number | null, defaultOpener = (hero: number) => hero - 1,
): { hero: number; opener: number } {
  if (firstIn) {
    const hero = clamp(Math.round(heroRaw), 0, n - 2);
    return { hero, opener: hero };
  }
  const hero = clamp(Math.round(heroRaw), 1, n - 1);
  return { hero, opener: openerFromBb === null ? defaultOpener(hero) : clamp(Math.round(n - 1 - openerFromBb), 0, hero - 1) };
}

/**
 * Below this probability a facing node counts as not reached at equilibrium (push/fold Study: the action reaching the
 * hero given it folded to the opener; preflop Study: the opener's raise / jam share).
 */
export const RARE_NODE = 0.001;

type Posts = { blind: number[]; ante: number[]; live: number[] };

/** Chips each seat posts before the cards are dealt (blind first, then ante, capped by the stack) and its live stack. */
export function posts(g: ChipGame): Posts {
  const n = g.stacks.length;
  const blind = g.stacks.map((s, p) => Math.min(s, p === n - 1 ? BB : p === n - 2 ? SB : 0));
  const ante = g.stacks.map((s, p) => {
    const a = g.ante.type === 'classic' ? g.ante.amount : g.ante.type === 'bb' && p === n - 1 ? g.ante.amount : 0;
    return Math.min(s - blind[p], a);
  });
  return { blind, ante, live: g.stacks.map((s, p) => s - ante[p]) };
}

/**
 * Final stacks when everyone folds to seat k's shove (k = last seat: the BB's walk). k wins every ante and each other
 * blind up to his own live stack (the excess of a bigger blind is returned; R-2).
 */
export function stealStacks(g: ChipGame, k: number, pg = posts(g)): number[] {
  const { blind, ante, live } = pg;
  const taken = blind.map((b, p) => (p === k ? b : Math.min(b, live[k])));
  const dead = taken.reduce((a, b) => a + b, 0) + ante.reduce((a, b) => a + b, 0);
  return g.stacks.map((s, p) => (p === k ? s - ante[p] - blind[p] + dead : s - ante[p] - taken[p]));
}

/** Confrontation k vs j: effective stack, the dead money in the pot and what each folded player lost. */
function confrontation(g: ChipGame, k: number, j: number, { blind, ante, live }: Posts): { e: number; dead: number; lost: number[] } {
  const e = Math.min(live[k], live[j]);
  // Folded players lose their ante and their blind up to E (the excess of a bigger blind is returned).
  const lost = g.stacks.map((_, p) => ante[p] + (p === k || p === j ? 0 : Math.min(blind[p], e)));
  return { e, dead: lost.reduce((a, b) => a + b, 0), lost };
}

/** Final stacks after the all-in of opener k vs caller j, won by `winner` (k or j). */
export function showdownStacks(g: ChipGame, k: number, j: number, winner: number, pg = posts(g)): number[] {
  const { ante } = pg;
  const { e, dead, lost } = confrontation(g, k, j, pg);
  const loser = winner === k ? j : k;
  return g.stacks.map((s, p) => (p === winner ? s - ante[p] + e + dead : p === loser ? s - ante[p] - e : s - lost[p]));
}

/** Final stacks after the all-in of opener k vs caller j when they tie: the pot is split, nobody busts (R-1). */
export function tieStacks(g: ChipGame, k: number, j: number, pg = posts(g)): number[] {
  const { ante } = pg;
  const { dead, lost } = confrontation(g, k, j, pg);
  return g.stacks.map((s, p) => (p === k || p === j ? s - ante[p] + dead / 2 : s - lost[p]));
}

/**
 * Seat j has no decision facing k's shove: his posted blind already covers the effective stack (he is all-in on his
 * blind, or k's live stack is no bigger than his blind). He is a forced caller (R-2).
 */
export function forcedCaller(g: ChipGame, k: number, j: number, { blind, live } = posts(g)): boolean {
  return blind[j] > 0 && blind[j] >= Math.min(live[k], live[j]) - EPS;
}

/** Shape of src/lib/equity-ties.json: upper triangle with the diagonal (i ≤ j, row-major) of round(P(tie) × scale). */
export interface TieMatrixData {
  samplesPerPair: number;
  scale: number;
  tie: number[];
}

/** Equity matrix plus the all-in tie probability per class pair (169×169, symmetric). */
export type TieEquityMatrix = EquityMatrix & { tie?: Float32Array };

/** Adds the shipped tie matrix (equity-ties.json) to an equity matrix: ties then split the pot in the solver (R-1). */
export function withTies(m: EquityMatrix, data: TieMatrixData): TieEquityMatrix {
  if (data.tie.length !== (N * (N + 1)) / 2) throw new Error('equity-ties.json has the wrong size');
  const tie = new Float32Array(N * N);
  let p = 0;
  for (let i = 0; i < N; i++) for (let j = i; j < N; j++) tie[i * N + j] = tie[j * N + i] = data.tie[p++] / data.scale;
  return { ...m, tie };
}

/** Per-matrix tables of the solver, built once per matrix object (the worker reuses its TieEquityMatrix). */
export interface MatrixTables {
  /** P(k wins) and P(tie) per class pair: equity = P(win) + P(tie)/2 (tie clamped so both P(win), P(lose) ≥ 0). */
  win: Float64Array;
  tie: Float64Array;
  /** Combo-pair weights w, w × win, w × tie, and 1 / Σ_x w(h, x) per row. */
  w: Float64Array;
  wWin: Float64Array;
  wTie: Float64Array;
  invRowW: Float64Array;
}
const tablesCache = new WeakMap<TieEquityMatrix, MatrixTables>();

export function matrixTables(m: TieEquityMatrix): MatrixTables {
  let mt = tablesCache.get(m);
  if (mt) return mt;
  const win = new Float64Array(N * N);
  const tie = new Float64Array(N * N);
  const w = Float64Array.from(m.w);
  const wWin = new Float64Array(N * N);
  const wTie = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const e = m.eq[i];
    const t = Math.min(m.tie ? m.tie[i] : 0, 2 * Math.min(e, 1 - e));
    tie[i] = t;
    win[i] = e - t / 2;
    wWin[i] = w[i] * win[i];
    wTie[i] = w[i] * t;
  }
  const invRowW = new Float64Array(N);
  for (let h = 0; h < N; h++) {
    let r = 0;
    for (let x = 0; x < N; x++) r += w[h * N + x];
    invRowW[h] = 1 / r;
  }
  tablesCache.set(m, (mt = { win, tie, w, wWin, wTie, invRowW }));
  return mt;
}

/**
 * Hand h against a range (weight per class), card removal included: [P(range holds a hand | h) — the share of the
 * possible opponent hands in the range —, h's all-in equity vs those hands (NaN when none)].
 */
export function vsRange(m: TieEquityMatrix, h: number, range: ArrayLike<number>): [number, number] {
  let a = 0, e = 0;
  const row = h * N;
  for (let x = 0; x < N; x++) {
    const r = range[x];
    if (!(r > 0)) continue;
    const w = m.w[row + x] * r;
    a += w;
    e += w * m.eq[row + x];
  }
  return [a * matrixTables(m).invRowW[h], a > 0 ? e / a : NaN];
}

/** P(the range holds a hand | h), card removal included: the first part of vsRange, without the equity. */
export function callProb(m: TieEquityMatrix, h: number, range: ArrayLike<number>): number {
  let a = 0;
  const row = h * N;
  for (let x = 0; x < N; x++) {
    const r = range[x];
    if (r > 0) a += m.w[row + x] * r;
  }
  return a * matrixTables(m).invRowW[h];
}
