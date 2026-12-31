// B-47 / B-49: the tree solver (src/lib/preflopTree.ts), the value of called pots (src/lib/realization.ts) and the lines
// with a cold call, a squeeze and an overcall (src/lib/preflop.ts).
import { describe, expect, it } from 'vitest';
import { matrixTables } from '../src/lib/chips';
import { calcEquity } from '../src/lib/equity';
import { HAND_CLASSES, parseRange } from '../src/lib/hands';
import {
  calledPotChips, evaluatePreflopProfile, inPosition, PREFLOP_CALL_NODES, PreflopGame, PreflopNodeSolution, PreflopOpenerResult, PREFLOP_SEAT_NODES,
  preflopSeatValues, preflopSizes, preflopWalkValue, resultProfile, solvePreflopOpener,
} from '../src/lib/preflop';
import { PreflopTree, THREE_WAY } from '../src/lib/preflopTree';
import { knotWeights, type PotKind, pairEquity, pairShare, pairShare3, pairWeights, REALIZE_KNOTS } from '../src/lib/realization';
import { BB_ANTE, idx, m, NO_ANTE, sum } from './helpers';

const N = 169;
const PRIOR = HAND_CLASSES.map((h) => h.combos.length / 1326);
const game = (n: number, stackBb: number, patch: Partial<PreflopGame> = {}): PreflopGame => ({ n, stackBb, ante: { ...BB_ANTE }, openBb: 2, ...patch });
/** Few iterations: mixed strategies everywhere, a harder check than a converged profile. */
const SHORT = { target: 0, maxIterations: 20 };
const nodes = (r: PreflopOpenerResult) => [
  r.open, ...PREFLOP_SEAT_NODES.flatMap((k) => r[k]), ...PREFLOP_CALL_NODES.flatMap((k) => r.calls[k].flat()),
].filter((x): x is PreflopNodeSolution => x !== null);

describe('called pots: the measured share', () => {
  it('the two shares of a pot add up to 1 for every pair of hands, at every depth and position', () => {
    const { w, invRowW } = matrixTables(m);
    for (const kind of ['ipRaised', 'oopRaised', 'limped'] as const) for (const spr of [0.4, 1, 2.7, 8, 20]) {
      const ip = pairShare(m, spr, true, kind), oop = pairShare(m, spr, false, kind);
      for (let h = 0; h < N; h += 7) for (let x = 0; x < N; x += 5) {
        const a = h * N + x, b = x * N + h;
        if (w[a] > 0) expect(ip[a] / (w[a] * invRowW[h]) + oop[b] / (w[b] * invRowW[x])).toBeCloseTo(1, 6); // (the shipped equities are 32-bit)
      }
    }
  });
  it('without chips behind it is the all-in equity', () => expect(pairShare(m, 0, true, 'ipRaised')).toBe(pairEquity(m)));
  it('knot weights: 1 at a knot, constant beyond the last, the rest is the all-in below the first', () => {
    const at = (spr: number) => knotWeights(spr).filter(([, z]) => z > 1e-12);
    REALIZE_KNOTS.forEach((k, i) => { expect(at(k)).toHaveLength(1); expect(at(k)[0][0]).toBe(i); expect(at(k)[0][1]).toBeCloseTo(1, 12); });
    expect(knotWeights(50)).toEqual([[REALIZE_KNOTS.length - 1, 1]]);
    expect(sum(knotWeights(4.7).map(([, z]) => z))).toBeCloseTo(1, 12);
    expect(knotWeights(0.5)).toEqual([[0, 0.5]]);
  });
  it('position and playability are worth something deep: in position more than out of it, suited more than offsuit', () => {
    // the same role in and out of position, against hands the other one can have there
    const { w } = matrixTables(m), open = parseRange('22+, A2s+, A9o+, K8s+, KTo+, Q9s+, QTo+, J9s+, JTo, T8s+, 97s+, 86s+, 76s'), call = parseRange('22-TT, A2s-AJs, ATo-AQo, K9s+, KJo+, Q9s+, QJo, J9s+, T9s, 98s, 87s, 76s');
    const of = (l: string, ip: boolean, raised = true) => {
      const t = pairShare(m, 5, ip, ip === raised ? 'ipRaised' : 'oopRaised'), h = idx(l) * N, r = raised ? call : open;
      let s = 0, z = 0;
      for (let x = 0; x < N; x++) { s += t[h + x] * r[x]; z += w[h + x] * r[x]; }
      return s / z;
    };
    for (const l of ['JTs', '76s', 'A5s', 'KQo', '55']) for (const raised of [true, false]) expect(of(l, true, raised), `${l} ${raised}`).toBeGreaterThan(of(l, false, raised));
    for (const l of ['JT', '76', '98']) for (const ip of [true, false]) expect(of(`${l}s`, ip), l).toBeGreaterThan(of(`${l}o`, ip));
  });
});

describe('three players', () => {
  it('THREE_WAY: the additive share is near the simulated all-in equity (4 points on average, 8 at most)', () => {
    const off: number[] = [];
    const { w } = matrixTables(m);
    /** Mean equity of h against a range. */
    const vs = (h: number, r: number[]) => { let a = 0, b = 0; for (let x = 0; x < N; x++) { const z = w[h * N + x] * r[x]; a += z * m.eq[h * N + x]; b += z; } return a / b; };
    const A = parseRange('22+, A2s+, A9o+, KTs+, KJo+, QTs+, JTs'), B = parseRange('77+, ATs+, AJo+, KQs');
    for (const l of ['AA', 'JJ', '66', 'AKs', 'AQo', 'KQs', 'JTs', '76s', 'K9o', 'A5s']) {
      const sim = calcEquity([{ range: parseRange(l) }, { range: A }, { range: B }], [], [], 20000, 7).equity[0];
      off.push(Math.abs(1 / 3 + THREE_WAY * (vs(idx(l), A) + vs(idx(l), B) - 1) - sim));
      expect(off[off.length - 1], l).toBeLessThan(0.08);
    }
    expect(sum(off) / off.length).toBeLessThan(0.04);
  });

  it('a small tree: the values of the class pass = a sum over every pair of opposing hands', () => {
    // seat 0 goes on or folds, seat 1 and seat 2 the same; whoever is left shares the pot of 1 per seat + 1.
    const eq = pairEquity(m), W = pairWeights(m), tree = new PreflopTree(W, true);
    const win = (live: number[], w: number) => Float64Array.from([0, 1, 2], (p) => (p === w ? live.length + 1 : 0));
    const end = (s: Parameters<PreflopTree['end']>[0]) => { const ps = s.live.map((e) => e.node.seat); tree.end(s, { win: ps.map((p) => win(ps, p)), tie: null }, () => eq); };
    const seat = (s: typeof tree.start, p: number) => { tree.act(s, p, `s${p}`, ['fold', 'call'], [0, 0], (a, t) => { if (p === 0) { if (a === 'call') seat(t, 1); } else if (p === 1) seat(t, 2); else end(t); }); };
    seat(tree.start, 0);
    const strat = tree.decisions.map((_, d) => Float64Array.from({ length: N }, (_x, h) => ((h * (d + 3)) % 11) / 10));
    tree.decisions.forEach((d, i) => { d.avg[1].set(strat[i]); d.avg[0].set(strat[i].map((x) => 1 - x)); });
    tree.forward('avg', () => true);
    tree.values('avg', () => true, 0);
    const [root, one, alone] = [tree.decisions[0], tree.decisions[1], tree.decisions.filter((d) => d.seat === 2)];
    // seat 2 after seat 1 folded / called, in the order the tree was built
    const after = (called: number) => strat[tree.decisions.indexOf(alone[called])];
    const s1 = strat[tree.decisions.indexOf(one)];
    for (const h of [idx('AA'), idx('KTo'), idx('54s')]) {
      let v = 0;
      for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
        const i = h * N + x, j = h * N + y, p = W[i] * W[j];
        if (!(p > 0)) continue;
        const e1 = m.eq[i], e2 = m.eq[j], a = s1[x], b0 = after(0)[y], b1 = after(1)[y];
        v += p * ((1 - a) * ((1 - b0) * 2 + b0 * 3 * e2) + a * ((1 - b1) * 3 * e1 + b1 * 4 * (1 / 3 + THREE_WAY * (e1 + e2 - 1))));
      }
      expect(root.cfv[1][h]).toBeCloseTo(v, 9);
    }
  });
});

describe('pots of three after the flop', () => {
  it('the shares between two players lie halfway between the heads-up value and the equity, and still add up to 1', () => {
    const { w, invRowW } = matrixTables(m);
    const at = (t: Float64Array, h: number, x: number) => t[h * N + x] / (w[h * N + x] * invRowW[h]);
    const three = pairShare3(m, 4, false, 'ipRaised'), two = pairShare(m, 4, false, 'ipRaised'), eq = pairEquity(m), other = pairShare3(m, 4, true, 'ipRaised');
    for (const [a, b] of [['98o', 'AKs'], ['76s', 'QQ'], ['AA', 'KTs']]) {
      const h = idx(a), x = idx(b);
      expect(at(three, h, x)).toBeCloseTo((at(two, h, x) + at(eq, h, x)) / 2, 9);
      expect(at(three, h, x) + at(other, x, h)).toBeCloseTo(1, 6);
    }
  });
});

describe('chips', () => {
  it('nobody wins or loses chips the others do not: the seat values of any profile add up to the table', () => {
    const cases: [PreflopGame, number][] = [
      [game(6, 40), 2], [game(6, 20), 3], [game(8, 25), 4], [game(6, 25, { ante: { ...NO_ANTE }, openBb: 2.5 }), 2], [game(6, 30, { ante: { type: 'classic', amount: 0.125 } }), 3],
      [game(6, 30, { sbLimp: true }), 4], [game(2, 25, { sbLimp: true }), 0], [game(2, 60), 0], [game(9, 100, { ante: { type: 'classic', amount: 0.5 } }), 6],
    ];
    for (const [g, k] of cases) {
      const r = solvePreflopOpener(m, g, k, SHORT), v = preflopSeatValues(m, g, k, resultProfile(r), { foldValue: preflopWalkValue(g) });
      expect(sum(Array.from(v))).toBeCloseTo(g.n * g.stackBb, 6);
      for (const x of v) expect(x).toBeGreaterThan(0);
    }
  });

  it('every EV lies between losing the stack and winning everyone else in the pot', () => {
    const g = game(6, 40), r = solvePreflopOpener(m, g, 2, SHORT);
    for (const s of nodes(r)) for (const e of s.ev) for (const x of e) { expect(x).toBeGreaterThan(-5); expect(x).toBeLessThan(3 * 40 + 3); }
  });

  it('folding costs exactly what is in the pot', () => {
    const g = game(6, 40), k = 3, r = solvePreflopOpener(m, g, k, SHORT), sz = preflopSizes(g, k);
    const fold = (s: PreflopNodeSolution | null) => s!.ev[0][idx('72o')];
    expect(fold(r.vsRaise[4])).toBeCloseTo(39.5, 9);
    expect(fold(r.vs3bet[4])).toBeCloseTo(38, 9);
    expect(fold(r.vs4betRaise[4])).toBeCloseTo(40 - sz.threeBet[4]!, 9);
    expect(fold(r.vs5bet[4])).toBeCloseTo(40 - sz.fourBet[4]!, 9);
    expect(fold(r.calls.vsCall[4][5])).toBeCloseTo(38, 9); // BB: 1 ante + 1 blind
    expect(fold(r.calls.vsSqueeze[4][5])).toBeCloseTo(38, 9);
    expect(fold(r.calls.callVsSqueeze[4][5])).toBeCloseTo(38, 9);
    expect(fold(r.calls.squeezeVsJam[4][5])).toBeCloseTo(39 - sz.squeeze[4][5]!, 9);
  });
});

describe('heads-up: the EVs = brute force over every pair of hands', () => {
  it('vs a 3-bet, a small 4-bet and a 5-bet all-in at 60bb', () => {
    const g = game(2, 60, { ante: { ...NO_ANTE }, openBb: 2.5 }), r = solvePreflopOpener(m, g, 0, SHORT);
    const { w, win, tie, invRowW } = matrixTables(m), sz = preflopSizes(g, 0), x3 = sz.threeBet[1]!, y4 = sz.fourBet[1]!;
    /** The button's share of a called pot. */
    const share = (inv: number, kind: PotKind) => { const t = pairShare(m, (60 - inv) / (2 * inv), inPosition(2, 1, 0), kind); return (h: number, x: number) => t[h * N + x] / (w[h * N + x] * invRowW[h]); };
    const s3 = share(x3, 'oopRaised'), s4 = share(y4, 'ipRaised');
    const pot = (inv: number, s: number) => 60 - inv + s * 2 * inv;
    const eq = (h: number, x: number) => win[h * N + x] + tie[h * N + x] / 2;
    const v3 = r.vs3bet[1]!, v4 = r.vs4bet[1]!, v4r = r.vs4betRaise[1]!, v5 = r.vs5bet[1]!, three = r.vsRaise[1]!.freq[r.vsRaise[1]!.actions.indexOf('raise')];
    expect(v3.actions).toEqual(['fold', 'call', 'raise', 'allin']);
    expect(v4r.actions).toEqual(['fold', 'call', 'allin']);
    let checked = 0;
    for (let h = 0; h < N; h++) {
      if (r.open.freq[1][h] < 0.02 || r.open.freq[1][h] * v3.freq[2][h] < 0.02) continue; // shown with the best later play instead
      let W3 = 0, W5 = 0; const a3 = [0, 0, 0, 0], a5 = [0, 0];
      for (let x = 0; x < N; x++) {
        const p = w[h * N + x] * three[x];
        if (!(p > 0)) continue;
        const sd = 120 * eq(h, x), [f4, c4, j5] = v4r.freq.map((f) => f[x]);
        W3 += p; W5 += p * j5;
        a3[0] += p * 57.5; a3[1] += p * pot(x3, s3(h, x));
        a3[2] += p * (f4 * (60 + x3) + c4 * pot(y4, s4(h, x)) + j5 * (v5.freq[0][h] * (60 - y4) + v5.freq[1][h] * sd));
        a3[3] += p * (v4.freq[0][x] * (60 + x3) + v4.freq[1][x] * sd);
        a5[0] += p * j5 * (60 - y4); a5[1] += p * j5 * sd;
      }
      a3.forEach((v, a) => expect(v3.ev[a][h]).toBeCloseTo(v / W3, 6));
      a5.forEach((v, a) => expect(v5.ev[a][h]).toBeCloseTo(v / W5, 6));
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });
});

describe('small 4-bets', () => {
  it('without one the opener has fold / call / all-in over a 3-bet, and the later decisions are missing', () => {
    const r = solvePreflopOpener(m, game(6, 20), 2, SHORT);
    for (const j of [3, 4, 5]) {
      expect(r.vs3bet[j]!.actions).toEqual(['fold', 'call', 'allin']);
      expect(r.vs4betRaise[j]).toBeNull();
      expect(r.vs5bet[j]).toBeNull();
      expect(r.vs4bet[j]).not.toBeNull();
    }
  });
});

describe('cold calls, squeezes, overcalls (B-47)', () => {
  const g = game(6, 40), r = solvePreflopOpener(m, g, 2, { maxIterations: 200 }); // CO opens; BTN, SB, BB behind
  it('every seat behind the raiser may call it, and the seats behind a caller may squeeze; only the BB also calls', () => {
    for (const j of [3, 4, 5]) expect(r.vsRaise[j]!.actions).toEqual(['fold', 'call', 'raise', 'allin']);
    expect(r.calls.vsCall[3][4]!.actions).toEqual(['fold', 'raise', 'allin']);
    expect(r.calls.vsCall[3][5]!.actions).toEqual(['fold', 'call', 'raise', 'allin']);
    expect(r.calls.vsCall[4][5]!.actions).toEqual(['fold', 'call', 'raise', 'allin']);
    expect(r.calls.vsCall[5].every((x) => x === null)).toBe(true);
    expect(r.calls.vsSqueeze[3][5]!.actions).toEqual(['fold', 'call', 'allin']);
    expect(r.calls.callVsSqueeze[3][5]!.actions).toEqual(['fold', 'call', 'allin']);
  });
  it('against a 3-bet or an all-in the seats behind may still come in', () => {
    expect(r.calls.cold3bet[3][5]!.actions).toEqual(['fold', 'allin']);
    expect(r.calls.coldJam[3][5]!.actions).toEqual(['fold', 'call']);
    for (const l of ['AA', 'KK']) { expect(r.calls.cold3bet[3][5]!.freq[1][idx(l)], l).toBeGreaterThan(0.95); expect(r.calls.coldJam[3][5]!.freq[1][idx(l)], l).toBeGreaterThan(0.95); }
    expect(r.calls.coldJam[3][5]!.freq[1][idx('72o')]).toBeLessThan(0.01);
  });
  it("flats 'bb': only the BB calls a raise, and no line follows a cold call", () => {
    const b = solvePreflopOpener(m, { ...g, flats: 'bb' }, 2, SHORT);
    for (const j of [3, 4]) expect(b.vsRaise[j]!.actions).toEqual(['fold', 'raise', 'allin']);
    expect(b.calls.vsCall.flat().every((x) => x === null)).toBe(true);
    expect(calledPotChips({ ...g, flats: 'bb' }, 2, 3, 'srp')).toBeNull();
    expect(calledPotChips(g, 2, 3, 'srp')).toEqual({ pot: 2 * 2 + 0.5 + 1 + 1, behind: 38 });
  });
  it('rows add up to 1, the numbers are finite, and the exploitability is the one of the published profile', () => {
    for (const s of nodes(r)) for (let h = 0; h < N; h++) {
      expect(sum(s.freq.map((f) => f[h]))).toBeCloseTo(1, 9);
      for (const e of s.ev) expect(Number.isFinite(e[h])).toBe(true);
    }
    const back = evaluatePreflopProfile(m, g, 2, resultProfile(r), null, { iterations: r.iterations, target: r.target });
    expect(back.exploitability).toBeCloseTo(r.exploitability, 9);
    const ev = (x: PreflopOpenerResult) => sum(PRIOR.map((p, h) => p * sum(x.open.freq.map((f, a) => f[h] * x.open.ev[a][h]))));
    const v = preflopSeatValues(m, g, 2, resultProfile(r), { foldValue: preflopWalkValue(g) });
    expect(Math.abs(ev(r) - v[2])).toBeLessThan(0.01); // (rows below the display threshold are shown with their best later play)
  });
});
