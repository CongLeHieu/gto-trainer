// P4-2 tester: flop solver edge cases in the committed WASM: paired / monotone / trips flops, 1-combo and overlapping
// ranges, tiny stacks, per-street sizes, donk after a check-raise, the size cap.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/lib/evaluator';
import { parseCards } from '../src/lib/cards';
import { parseRange } from '../src/lib/hands';
import {
  classesToCombos, comboIndex, NUM_COMBOS, PostflopConfig, PostflopEngine, PostflopNode, PostflopSolution, solvePostflop, StreetSizes, withStreet,
} from '../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));

const range = (s: string) => classesToCombos(parseRange(s));
const combos = (...cs: string[]) => {
  const w = new Float64Array(NUM_COMBOS);
  for (const c of cs) { const [a, b] = parseCards(c); w[comboIndex(a, b)] = 1; }
  return w;
};
const sizes = (bets: number[], maxRaises = 0): StreetSizes => ({ betSizes: [bets, bets], raiseSizes: [[1], [1]], maxRaises });
const cfg = (board: string, oop: Float64Array, ip: Float64Array, over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 6, stack: 12, board: parseCards(board), ...sizes([0.75]), allinThreshold: 0.1, addAllin: false, donk: true, ranges: [oop, ip], ...over,
});
const FLOPS = { paired: '8s 8h 3d', monotone: 'Ks 8s 5s', trips: '7s 7h 7d', pairedTwoTone: 'Ks Kh 5s' };

type Decision = PostflopNode & { type: 'decision' };
const decision = (sol: PostflopSolution, id: number): Decision => {
  const n = sol.nodes[id];
  if (n?.type !== 'decision') throw new Error(`node ${id}: ${n?.type}`);
  return n;
};
const child = (sol: PostflopSolution, id: number, kind: string) => decision(sol, id).actions.find((a) => a.kind === kind)!.child;
const chanceOf = (sol: PostflopSolution, id: number) => {
  const n = sol.nodes[id];
  if (n?.type !== 'chance') throw new Error(`node ${id}: ${n?.type}`);
  return n;
};

/** Compatible (OOP, IP) combo pairs that avoid `dead`. */
function pairsOf(c: PostflopConfig, dead: number[]) {
  const list = (w: ArrayLike<number>) => {
    const out: [number, number, number][] = [];
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) { const x = w[comboIndex(a, b)]; if (x > 0 && !dead.includes(a) && !dead.includes(b)) out.push([a, b, x]); }
    return out;
  };
  const out: { o: [number, number]; i: [number, number]; w: number }[] = [];
  for (const [a, b, w0] of list(c.ranges[0])) for (const [x, y, w1] of list(c.ranges[1])) if (a !== x && a !== y && b !== x && b !== y) out.push({ o: [a, b], i: [x, y], w: w0 * w1 });
  return out;
}
/** OOP's equity over every runout, TS evaluator. */
function equity(c: PostflopConfig): number {
  let share = 0, total = 0;
  for (const { o, i, w } of pairsOf(c, c.board)) {
    const deck = Array.from({ length: 52 }, (_, k) => k).filter((k) => ![...c.board, ...o, ...i].includes(k));
    for (let a = 0; a < deck.length; a++) for (let b = a + 1; b < deck.length; b++) {
      const s0 = evaluate([...c.board, deck[a], deck[b], ...o]), s1 = evaluate([...c.board, deck[a], deck[b], ...i]);
      share += w * (s0 > s1 ? 1 : s0 === s1 ? 0.5 : 0);
      total += w;
    }
  }
  return share / total;
}
const allFinite = (sol: PostflopSolution) => {
  for (const p of [0, 1] as const) for (const h of sol.hands[p]) expect(Number.isFinite(h.ev) && Number.isFinite(h.equity)).toBe(true);
  for (const n of sol.nodes) if (n?.type === 'decision') {
    const nh = sol.hands[n.player].length;
    for (let h = 0; h < nh; h++) {
      let t = 0;
      for (let a = 0; a < n.actions.length; a++) t += n.strategy[a * nh + h];
      expect(t).toBeCloseTo(1, 6);
    }
  }
};

describe('P4-2 board textures', () => {
  it.each(Object.entries(FLOPS))('%s flop: checked down, EV = pot x equity by the TS evaluator', (_, board) => {
    const c = cfg(board, range('99, 87s, A5s'), range('TT, KQs, 76s'), { betSizes: [[], []] });
    const sol = solvePostflop(engine, c, { maxIterations: 1 });
    expect(sol.ev[0]).toBeCloseTo(6 * equity(c), 4);
    expect(sol.exploitability).toBeCloseTo(0, 4);
    allFinite(sol);
  });

  it.each(Object.entries(FLOPS))('%s flop: solving with suit symmetry = solving with it broken by a 1e-9 weight', (_, board) => {
    const c = cfg(board, range('99, A5s'), range('TT, 76s'));
    const broken = Float64Array.from(c.ranges[0] as Float64Array), one = Float64Array.from(c.ranges[1] as Float64Array);
    // different tiny changes on several combos leave no suit permutation
    let k = 0;
    for (const w of [broken, one]) for (let i = 0; i < NUM_COMBOS; i++) if (w[i] > 0) w[i] = 1 - 1e-9 * ++k;
    const run = (ranges: PostflopConfig['ranges']) => { const s = engine.create({ ...c, ranges }); try { s.run(160); return { r: s.result(), n: s.entries() }; } finally { s.dispose(); } };
    const a = run(c.ranges), b = run([broken, one]);
    expect(a.n).toBeLessThan(b.n);
    // near convergence only: on the way there i16 rounding alone moves the exploitability (monotone, 40 iterations: 0.15 / 0.36 %)
    expect(a.r.ev[0]).toBeCloseTo(b.r.ev[0], 2);
    expect(Math.abs(a.r.exploitability - b.r.exploitability)).toBeLessThan(0.05);
  });

  it.each(['8s 8h 3d', 'Ks 8s 5s'])('%s: no flop betting = the 49 separate turn games, weighted by their deals', (board) => {
    const c = cfg(board, range('99, 87s, A5s'), range('TT, KQs'), { streets: { flop: sizes([]) } });
    const flop = solvePostflop(engine, c, { maxIterations: 200, targetExploitability: 0.1, step: 10 });
    const all = pairsOf(c, c.board).length;
    let ev = 0, expl = 0;
    for (let t = 0; t < 52; t++) {
      if (c.board.includes(t)) continue;
      const n = pairsOf(c, [...c.board, t]).length;
      if (!n) continue;
      const turn = solvePostflop(engine, { ...c, board: [...c.board, t], streets: {} }, { maxIterations: 400, targetExploitability: 0.1, step: 25 });
      ev += (turn.ev[0] * n) / (45 * all);
      expl += (turn.exploitability * n) / (45 * all);
    }
    // both sides are epsilon-equilibria of the same game: |difference| <= the sum of their gaps (each at most 2 x expl)
    expect(Math.abs(flop.ev[0] - ev)).toBeLessThan((2 * 6 * (flop.exploitability + expl)) / 100 + 1e-3);
  });
});

describe('P4-2 ranges', () => {
  it('one combo each: a drawing-dead hand never gets paid and the EVs sum to the pot', () => {
    const c = cfg('7s 7h 7d', combos('7c As'), combos('Kd Kc'), { addAllin: true });
    const sol = solvePostflop(engine, c, { maxIterations: 300, targetExploitability: 0.05, step: 10 });
    expect(sol.hands.map((h) => h.length)).toEqual([1, 1]);
    expect(sol.ev[0]).toBeCloseTo(6, 1);
    expect(sol.ev[0] + sol.ev[1]).toBeCloseTo(6, 3);
    allFinite(sol);
  });

  it('a combo that shares a card with every opponent combo does not poison the solution', () => {
    // AsAh cannot face either IP combo; the rest of the game is QcQd against both
    const ip = combos('As Kd', 'Ah Kc');
    const c = cfg('8s 8h 3d', combos('As Ah', 'Qc Qd'), ip);
    const sol = solvePostflop(engine, c, { maxIterations: 100, targetExploitability: 0.1, step: 10 });
    allFinite(sol);
    const alone = solvePostflop(engine, { ...c, ranges: [combos('Qc Qd'), ip] }, { maxIterations: 100, targetExploitability: 0.1, step: 10 });
    expect(Math.abs(sol.ev[0] - alone.ev[0])).toBeLessThan((2 * 6 * (sol.exploitability + alone.exploitability)) / 100 + 1e-3);
  });

  it('identical ranges on a monotone flop, checked down: half the pot each', () => {
    const r = range('AKs, QQ, 98s');
    const sol = solvePostflop(engine, cfg('Ks 8s 5s', r, r, { betSizes: [[], []] }), { maxIterations: 1 });
    expect(sol.ev[0]).toBeCloseTo(3, 4);
  });
});

describe('P4-2 stacks and tree shape', () => {
  const R0 = range('99, A5s'), R1 = range('TT, KQs');
  it.each([0, 1e-6, 0.01, 0.5])('stack %s: a finite solution, EVs sum to the pot, close to the equity', (stack) => {
    const c = cfg('8s 8h 3d', R0, R1, { stack });
    const sol = solvePostflop(engine, c, { maxIterations: 100, targetExploitability: 0.1, step: 10 });
    allFinite(sol);
    expect(sol.ev[0] + sol.ev[1]).toBeCloseTo(6, 3);
    if (stack <= 0.01) expect(Math.abs(sol.ev[0] - 6 * equity(c))).toBeLessThan(0.05);
  });

  it('empty sizes on one street only: that street is check-check, the others bet', () => {
    const s = engine.create(cfg('8s 8h 3d', R0, R1, { streets: { turn: sizes([]) } }));
    try {
      let sol = s.result();
      expect(decision(sol, 0).actions.map((a) => a.kind)).toEqual(['check', 'bet']);
      const turn = chanceOf(sol, child(sol, child(sol, 0, 'check'), 'check')).children[0];
      sol = withStreet(sol, s.street(turn));
      expect(decision(sol, turn).actions.map((a) => a.kind)).toEqual(['check']);
      const river = chanceOf(sol, child(sol, child(sol, turn, 'check'), 'check')).children[0];
      sol = withStreet(sol, s.street(river));
      expect(decision(sol, river).actions.map((a) => a.kind)).toEqual(['check', 'bet']);
    } finally { s.dispose(); }
  });

  it('donk off: OOP may bet the turn after its check-raise is called, not after calling a 3-bet or a bet', () => {
    const s = engine.create(cfg('8s 8h 3d', R0, R1, { stack: 400, donk: false, streets: { flop: sizes([0.33], 2), river: sizes([]) } }));
    try {
      let sol = s.result();
      const bet = child(sol, child(sol, 0, 'check'), 'bet');
      const raise = child(sol, bet, 'raise');
      const reraise = child(sol, raise, 'raise');
      const turnKinds = (callAt: number) => {
        const root = chanceOf(sol, child(sol, callAt, 'call')).children[0];
        sol = withStreet(sol, s.street(root));
        return decision(sol, root).actions.map((a) => a.kind);
      };
      expect(turnKinds(bet)).toEqual(['check']);
      expect(turnKinds(raise)).toEqual(['check', 'bet']);
      expect(turnKinds(reraise)).toEqual(['check']);
    } finally { s.dispose(); }
  });

  it('an oversized flop tree is refused and the engine still solves afterwards', () => {
    const wide = range('22+, A2s+, K2s+, Q2s+, J2s+, T2s+, A2o+, K2o+, Q2o+');
    const big: StreetSizes = { betSizes: [[0.33, 0.5, 0.75, 1], [0.33, 0.5, 0.75, 1]], raiseSizes: [[0.5, 1], [0.5, 1]], maxRaises: 4 };
    expect(() => engine.create(cfg('Ks 8h 5d', wide, wide, { stack: 200, ...big, addAllin: true }))).toThrow(/^Cây quá lớn/);
    const small = cfg('8s 8h 3d', R0, R1), opts = { maxIterations: 20, targetExploitability: 0 };
    const fresh = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
    expect(solvePostflop(engine, small, opts)).toEqual(solvePostflop(fresh, small, opts));
  });

  it('suit-equivalent rivers after an equivalent turn: owners come first and every card has a child', () => {
    const s = engine.create(cfg('7s 7h 7d', R0, R1));
    try {
      let sol = s.result();
      const turn = chanceOf(sol, child(sol, child(sol, 0, 'check'), 'check'));
      expect([...turn.cards].sort((a, b) => a - b)).toEqual(Array.from({ length: 52 }, (_, c) => c).filter((c) => !parseCards('7s 7h 7d').includes(c)));
      // s, h, d are interchangeable, clubs are not: 12 + 13 distinct turns
      expect(new Set(turn.children).size).toBe(25);
      const root = turn.children[turn.cards.indexOf(parseCards('2h')[0])];
      const owner = turn.cards[turn.children.indexOf(root)];
      sol = withStreet(sol, s.street(root));
      const river = chanceOf(sol, child(sol, child(sol, root, 'check'), 'check'));
      expect(river.cards).toHaveLength(48);
      expect(river.cards).not.toContain(owner);
      // two of the three suits are still interchangeable below the turn card
      expect(new Set(river.children).size).toBe(48 - 12);
    } finally { s.dispose(); }
  });
});
