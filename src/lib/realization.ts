// What a called pot is worth to each hand (docs/PREFLOP.md §2): the share of the pot at the flop, chips behind included, so it
// can be above 1 (AA in a deep single-raised pot) or below 0 (a hand that loses more later than its share of the pot now).
// The numbers are measured with our own postflop solver (scripts/measure-realization.ts, fit-realization.ts, realization.json):
//
//   share(h vs x) = 1/2 + Σ_b K_b(spr)·φ_b(e) + U_mine(h; spr) − U_his(x; spr)
//
// e: all-in equity of h against x; U: what the class wins beyond that in / out of position (playability, position). The two
// players' shares add up to 1 for every pair of hands. At spr 0 the share is e.
import type { TieEquityMatrix } from './chips';
import { matrixTables } from './chips';
import { lru } from './lru';
import measured from './realization.json';

/** 'equity': every called pot is checked down (tests and comparisons). */
export type RealizationId = 'measured' | 'equity';

/** Who raised last before the flop: the player in position, the other one, or nobody. Each kind of pot has values of its own. */
export type PotKind = 'ipRaised' | 'oopRaised' | 'limped';

const N = 169;
/** SPRs the values are given at; between them, linear in log(spr); from 0 to the first one linear in spr; beyond the last one constant. */
export const REALIZE_KNOTS = [1, 2, 3.5, 6, 11];
const stretch = (e: number, g: number) => (e <= 0 ? 0 : e >= 1 ? 1 : 1 / (1 + ((1 - e) / e) ** g));
/** φ_b: the edge itself, and the same with the favourite's lead pulled further apart. */
export const REALIZE_BASIS: ((e: number) => number)[] = [(e) => e - 0.5, (e) => stretch(e, 2.5) - 0.5];
/** Per knot: K_b, and U per class in and out of position. */
export interface RealizationData { basis: number[][]; ip: number[][]; oop: number[][] }

/** Knots and weights of an SPR; the weights add up to less than 1 below the first knot (the rest: the all-in). */
export function knotWeights(spr: number): [number, number][] {
  const k = REALIZE_KNOTS, last = k.length - 1;
  if (spr <= k[0]) return [[0, Math.max(0, spr / k[0])]];
  if (spr >= k[last]) return [[last, 1]];
  const i = k.findIndex((x) => x > spr), t = Math.log(spr / k[i - 1]) / Math.log(k[i] / k[i - 1]);
  return [[i - 1, 1 - t], [i, t]];
}

const cache = new WeakMap<TieEquityMatrix, ReturnType<typeof lru<string, Float64Array>>>();
/** P(x | h) × f per [h * 169 + x], from `f(h, x)`. */
function pairTable(m: TieEquityMatrix, key: string, f: (h: number, x: number, i: number) => number): Float64Array {
  let c = cache.get(m);
  if (!c) cache.set(m, (c = lru(64)));
  let out = c.get(key);
  if (!out) {
    const { w, invRowW } = matrixTables(m);
    out = new Float64Array(N * N);
    for (let h = 0, i = 0; h < N; h++) for (let x = 0; x < N; x++, i++) out[i] = w[i] * invRowW[h] * f(h, x, i);
    c.set(key, out);
  }
  return out;
}

/** P(x | h): the other player's hand, given one's own. */
export const pairWeights = (m: TieEquityMatrix) => pairTable(m, 'w', () => 1);
/** × all-in equity, and × the probability of a split pot. */
export const pairEquity = (m: TieEquityMatrix) => pairTable(m, 'eq', (_h, _x, i) => m.eq[i]);
export const pairTies = (m: TieEquityMatrix) => { const { tie } = matrixTables(m); return pairTable(m, 'tie', (_h, _x, i) => tie[i]); };

const bases = new WeakMap<TieEquityMatrix, Float64Array[]>();
const basisOf = (m: TieEquityMatrix) => {
  let b = bases.get(m);
  if (!b) bases.set(m, (b = REALIZE_BASIS.map((f) => Float64Array.from(m.eq, f))));
  return b;
};

/** × the share of a called pot with `spr` behind, for a hero in / out of position. */
export function pairShare(m: TieEquityMatrix, spr: number, ip: boolean, kind: PotKind, id: RealizationId = 'measured'): Float64Array {
  if (id === 'equity' || !(spr > 0)) return pairEquity(m);
  const s = Math.round(spr * 1000) / 1000;
  return pairTable(m, `${s}|${ip}|${kind}`, shareOf(m, s, ip, measured[kind]));
}

/**
 * How much of the measured share counts between two players of a pot of three; the rest is their equity. The measurements are
 * heads-up: with a third player in, position, bluffs and thin value all count for less, so a big blind that called gives up
 * less and a big pair wins less (an estimate, docs/PREFLOP.md §2).
 */
export const THREE_WAY_SHARE = 0.5;
export function pairShare3(m: TieEquityMatrix, spr: number, ip: boolean, kind: PotKind, id: RealizationId = 'measured'): Float64Array {
  if (id === 'equity' || !(spr > 0)) return pairEquity(m);
  const s = Math.round(spr * 1000) / 1000, two = shareOf(m, s, ip, measured[kind]);
  return pairTable(m, `3|${s}|${ip}|${kind}`, (h, x, i) => THREE_WAY_SHARE * two(h, x, i) + (1 - THREE_WAY_SHARE) * m.eq[i]);
}

/** share(h vs x) of a pot with `spr` behind. */
export function shareOf(m: TieEquityMatrix, spr: number, ip: boolean, data: RealizationData): (h: number, x: number, i?: number) => number {
  const kw = knotWeights(spr), b = basisOf(m), allIn = 1 - kw.reduce((s, [, z]) => s + z, 0);
  const at = (of: number[][]) => Float64Array.from(of[0], (_, j) => kw.reduce((s, [k, z]) => s + z * of[k][j], 0));
  const K = at(data.basis), mine = at(ip ? data.ip : data.oop), his = at(ip ? data.oop : data.ip);
  return (h, x, i = h * N + x) => {
    let v = 0.5 + allIn * (m.eq[i] - 0.5) + mine[h] - his[x];
    for (let j = 0; j < b.length; j++) v += K[j] * b[j][i];
    return v;
  };
}

/**
 * How often h takes x's last chips in a called pot that is played on: fit · e^power with e the all-in equity of h against x; at spr 0 that is e. Measured
 * with our postflop solver (scripts/measure-bounty.ts, B-129): weak hands that call hardly
 * ever win a bounty, big pairs two to three times as often as the average, and what a bounty adds to a hand's EV is this share times the bounty.
 * [spr, fit, power], linear between.
 */
export const BUST_KNOTS: readonly (readonly [number, number, number])[] = [[0, 1, 1], [1, 0.52, 1.55], [2, 0.38, 2.3], [4, 0.32, 3.8], [6, 0.28, 4.4]];
export function bustFit(spr: number): { fit: number; power: number } {
  const k = BUST_KNOTS, i = k.findIndex((x) => x[0] > spr);
  if (i < 0) { const [s, fit, power] = k[k.length - 1]; return { fit: (fit * (1 + s)) / (1 + spr), power }; }
  const [a, b] = [k[i - 1], k[i]], t = (spr - a[0]) / (b[0] - a[0]);
  return { fit: a[1] + t * (b[1] - a[1]), power: a[2] + t * (b[2] - a[2]) };
}
/** × how often the hero takes the other's last chips with `spr` behind. */
export function pairBust(m: TieEquityMatrix, spr: number): Float64Array {
  const s = Math.round(Math.max(0, spr) * 1000) / 1000, { fit, power } = bustFit(s);
  return pairTable(m, `bust|${s}`, (_h, _x, i) => fit * m.eq[i] ** power);
}
