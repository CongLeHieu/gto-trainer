// P4-1: turn + river solving in the committed WASM build (docs/POSTFLOP.md): chance nodes, one-street exports,
// reach through a river card, and EVs checked against the TS evaluator.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/lib/evaluator';
import { parseCards } from '../src/lib/cards';
import { HAND_BY_LABEL } from '../src/lib/hands';
import {
  actionFrequencies, classesToCombos, classMix, PostflopConfig, PostflopEngine, reachAlong, riverCardsAlong, runSolve, solvePostflop, withStreet,
} from '../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));

function classes(labels: string[]): number[] {
  const r = new Array(169).fill(0);
  for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1;
  return r;
}

const OOP = ['AA', 'KK', '88', '55', 'AKs', 'AKo', 'KQs', 'QJs', 'JTs', 'T9s', '98s', '76s', 'A5s'];
const IP = ['QQ', 'JJ', 'AKs', 'KQo', 'K8s', '87s', '65s', '43s', 'A2s'];
const TURN = 'Kh 8d 5c 2s';

const cfg = (over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 10, stack: 25, board: parseCards(TURN), betSizes: [[0.75], [0.75]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 1, addAllin: false,
  ranges: [classesToCombos(classes(OOP)), classesToCombos(classes(IP))], ...over,
});

/** OOP's showdown share over every compatible pair and river card, with the TS evaluator. */
function equity(c: PostflopConfig): number {
  const combos = (w: ArrayLike<number>) => {
    const out: [number, number, number][] = [];
    for (let a = 0, i = 0; a < 52; a++) for (let b = a + 1; b < 52; b++, i++) if (w[i] > 0 && !c.board.includes(a) && !c.board.includes(b)) out.push([a, b, w[i]]);
    return out;
  };
  let share = 0, pairs = 0;
  for (const [a, b, w0] of combos(c.ranges[0])) for (const [x, y, w1] of combos(c.ranges[1])) {
    if (a === x || a === y || b === x || b === y) continue;
    for (let r = 0; r < 52; r++) {
      if (c.board.includes(r) || [a, b, x, y].includes(r)) continue;
      const s0 = evaluate([...c.board, r, a, b]), s1 = evaluate([...c.board, r, x, y]);
      share += (w0 * w1 * (s0 > s1 ? 1 : s0 === s1 ? 0.5 : 0)) / 44;
    }
    pairs += w0 * w1;
  }
  return share / pairs;
}

describe('postflop turn + river', () => {
  it('checked down (no sizes) or all-in on the turn, OOP gets its equity of the pot', () => {
    const eq = equity(cfg());
    for (const stack of [0, 25]) {
      const sol = solvePostflop(engine, cfg({ stack, betSizes: [[], []] }), { maxIterations: 1 });
      expect(sol.ev[0]).toBeCloseTo(10 * eq, 9);
      expect(sol.exploitability).toBeCloseTo(0, 9);
    }
  });

  it('converges, loads river streets one at a time, and removes the river card from both ranges', () => {
    const s = engine.create(cfg());
    try {
      runSolve(s, { maxIterations: 300, targetExploitability: 0.3, step: 25 });
      const sol = s.result();
      expect(sol.exploitability).toBeLessThan(0.3);
      expect(sol.ev[0] + sol.ev[1]).toBeCloseTo(10, 6);
      // check, check -> river: 48 cards, each a river tree whose strategies are not loaded yet
      const root = sol.nodes[0];
      if (root.type !== 'decision' || !root.strategy) throw new Error('root street');
      const ipNode = root.actions[0].child;
      const ip = sol.nodes[ipNode];
      if (ip.type !== 'decision') throw new Error('ip');
      const chanceId = ip.actions[0].child;
      const chance = sol.nodes[chanceId];
      if (chance.type !== 'chance') throw new Error('chance');
      expect(chance.cards).toHaveLength(48);
      const k = chance.cards.indexOf(parseCards('Ah')[0]);
      const riverRoot = chance.children[k];
      expect(sol.nodes[riverRoot]).toMatchObject({ type: 'decision', player: 0, strategy: null });
      expect(() => reachAlong(sol, [0, ipNode, chanceId, riverRoot, (sol.nodes[riverRoot] as { actions: { child: number }[] }).actions[0].child])).toThrow();
      const full = withStreet(sol, s.street(riverRoot));
      const path = [0, ipNode, chanceId, riverRoot];
      expect(riverCardsAlong(full, path)).toEqual(parseCards('Ah'));
      const [r0, r1] = reachAlong(full, path);
      for (const [p, r] of [[0, r0], [1, r1]] as const) {
        full.hands[p].forEach((h, i) => {
          if (h.cards.includes(parseCards('Ah')[0])) expect(r[i]).toBe(0);
        });
      }
      // AA keeps 3 of its 6 combos on the Ah river (before OOP's turn check frequency)
      const mix = classMix(full, riverRoot, r0);
      const aa = full.hands[0].filter((h) => h.cards.every((c) => c >> 2 === 12));
      expect(aa).toHaveLength(6);
      expect(mix[HAND_BY_LABEL.get('AA')!.index].weight).toBeLessThanOrEqual(3 + 1e-9);
      expect(mix[HAND_BY_LABEL.get('AA')!.index].weight).toBeGreaterThan(0);
      const f = actionFrequencies(full, riverRoot, r0);
      expect(f.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
      // the river street holds only river nodes: the turn root is still the turn's strategy
      expect(full.nodes[0]).toBe(sol.nodes[0]);
    } finally {
      s.dispose();
    }
  });

  it('a river spot (5 cards) has no chance node', () => {
    const sol = solvePostflop(engine, cfg({ board: parseCards(`${TURN} 7h`) }), { maxIterations: 50 });
    expect(sol.nodes.some((n) => n.type === 'chance')).toBe(false);
    expect(sol.nodes.every((n) => n.type !== 'decision' || n.strategy)).toBe(true);
  });
});
