// Skewed strategies (T-11b): the TypeScript rule the bot plays with, and the solver's best response to the same rule.
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { evaluate } from '../src/lib/evaluator';
import { parseRange } from '../src/lib/hands';
import { classesToCombos, PostflopNode, reachAlong, runSolve, withStreet } from '../src/lib/postflop/postflop';
import { BOTS } from '../src/lib/play/bots';
import { encodeSkew, priceAt, skewLead, skewStrategy, StreetSkews } from '../src/lib/postflop/skew';
import { newEngine } from './playHelpers';

/** Every kind of change, other ones on each street. */
const MESSY: StreetSkews = {
  turn: { weak: 0.45, bluff: 0.5, raise: 0.3, call: 0.4, callMin: 0.1, callPrice: 0.9, soften: 0.5, hold: 0.3 },
  river: { weak: 0.4, bluff: 0.6, raise: 0.2, call: 0.1, callMin: 0.2, callPrice: 0.8, hold: 0.2, fold: 0.5, foldMax: 0.8 },
};

describe('skewStrategy', () => {
  it('moves the shares it should, and keeps the sum', () => {
    const k = { weak: 0.4, bluff: 0.5, raise: 0.3, call: 0.2, fold: 0.5, foldMax: 0.95, soften: 0.5 };
    // hands: weak, strong
    const s = skewStrategy(k, ['fold', 'call', 'raise'], [0.2, 0.9], Float64Array.of(0.8, 0, 0.2, 0.4, 0, 0.6), 0);
    [0.8 - 0.24 - 0.16 + 0.1, 0.2, 0.2 + 0.16 - 0.1, 0.4 - 0.2 + 0.3, 0.24, 0.3].forEach((x, i) => expect(s[i]).toBeCloseTo(x, 12));
    expect([...skewStrategy(k, ['check', 'bet', 'bet', 'allin'], [0.2], Float64Array.of(1, 0, 0, 0), 0)]).toEqual([0.5, 0, 0.5, 0]);
    expect([...skewStrategy(k, ['check', 'allin'], [0.9], Float64Array.of(0.7, 0.3), 0)]).toEqual([0.7, 0.3]);
  });
  it('a bigger bet needs a better hand to call; a passive bot checks weak hands instead of betting', () => {
    const k = { call: 0.5, callMin: 0.2, callPrice: 1 }, row = () => Float64Array.of(1, 0);
    expect(priceAt(10, [0, 20], 0)).toBeCloseTo(0.4, 12);
    expect([...skewStrategy(k, ['fold', 'call'], [0.3], row(), priceAt(10, [0, 5], 0))]).toEqual([0.5, 0.5]);
    expect([...skewStrategy(k, ['fold', 'call'], [0.3], row(), priceAt(10, [0, 20], 0))]).toEqual([1, 0]);
    const s = skewStrategy({ weak: 0.4, hold: 0.5 }, ['check', 'bet', 'allin'], [0.3, 0.6], Float64Array.of(0.2, 0.2, 0.6, 0.6, 0.2, 0.2), 0);
    [0.6, 0.2, 0.3, 0.6, 0.1, 0.2].forEach((x, i) => expect(s[i]).toBeCloseTo(x, 12));
  });
  it('adds no bluffs to a donk bet, and keeps the rest of the flaw', () => {
    const k = { weak: 0.4, bluff: 0.5, raise: 0.3 };
    expect([...skewStrategy(skewLead(k), ['check', 'bet'], [0.2], Float64Array.of(0.9, 0.1), 0)]).toEqual([0.9, 0.1]);
    expect(skewLead(k)).toEqual({ ...k, bluff: 0 });
    expect(skewLead(undefined)).toBeUndefined();
  });
  it('leaves a strategy alone without a flaw, and never leaves 0..1 with those of the bots', () => {
    const s = Float64Array.of(0.5, 0.3, 0.2);
    expect(skewStrategy(undefined, ['fold', 'call', 'raise'], [0.1], s, 0)).toBe(s);
    expect([...skewStrategy({}, ['fold', 'call', 'raise'], [0.1], s, 0)]).toEqual([...s]);
    for (const b of BOTS) for (const k of Object.values(b.post)) for (const e of [0, 0.1, 0.3, 0.5, 0.99]) {
      for (const row of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, 0.3, 0.4]]) for (const kinds of [['fold', 'call', 'raise'], ['check', 'bet', 'allin']] as const) {
        const x = skewStrategy(k, kinds, [e], Float64Array.from(row), 0);
        expect(Math.min(...x)).toBeGreaterThanOrEqual(-1e-12);
        expect(x.reduce((a, y) => a + y, 0)).toBeCloseTo(1, 12);
      }
    }
  });
});

describe('actionEv against a skewed opponent', () => {
  // four suits on the board: no suit symmetry, so every river has its own strategies
  const board = parseCards('Ks8h5d2c');
  const s = newEngine().create({
    pot: 10, stack: 20, board, betSizes: [[0.75], [0.75]], raiseSizes: [[0.75], [0.75]], maxRaises: 1, allinThreshold: 0.1, addAllin: false, oopRaised: true,
    ranges: [classesToCombos(parseRange('KK,AKs,99,QJs,76s')), classesToCombos(parseRange('88,KQs,TT,A5s,T9s,43s'))],
  });
  runSolve(s, { maxIterations: 60, targetExploitability: 0 });
  let sol = s.result();
  for (const n of sol.nodes.slice()) if (n?.type === 'chance') for (const c of n.children) sol = withStreet(sol, s.street(c));

  /** By hand: values of the best response of `t` to the opponent playing `skew`, from the rules in docs/BOTS.md. */
  const bestResponse = (t: 0 | 1, skew: StreetSkews) => {
    const mine = sol.hands[t].map((h) => h.cards), theirs = sol.hands[1 - t].map((h) => h.cards);
    const apart = (a: readonly number[], b: readonly number[]) => !a.some((c) => b.includes(c));
    const rank = (hand: readonly number[], river: number) => evaluate([...board, river, ...hand]);
    const against = (reach: ArrayLike<number>, pay: (h: number, o: number) => number) =>
      mine.map((h, i) => theirs.reduce((x, o, j) => (reach[j] > 0 && apart(h, o) ? x + reach[j] * pay(i, j) : x), 0));
    const equityOn = (river: number) => theirs.map((o) => {
      if (o.includes(river)) return 0;
      let won = 0, all = 0;
      mine.forEach((h, i) => {
        if (h.includes(river) || !apart(h, o)) return;
        const w = sol.hands[t][i].weight, d = rank(o, river) - rank(h, river);
        all += w;
        won += w * (d > 0 ? 1 : d < 0 ? 0 : 0.5);
      });
      return all ? won / all : 0;
    });
    const walk = (id: number, reach: Float64Array, equity: number[], river: number): number[] => {
      const n: PostflopNode = sol.nodes[id];
      const pot = 10;
      if (n.type === 'fold') return against(reach, () => (n.folder === t ? -n.x[t] : pot + n.x[1 - t]));
      const show = (r: number) => (i: number, j: number) => {
        const d = rank(mine[i], r) - rank(theirs[j], r);
        return d > 0 ? pot + n.x[1 - t] : d < 0 ? -n.x[t] : pot / 2;
      };
      if (n.type === 'showdown') return against(reach, show(river));
      if (n.type === 'chance' || n.type === 'runout') {
        const out = mine.map(() => 0);
        for (let c = 0; c < 52; c++) {
          if (board.includes(c)) continue;
          const left = reach.map((r, j) => (theirs[j].includes(c) ? 0 : r));
          const v = n.type === 'chance' ? walk(n.children[n.cards.indexOf(c)], left, equityOn(c), c) : against(left, show(c));
          v.forEach((x, i) => { if (!mine[i].includes(c)) out[i] += x / 44; });
        }
        return out;
      }
      if (n.type !== 'decision') throw new Error('unknown node');
      if (n.player === t) return n.actions.map((a) => walk(a.child, reach, equity, river)).reduce((x, y) => x.map((v, i) => Math.max(v, y[i])));
      const played = skewStrategy(skew[river < 0 ? 'turn' : 'river'], n.actions.map((a) => a.kind), equity, n.strategy, priceAt(10, n.x, n.player));
      return n.actions.map((a, k) => walk(a.child, reach.map((r, j) => r * played[k * reach.length + j]), equity, river)).reduce((x, y) => x.map((v, i) => v + y[i]));
    };
    return { walk, against };
  };

  it.each([0, 1] as const)('player %i: same values as a best response worked out by hand', (t) => {
    // the player's first decision: the root, or after a check
    const node = t === 0 ? 0 : (sol.nodes[0] as PostflopNode & { type: 'decision' }).actions[0].child;
    const n = sol.nodes[node] as PostflopNode & { type: 'decision' };
    expect(n.player).toBe(t);
    const reach = t === 0 ? reachAlong(sol, [0])[1] : Float64Array.from(sol.hands[0], (h) => h.weight);
    const got = s.actionEv(node, reach, { player: t === 0 ? 1 : 0, skew: MESSY });
    const { walk, against } = bestResponse(t, MESSY);
    const equity = sol.hands[1 - t].map((h) => h.equity), all = against(reach, () => 1), nh = all.length;
    let moved = 0;
    const plain = s.actionEv(node, reach);
    n.actions.forEach((a, k) => walk(a.child, reach, equity, -1).forEach((v, h) => {
      expect(got[k * nh + h]).toBeCloseTo(v / all[h], 2);
      moved = Math.max(moved, Math.abs(got[k * nh + h] - plain[k * nh + h]));
    }));
    expect(moved).toBeGreaterThan(0.5); // the flaws matter here
  }, 30_000);

  it('goes back to the solved opponent, and refuses values out of range', () => {
    const reach = Float64Array.from(sol.hands[1], (h) => h.weight), plain = s.actionEv(0, reach);
    s.actionEv(0, reach, { player: 1, skew: MESSY });
    expect(s.actionEv(0, reach)).toEqual(plain);
    expect(encodeSkew(MESSY)).toHaveLength(30);
    expect(() => s.actionEv(0, reach, { player: 1, skew: { turn: { bluff: 2 } } })).toThrow();
    for (const b of BOTS) expect(s.actionEv(0, reach, { player: 1, skew: b.post })).toHaveLength(plain.length); // every bot is in range
    expect(() => s.actionEv(0, reach, { player: 1, skew: { turn: { raise: 0.6, call: 0.6 } } })).toThrow();
  });
});
