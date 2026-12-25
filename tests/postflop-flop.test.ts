// P4-2: flop + turn + river solving in the committed WASM build (docs/POSTFLOP.md): two card levels loaded street by
// street, suit isomorphism, per-street sizes, the donk option, and EVs checked against the TS evaluator.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/lib/evaluator';
import { makeCard, parseCards, suitOf } from '../src/lib/cards';
import { HAND_BY_LABEL, parseRange } from '../src/lib/hands';
import {
  cardsAlong, classesToCombos, comboIndex, PostflopConfig, PostflopEngine, PostflopNode, PostflopSolution, reachAlong, runSolve, solvePostflop, streetStart, withStreet,
} from '../src/lib/postflop/postflop';
import { endNote } from '../src/lib/postflop/labels';
import { PRESETS } from '../src/components/PostflopLab';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));

function classes(labels: string[]): number[] {
  const r = new Array(169).fill(0);
  for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1;
  return r;
}

const cfg = (over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 6, stack: 30, board: parseCards('Ks 8s 5d'), betSizes: [[0.66], [0.66]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 0, addAllin: false, donk: false,
  ranges: [classesToCombos(classes(['88', 'KTs', 'QJs', '76s'])), classesToCombos(classes(['AA', 'KQs', 'T9s', 'A5s']))], ...over,
});

type Decision = PostflopNode & { type: 'decision' };
const decision = (sol: PostflopSolution, id: number) => {
  const n = sol.nodes[id];
  if (n?.type !== 'decision') throw new Error(`node ${id}: ${n?.type}`);
  return n as Decision;
};
const kinds = (n: Decision) => n.actions.map((a) => a.kind);

/** OOP's showdown share over every compatible pair and runout, with the TS evaluator. */
function equity(c: PostflopConfig): number {
  const free = Array.from({ length: 52 }, (_, x) => x).filter((x) => !c.board.includes(x));
  const combos = (w: ArrayLike<number>) => {
    const out: [number, number][] = [];
    for (let a = 0, i = 0; a < 52; a++) for (let b = a + 1; b < 52; b++, i++) if (w[i] > 0 && free.includes(a) && free.includes(b)) out.push([a, b]);
    return out;
  };
  let share = 0, pairs = 0;
  for (const [a, b] of combos(c.ranges[0])) for (const [x, y] of combos(c.ranges[1])) {
    if (a === x || a === y || b === x || b === y) continue;
    const deck = free.filter((k) => ![a, b, x, y].includes(k));
    for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) {
      const s0 = evaluate([...c.board, deck[i], deck[j], a, b]), s1 = evaluate([...c.board, deck[i], deck[j], x, y]);
      share += (s0 > s1 ? 1 : s0 === s1 ? 0.5 : 0) / 990;
    }
    pairs++;
  }
  return share / pairs;
}

describe('postflop flop + turn + river', () => {
  it('checked down or all-in on the flop, OOP gets its equity of the pot', () => {
    const ranges: PostflopConfig['ranges'] = [classesToCombos(classes(['88', 'QJs'])), classesToCombos(classes(['AA', 'KQs']))];
    const eq = equity(cfg({ ranges }));
    for (const stack of [0, 30]) {
      const sol = solvePostflop(engine, cfg({ ranges, stack, betSizes: [[], []] }), { maxIterations: 1 });
      expect(sol.ev[0]).toBeCloseTo(6 * eq, 5);
      expect(sol.exploitability).toBeCloseTo(0, 5);
    }
  });

  it('converges and loads turn and river streets one at a time', () => {
    const s = engine.create(cfg());
    try {
      runSolve(s, { maxIterations: 200, targetExploitability: 0.5, step: 10 });
      let sol = s.result();
      expect(sol.exploitability).toBeLessThan(0.5);
      expect(sol.ev[0] + sol.ev[1]).toBeCloseTo(6, 4);
      expect(Object.keys(sol.nodes).length).toBeLessThan(20); // the flop only
      expect(sol.nodeCount).toBeGreaterThan(10_000);

      // check, bet 66%, call -> turn -> check, check -> river
      const ip = decision(sol, 0).actions[0].child;
      const facing = decision(sol, ip).actions[1].child;
      const turnChance = decision(sol, facing).actions[1].child;
      const deal = (id: number) => { const n = sol.nodes[id]; if (n?.type !== 'chance') throw new Error('chance'); return n; };
      expect(deal(turnChance).cards).toHaveLength(49);
      const turnRoot = deal(turnChance).children[deal(turnChance).cards.indexOf(parseCards('2c')[0])];
      expect(sol.nodes[turnRoot]).toBeUndefined();
      sol = withStreet(sol, s.street(turnRoot));
      const turnIp = decision(sol, turnRoot).actions[0].child;
      const riverChance = decision(sol, turnIp).actions[0].child;
      expect(deal(riverChance).cards).toHaveLength(48);
      const riverRoot = deal(riverChance).children[deal(riverChance).cards.indexOf(parseCards('As')[0])];
      sol = withStreet(sol, s.street(riverRoot));

      const path = [0, ip, facing, turnChance, turnRoot, turnIp, riverChance, riverRoot];
      expect(cardsAlong(sol, path)).toEqual(parseCards('2c As'));
      expect(streetStart(sol, path)[0]).toBeCloseTo(0.66 * 6, 9);
      // the As and 2c are out of both ranges on that river, other hands are not
      reachAlong(sol, path).forEach((reach, p) => {
        const dead = sol.hands[p].map((h) => h.cards.some((c) => parseCards('2c As').includes(c)));
        dead.forEach((d, i) => { if (d) expect(reach[i]).toBe(0); });
        expect(reach.some((r) => r > 0)).toBe(true);
      });
    } finally {
      s.dispose();
    }
  });

  it('cards that differ by a suit symmetry share a subtree, solved for the first of them', () => {
    const sol = solvePostflop(engine, cfg(), { maxIterations: 1 });
    const chance = sol.nodes.find((n) => n?.type === 'chance');
    if (chance?.type !== 'chance') throw new Error('chance');
    // two-tone Ks 8s 5d: clubs and hearts are interchangeable, spades and diamonds are not
    const child = (rank: number, suit: number) => chance.children[chance.cards.indexOf(makeCard(rank, suit))];
    const [c, d, h, sp] = parseCards('2c 2d 2h 2s').map(suitOf);
    for (const r of [0, 5, 10]) {
      expect(child(r, h)).toBe(child(r, c));
      expect(new Set([child(r, c), child(r, d), child(r, sp)]).size).toBe(3);
    }
    expect(new Set(chance.children).size).toBe(49 - 13);
    // a suit-dependent range breaks the symmetry
    const uneven = Float64Array.from(cfg().ranges[0] as Float64Array);
    const club = sol.hands[0].find((x) => x.cards.every((k) => suitOf(k) === c))!;
    uneven[comboIndex(...club.cards)] = 0.5;
    const other = solvePostflop(engine, cfg({ ranges: [uneven, cfg().ranges[1]] }), { maxIterations: 1 }).nodes.find((n) => n?.type === 'chance');
    expect(other?.type === 'chance' && new Set(other.children).size).toBe(49);
  });

  it('per-street sizes and the donk option shape the tree', () => {
    const s = engine.create(cfg({ streets: { flop: { betSizes: [[0.5], [0.33, 0.75]], raiseSizes: [[1], [1]], maxRaises: 1 } } }));
    try {
      let sol = s.result();
      expect(kinds(decision(sol, 0))).toEqual(['check']); // no donk into the preflop raiser
      const ip = decision(sol, decision(sol, 0).actions[0].child);
      expect(kinds(ip)).toEqual(['check', 'bet', 'bet']);
      expect(ip.actions[2].to).toBeCloseTo(0.75 * 6, 9);
      const facing = decision(sol, ip.actions[1].child);
      expect(kinds(facing)).toEqual(['fold', 'call', 'raise']);
      const turnAfter = (chanceId: number) => {
        const n = sol.nodes[chanceId];
        if (n?.type !== 'chance') throw new Error('chance');
        sol = withStreet(sol, s.street(n.children[0]));
        return decision(sol, n.children[0]);
      };
      expect(kinds(turnAfter(ip.actions[0].child))).toEqual(['check', 'bet']); // checked through: a probe is allowed
      const afterCall = turnAfter(facing.actions[1].child);
      expect(kinds(afterCall)).toEqual(['check']);
      // the turn uses the later sizes: one bet, no raise
      const turnIp = decision(sol, afterCall.actions[0].child);
      expect(kinds(turnIp)).toEqual(['check', 'bet']);
      expect(kinds(decision(sol, turnIp.actions[1].child))).toEqual(['fold', 'call']);
    } finally {
      s.dispose();
    }
  });

  it('end notes name the cards still to come', () => {
    const sol = solvePostflop(engine, cfg({ stack: 4, donk: true, addAllin: true }), { maxIterations: 1 });
    const jam = decision(sol, 0).actions.at(-1)!;
    expect(jam.kind).toBe('allin');
    expect(endNote(sol, decision(sol, jam.child).actions[1], 'flop')).toBe('all-in, chia nốt turn và river');
  });

  it("the lab's flop sample fits under the size cap", () => {
    const p = PRESETS.flop;
    const sizes = (x: string) => x.split(/[,\s]+/).filter(Boolean).map((v) => Number(v) / 100);
    const raiseSizes: [number[], number[]] = [sizes(p.raises), sizes(p.raises)];
    const s = engine.create({
      pot: Number(p.pot), stack: Number(p.stack), board: parseCards(p.board), allinThreshold: 0.1, addAllin: p.addAllin, donk: p.donk,
      betSizes: [sizes(p.laterOopBets), sizes(p.laterIpBets)], raiseSizes, maxRaises: Number(p.laterMaxRaises),
      streets: { flop: { betSizes: [sizes(p.oopBets), sizes(p.ipBets)], raiseSizes, maxRaises: Number(p.maxRaises) } },
      ranges: [classesToCombos(parseRange(p.oop)), classesToCombos(parseRange(p.ip))],
    });
    expect(s.entries()).toBeGreaterThan(10e6);
    expect(s.entries()).toBeLessThan(100e6);
    s.dispose();
  });
});
