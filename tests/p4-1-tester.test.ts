// QA P4-1 (tester): edge cases of the turn + river solver in the committed WASM build — paired / monotone turns against
// a brute-force evaluator check-down, all-in on the turn (chance node followed by showdowns), stack 0, per-street export
// with odd roots, and a disposed solve.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/lib/evaluator';
import { parseCards } from '../src/lib/cards';
import { HAND_BY_LABEL } from '../src/lib/hands';
import { classesToCombos, PostflopConfig, PostflopEngine, PostflopSolution, runSolve, solvePostflop, withStreet } from '../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));

function classes(labels: string[]): number[] {
  const r = new Array(169).fill(0);
  for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1;
  return r;
}

const cfg = (board: string, oop: string[], ip: string[], over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 10, stack: 20, board: parseCards(board), betSizes: [[0.75], [0.75]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 1, addAllin: true,
  ranges: [classesToCombos(classes(oop)), classesToCombos(classes(ip))], ...over,
});

/** OOP's share of the pot when the hand is checked down from the turn, every river equally likely per pair. */
function checkdownShare(c: PostflopConfig): number {
  const combos = (w: ArrayLike<number>) => {
    const out: [number, number][] = [];
    for (let a = 0, i = 0; a < 52; a++) for (let b = a + 1; b < 52; b++, i++) if (w[i] > 0 && !c.board.includes(a) && !c.board.includes(b)) out.push([a, b]);
    return out;
  };
  let share = 0, pairs = 0;
  for (const [a, b] of combos(c.ranges[0])) for (const [x, y] of combos(c.ranges[1])) {
    if (a === x || a === y || b === x || b === y) continue;
    let s = 0;
    for (let r = 0; r < 52; r++) {
      if (c.board.includes(r) || [a, b, x, y].includes(r)) continue;
      const s0 = evaluate([...c.board, r, a, b]), s1 = evaluate([...c.board, r, x, y]);
      s += s0 > s1 ? 1 : s0 === s1 ? 0.5 : 0;
    }
    share += s / 44;
    pairs++;
  }
  return share / pairs;
}

const chanceNodes = (sol: PostflopSolution) => sol.nodes.flatMap((n, id) => (n.type === 'chance' ? [{ n, id }] : []));

describe('P4-1 tester: turn edge boards', () => {
  // paired, monotone (flush draws complete on 9 rivers), trips on board, four to a straight
  const boards = ['Ks 8h 8d 2c', 'Ks 8s 5s 2s', 'As Ad Ah 2c', '9h 8d 7c 6s'];
  const OOP = ['AA', 'KK', 'QJs', 'T9s', 'A5s', '76s'];
  const IP = ['QQ', 'JJ', 'AKs', 'K8s', '43s', 'A2s'];

  for (const board of boards) {
    it(`${board}: check-down EV matches the TS evaluator over all 44 rivers per pair`, () => {
      const c = cfg(board, OOP, IP, { betSizes: [[], []], addAllin: false });
      const sol = solvePostflop(engine, c, { maxIterations: 1 });
      expect(sol.ev[0]).toBeCloseTo(10 * checkdownShare(c), 9);
      expect(sol.ev[0] + sol.ev[1]).toBeCloseTo(10, 9);
    });

    it(`${board}: every chance node deals the 48 unseen cards once`, () => {
      const sol = solvePostflop(engine, cfg(board, OOP, IP), { maxIterations: 20 });
      const ch = chanceNodes(sol);
      expect(ch.length).toBeGreaterThan(0);
      const b = parseCards(board);
      for (const { n } of ch) {
        if (n.type !== 'chance') continue;
        expect(n.cards).toHaveLength(48);
        expect(new Set(n.cards).size).toBe(48);
        expect(n.cards.some((c) => b.includes(c) || c < 0 || c > 51)).toBe(false);
        expect(n.children).toHaveLength(48);
      }
      expect(sol.ev[0] + sol.ev[1]).toBeCloseTo(10, 6);
    });
  }
});

describe('P4-1 tester: all-in and stack 0 on the turn', () => {
  const OOP = ['AA', 'KK', 'QJs', 'T9s', 'A5s'];
  const IP = ['QQ', 'JJ', 'AKs', 'K8s', '43s'];

  it('a called turn all-in ends in a chance node whose 48 children are all showdowns at full stacks', () => {
    const sol = solvePostflop(engine, cfg('Kh 8d 5c 2s', OOP, IP, { stack: 20 }), { maxIterations: 20 });
    const allinChance = chanceNodes(sol).filter(({ n }) => n.type === 'chance' && sol.nodes[n.children[0]].type === 'showdown');
    expect(allinChance.length).toBeGreaterThan(0);
    for (const { n } of allinChance) {
      if (n.type !== 'chance') continue;
      expect(n.x).toEqual([20, 20]);
      for (const c of n.children) expect(sol.nodes[c]).toMatchObject({ type: 'showdown', x: [20, 20] });
    }
    // a chance node never mixes showdown and decision children
    for (const { n } of chanceNodes(sol)) {
      if (n.type !== 'chance') continue;
      expect(new Set(n.children.map((c) => sol.nodes[c].type)).size).toBe(1);
    }
  });

  it('stack 0: the river is dealt straight to showdowns, nothing to bet, exploitability ~0 (not negative beyond rounding)', () => {
    const c = cfg('Kh 8d 5c 2s', OOP, IP, { stack: 0 });
    const sol = solvePostflop(engine, c, { maxIterations: 25 });
    const root = sol.nodes[0];
    expect(root.type === 'decision' && root.actions.map((a) => a.kind)).toEqual(['check']);
    for (const { n } of chanceNodes(sol)) if (n.type === 'chance') for (const ch of n.children) expect(sol.nodes[ch].type).toBe('showdown');
    expect(Math.abs(sol.exploitability)).toBeLessThan(1e-9);
    expect(sol.ev[0]).toBeCloseTo(10 * checkdownShare(c), 9);
  });
});

describe('P4-1 tester: per-street export', () => {
  const OOP = ['AA', 'KK', 'QJs', 'T9s', 'A5s', '76s'];
  const IP = ['QQ', 'JJ', 'AKs', 'K8s', '43s'];

  it('street(0) holds only turn nodes, a river street only nodes below its chance child, rows sum to 1', () => {
    const s = engine.create(cfg('Kh 8d 5c 2s', OOP, IP));
    try {
      runSolve(s, { maxIterations: 100, step: 25 });
      const sol = s.result();
      // nodes below any chance node (river nodes)
      const below = new Set<number>();
      const mark = (id: number) => {
        below.add(id);
        const n = sol.nodes[id];
        if (n.type === 'decision') n.actions.forEach((a) => mark(a.child));
      };
      for (const { n } of chanceNodes(sol)) if (n.type === 'chance') n.children.forEach(mark);
      const turn = s.street(0);
      expect(turn.size).toBeGreaterThan(0);
      for (const id of turn.keys()) expect(below.has(id)).toBe(false);
      // every turn decision node already carries its strategy, no river node does
      sol.nodes.forEach((n, id) => {
        if (n.type === 'decision') expect(n.strategy !== null).toBe(!below.has(id));
      });

      const ch = chanceNodes(sol).find(({ n }) => n.type === 'chance' && sol.nodes[n.children[0]].type === 'decision')!;
      if (ch.n.type !== 'chance') throw new Error('chance');
      const riverRoot = ch.n.children[7];
      const river = s.street(riverRoot);
      const reachable = new Set<number>();
      const walk = (id: number) => {
        const n = sol.nodes[id];
        if (n.type !== 'decision') return;
        reachable.add(id);
        n.actions.forEach((a) => walk(a.child));
      };
      walk(riverRoot);
      expect(new Set(river.keys())).toEqual(reachable);
      for (const [id, strat] of river) {
        const n = sol.nodes[id];
        if (n.type !== 'decision') throw new Error('decision');
        const nh = sol.hands[n.player].length, na = n.actions.length;
        expect(strat.length).toBe(nh * na);
        for (let h = 0; h < nh; h++) {
          let t = 0;
          for (let a = 0; a < na; a++) t += strat[a * nh + h];
          expect(t).toBeCloseTo(1, 5);
        }
      }
      // merging one river leaves the other rivers unloaded
      const full = withStreet(sol, river);
      const other = sol.nodes[ch.n.children[8]];
      expect(full.nodes[ch.n.children[8]]).toBe(other);
      expect(other.type === 'decision' && other.strategy).toBeNull();
    } finally {
      s.dispose();
    }
  });

  it('street() of a chance / showdown node is empty, out of range throws, a disposed solve throws', () => {
    const s = engine.create(cfg('Kh 8d 5c 2s', OOP, IP));
    const sol = s.result();
    const chanceId = chanceNodes(sol)[0].id;
    expect(s.street(chanceId).size).toBe(0);
    const sd = sol.nodes.findIndex((n) => n.type === 'showdown');
    expect(s.street(sd).size).toBe(0);
    expect(() => s.street(sol.nodes.length)).toThrow('Không có nút này');
    s.dispose();
    expect(() => s.street(0)).toThrow('Solve đã bị huỷ');
    expect(() => s.result()).toThrow('Solve đã bị huỷ');
  });

  it('withStreet ignores ids that are not decision nodes', () => {
    const sol = solvePostflop(engine, cfg('Kh 8d 5c 2s', OOP, IP), { maxIterations: 5 });
    const chanceId = chanceNodes(sol)[0].id;
    const out = withStreet(sol, new Map([[chanceId, new Float64Array(3)], [sol.nodes.length + 5, new Float64Array(3)]]));
    expect(out.nodes[chanceId]).toBe(sol.nodes[chanceId]);
    expect(out.nodes.length).toBe(sol.nodes.length);
  });
});

describe('P4-1 tester: invalid boards reach the engine as errors', () => {
  const r = (labels: string[]) => classesToCombos(classes(labels));
  const base = (board: number[]): PostflopConfig => ({
    pot: 10, stack: 20, board, betSizes: [[0.5], [0.5]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 1, addAllin: false,
    ranges: [r(['AA']), r(['KK'])],
  });
  it('3 or 6 cards are refused by the encoder, a repeated card by the engine', () => {
    expect(() => engine.create(base(parseCards('Kh 8d 5c')))).toThrow('Board phải có 4 lá');
    expect(() => engine.create(base(parseCards('Kh 8d 5c 2s 3s 4s')))).toThrow('Board phải có 4 lá');
    expect(() => engine.create(base([...parseCards('Kh 8d 5c'), parseCards('Kh')[0]]))).toThrow('Board phải có 4 lá');
    expect(() => engine.create(base([...parseCards('Kh 8d 5c'), 52]))).toThrow('Board phải có 4 lá');
  });
});
