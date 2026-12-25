// What play against a bot needs from the solvers (docs/BOTS.md "Needs first"): the EV of every action at a node, a real
// board read in its own suits, and starting ranges taken from the preflop solution.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { classOf, HAND_BY_LABEL, parseRange, rangeWeight } from '../src/lib/hands';
import { CalledPot, calledPotChips, PreflopGame, terminalStacks } from '../src/lib/preflop';
import { preflopGridUrl, preflopService } from '../src/lib/preflopService';
import {
  cardsAlong, classActionEv, classesToCombos, comboIndex, dealCard, handIndex, mapCard, PostflopConfig, PostflopEngine, PostflopNode, PostflopSolution, PostflopSolve,
  reachAlong, SAME_SUITS, suitsAlong, withStreet,
} from '../src/lib/postflop/postflop';
import { MIN_RANGE_WEIGHT, preflopSpot, preflopSpotForm, RARE_SHARE } from '../src/lib/postflop/preflopSpot';
import { spotConfig } from '../src/lib/postflop/spot';
import { m } from './helpers';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
const range = (s: string) => classesToCombos(parseRange(s));
const cfg = (board: string, over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 6, stack: 20, board: parseCards(board), betSizes: [[0.66], [0.66]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 0, addAllin: false,
  ranges: [range('88, KTs, QJs, 76s, A5s'), range('AA, KQs, T9s, 65s, QQ')], ...over,
});
type Of<T extends PostflopNode['type']> = PostflopNode & { type: T };
function at<T extends PostflopNode['type']>(sol: PostflopSolution, id: number, type: T): Of<T> {
  const n = sol.nodes[id];
  if (n?.type !== type) throw new Error(`node ${id}: ${n?.type}`);
  return n as Of<T>;
}

/** Checks both players down from the street at the end of `path` and deals `card` (a real card). */
function checkDown(s: PostflopSolve, sol: PostflopSolution, path: number[], dealt: number[], card: number) {
  const ip = at(sol, path[path.length - 1], 'decision').actions[0].child;
  const chance = at(sol, ip, 'decision').actions[0].child;
  const next = dealCard(at(sol, chance, 'chance'), suitsAlong(sol, path, dealt), card)!;
  return { sol: withStreet(sol, s.street(next.child)), path: [...path, ip, chance, next.child], dealt: [...dealt, card] };
}

describe('EV of every action', () => {
  it('fold is 0, a losing call costs the call, the nuts win pot + bet', () => {
    const s = engine.create(cfg('Kh 8d 5c 2s 3d'));
    try {
      s.run(200);
      const sol = s.result();
      const ip = at(sol, 0, 'decision').actions[0].child;
      const facing = at(sol, ip, 'decision').actions[1].child;
      const path = [0, ip, facing];
      const reach = reachAlong(sol, path);
      const ev = s.actionEv(facing, reach[1]);
      const n = sol.hands[0].length;
      expect(ev.length).toBe(2 * n);
      const bet = 0.66 * 6;
      const set = handIndex(sol, 0, parseCards('8h 8c') as [number, number]);
      const air = handIndex(sol, 0, parseCards('7h 6h') as [number, number]);
      for (let h = 0; h < n; h++) expect(ev[h]).toBeCloseTo(0, 5);
      expect(ev[n + set]).toBeCloseTo(6 + bet, 3);
      expect(ev[n + air]).toBeLessThan(0);
      expect(ev[n + air]).toBeGreaterThanOrEqual(-bet - 1e-3);
      const cls = HAND_BY_LABEL.get('88')!.index;
      expect(classActionEv(sol, facing, reach[0], ev, cls)![1]).toBeCloseTo(6 + bet, 3);
      expect(classActionEv(sol, facing, reach[0], ev, HAND_BY_LABEL.get('72o')!.index)).toBeNull();
    } finally {
      s.dispose();
    }
  });

  it('the actions a hand mixes are worth about the same, and none beats the best', () => {
    const s = engine.create(cfg('Kh 8d 5c 2s 3d', { maxRaises: 1, addAllin: true }));
    try {
      s.run(1500);
      const sol = s.result();
      const root = at(sol, 0, 'decision'), n = sol.hands[0].length, na = root.actions.length;
      const ev = s.actionEv(0, reachAlong(sol, [0])[1]);
      let mixed = 0;
      for (let h = 0; h < n; h++) {
        const best = Math.max(...Array.from({ length: na }, (_, a) => ev[a * n + h]));
        for (let a = 0; a < na; a++) if (root.strategy[a * n + h] > 0.1 && root.strategy[a * n + h] < 0.9) {
          mixed++;
          expect(best - ev[a * n + h]).toBeLessThan(0.05);
        }
        // on the first street this is the EV of the hand reported with the solution
        expect(best).toBeCloseTo(sol.hands[0][h].ev, 1);
      }
      expect(mixed).toBeGreaterThan(0);
    } finally {
      s.dispose();
    }
  });

  it('refuses a node or reach that does not fit', () => {
    const s = engine.create(cfg('Kh 8d 5c 2s 3d'));
    s.run(1);
    const sol = s.result();
    const reach = reachAlong(sol, [0])[1];
    expect(() => s.actionEv(sol.nodeCount + 5, reach)).toThrow('EV');
    expect(() => s.actionEv(0, reach.slice(1))).toThrow('EV');
    s.dispose();
    expect(() => s.actionEv(0, reach)).toThrow();
  });
});

describe('a real board in its own suits', () => {
  it('two cards deep, the map takes the real board to the solved one', () => {
    const s = engine.create(cfg('Kh 8h 5h')); // clubs, diamonds and spades are interchangeable
    try {
      s.run(2);
      const first = s.result();
      for (const [turn, river] of ['2s 3d', '2d 3s', '2c 2s', '2h 9s', 'Ts 9s'].map((x) => parseCards(x))) {
        const t = checkDown(s, first, [0], [], turn);
        const r = checkDown(s, t.sol, t.path, t.dealt, river);
        const map = suitsAlong(r.sol, r.path, r.dealt);
        expect([...map].sort()).toEqual([0, 1, 2, 3]);
        expect(r.dealt.map((c) => mapCard(map, c))).toEqual(cardsAlong(r.sol, r.path));
        expect(map[2]).toBe(2); // hearts stay hearts
        expect(dealCard(at(r.sol, r.path[r.path.length - 2], 'chance'), suitsAlong(t.sol, t.path, t.dealt), turn)).toBeNull(); // dealt already
        // the real hands that hold a dealt card are the ones without reach
        const reach = reachAlong(r.sol, r.path)[1];
        for (const { cards } of r.sol.hands[1]) {
          const h = handIndex(r.sol, 1, cards, map);
          expect(h).toBeGreaterThanOrEqual(0); // a symmetric range
          if (cards.some((c) => r.dealt.includes(c))) expect(reach[h]).toBe(0);
        }
      }
      expect(handIndex(first, 0, parseCards('Ac Ad') as [number, number], SAME_SUITS)).toBe(-1);
    } finally {
      s.dispose();
    }
  });

  it('an equivalent card plays as the same card solved on its own', () => {
    // Kh 8h 5c 2h: diamonds and spades are interchangeable; a hair of weight on one combo makes the solver build both
    const even = cfg('Kh 8h 5c 2h');
    const uneven = Float64Array.from(even.ranges[0] as Float64Array);
    uneven[comboIndex(...(parseCards('Qs Js') as [number, number]))] = 1 - 1e-9;
    const [a, b] = [even, { ...even, ranges: [uneven, even.ranges[1]] as PostflopConfig['ranges'] }].map((c) => engine.create(c));
    try {
      a.run(4); // a few iterations: regret matching then amplifies f32 rounding, and the two paths part (same equilibrium)
      b.run(4);
      const card = parseCards('9s')[0];
      const [x, y] = [a, b].map((s) => checkDown(s, s.result(), [0], [], card));
      const map = suitsAlong(x.sol, x.path, x.dealt);
      expect(map).not.toEqual(SAME_SUITS);
      expect(suitsAlong(y.sol, y.path, y.dealt)).toEqual(SAME_SUITS);
      const [nx, ny] = [x, y].map((v) => at(v.sol, v.path[v.path.length - 1], 'decision'));
      const n = x.sol.hands[0].length;
      const evX = a.actionEv(x.path[x.path.length - 1], reachAlong(x.sol, x.path)[1]);
      const evY = b.actionEv(y.path[y.path.length - 1], reachAlong(y.sol, y.path)[1]);
      let suited = 0, unmapped = 0;
      y.sol.hands[0].forEach(({ cards }, h) => {
        if (cards.includes(card)) return;
        const i = handIndex(x.sol, 0, cards, map);
        if (i !== h) suited++;
        for (let k = 0; k < nx.actions.length; k++) {
          expect(nx.strategy[k * n + i]).toBeCloseTo(ny.strategy[k * n + h], 5);
          expect(evX[k * n + i]).toBeCloseTo(evY[k * n + h], 4);
          if (Math.abs(evX[k * n + h] - evY[k * n + h]) > 0.01) unmapped++;
        }
      });
      expect(suited).toBeGreaterThan(0);
      expect(unmapped).toBeGreaterThan(0); // read without the map, some hands get another hand's value
    } finally {
      a.dispose();
      b.dispose();
    }
  });
});

describe('ranges from the preflop solution', () => {
  const service = preflopService({
    m, saveData: () => true,
    fetchFile: async (name) => JSON.parse(readFileSync(new URL(`../public${preflopGridUrl('/', name)}`, import.meta.url), 'utf8')),
  });
  const game = (n: number, stackBb: number): PreflopGame => ({ n, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2.2 });
  const BTN = 6, SB = 7, BB = 8;
  const at169 = (label: string) => HAND_BY_LABEL.get(label)!.index;

  it('single-raised, 3-bet and 4-bet pots take the product of the frequencies on the line', async () => {
    const g = game(9, 60), res = await service.get(g, BTN);
    const f = (node: { actions: string[]; freq: ArrayLike<number>[] } | null, a: string) => node!.freq[node!.actions.indexOf(a)];
    const open = res.raiseReach[BB]!, bb = res.vsRaise[BB], btn = res.vs3bet[BB], bb2 = res.vs4betRaise[BB];
    const lines: [CalledPot, (h: number) => number, (h: number) => number, boolean][] = [
      ['srp', (h) => f(bb, 'call')[h], (h) => open[h], false],
      ['threeBetPot', (h) => f(bb, 'raise')[h], (h) => open[h] * f(btn, 'call')[h], true],
      ['fourBetPot', (h) => f(bb, 'raise')[h] * f(bb2, 'call')[h], (h) => open[h] * f(btn, 'raise')[h], false],
    ];
    for (const [pot, oop, ip, oopRaised] of lines) {
      const s = preflopSpot(g, res, BB, pot)!;
      expect(s.seats).toEqual([BB, BTN]); // the BB is out of position
      expect(s.oopRaised).toBe(oopRaised);
      [oop, ip].forEach((want, p) => expect(s.shares[p]).toBeCloseTo(rangeWeight(Array.from({ length: 169 }, (_, h) => want(h))), 9));
      [oop, ip].forEach((want, p) => {
        const w = Array.from({ length: 169 }, (_, h) => want(h)), top = Math.max(...w);
        s.ranges[p].forEach((x, h) => expect(x).toBeCloseTo(w[h] / top < MIN_RANGE_WEIGHT ? 0 : w[h] / top, 9));
        expect(Math.max(...s.ranges[p])).toBe(1);
      });
    }
    // a line the solution almost never plays shows by its share, not by its scaled range (QA P4-3 P-2)
    expect(preflopSpot(g, res, BB, 'fourBetPot')!.shares[1]).toBeLessThan(RARE_SHARE);
    expect(Math.min(...preflopSpot(g, res, BB, 'srp')!.shares)).toBeGreaterThan(0.1);
    // the BB 3-bets AA rather than flat it, and never defends 72o
    expect(preflopSpot(g, res, BB, 'threeBetPot')!.ranges[0][at169('AA')]).toBeGreaterThan(0.5);
    expect(preflopSpot(g, res, BB, 'srp')!.ranges[0][at169('72o')]).toBe(0);
  });

  it('pot and stack: blinds and ante are counted once, the BB pays the ante from its stack', async () => {
    const g = game(9, 30);
    expect(calledPotChips(g, BTN, BB, 'srp')!.pot).toBeCloseTo(2.2 * 2 + 0.5 + 1, 9);
    expect(calledPotChips(g, BTN, BB, 'srp')!.behind).toBeCloseTo(30 - 1 - 2.2, 9);
    expect(calledPotChips(g, SB, BB, 'srp')!.pot).toBeCloseTo(3.2 * 2 + 1, 9); // the SB opens 1 bb bigger
    // no chip appears or disappears: both stacks, the pot and the folded seats add up to the table's chips
    for (const [k, j, t] of [[BTN, BB, 'srp'], [4, BTN, 'threeBetPot']] as const) {
      const c = calledPotChips(game(9, 60), k, j, t)!;
      const won = terminalStacks({ ...game(9, 60), realization: { commitSpr: 0 } }, k, j, t, 1);
      const lost = terminalStacks({ ...game(9, 60), realization: { commitSpr: 0 } }, k, j, t, 0);
      expect(won[k] - lost[k]).toBeCloseTo(c.pot, 9);
      expect(Math.min(lost[k], won[j])).toBeCloseTo(c.behind, 9);
    }
  });

  it('no such pot: a cold call, a 3-bet that is all-in at this stack, a seat before the opener', async () => {
    expect(calledPotChips(game(9, 60), 5, BTN, 'srp')).toBeNull();
    expect(calledPotChips(game(9, 60), BTN, 5, 'threeBetPot')).toBeNull();
    const g = game(9, 15);
    expect(calledPotChips(g, BTN, BB, 'threeBetPot')).toBeNull();
    expect(preflopSpot(g, await service.get(g, BTN), BB, 'threeBetPot')).toBeNull();
  });

  it('the SB opener is out of position and may bet the flop; heads-up it is in position', async () => {
    const s = preflopSpot(game(9, 30), await service.get(game(9, 30), SB), BB, 'srp')!;
    expect([s.seats, s.oopRaised]).toEqual([[SB, BB], true]);
    const hu = preflopSpot(game(2, 30), await service.get(game(2, 30), 0), 1, 'srp')!;
    expect([hu.seats, hu.oopRaised]).toEqual([[1, 0], false]);

    // through the lab's form: same ranges, pot and stack; OOP can open the flop although donk bets are off
    const c = spotConfig(preflopSpotForm(s, 'Ks 8h 5d'));
    expect([c.pot, c.donk, c.oopRaised]).toEqual([s.pot, false, true]);
    expect(c.stack).toBeCloseTo(s.stack, 3);
    s.ranges.forEach((r, p) => {
      for (const label of ['AA', 'K9s', 'QJo', '54s', '72o']) {
        const [a, b] = HAND_BY_LABEL.get(label)!.combos[0];
        expect(c.ranges[p][comboIndex(a, b)]).toBeCloseTo(r[classOf(a, b)], 1.9);
      }
    });
    const solve = engine.create({ ...c, ranges: [range('AA, 76s'), range('KK, QJs')] });
    const sol = solve.result();
    solve.dispose();
    expect(at(sol, 0, 'decision').actions.map((x) => x.kind)).toEqual(['check', 'bet']);
  });

  it('a 6-max answer served from the 9-max ring keeps the seats aligned', async () => {
    const nine = await service.get(game(9, 30), BTN), six = await service.get(game(6, 30), BTN - 3);
    expect(six.raiseReach).toHaveLength(6);
    expect(six.raiseReach[5]).toEqual(nine.raiseReach[BB]);
  });
});
