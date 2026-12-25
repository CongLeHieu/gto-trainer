// P4-0 tester: edge cases of src/lib/postflop/postflop.ts against the committed WASM (stack 0, all-in-only trees,
// raise caps, fractional weights, board-blocked ranges, export decoding, error messages).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { HAND_BY_LABEL } from '../src/lib/hands';
import {
  classesToCombos, comboIndex, ACTION_KINDS, decodeExport, decodeStreet, NUM_COMBOS, PostflopEngine, PostflopConfig, PostflopSolution, solvePostflop, withStreet,
} from '../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
const BOARD = '2c 7d 9h Ks 3c';

function classes(labels: string[], w = 1): number[] {
  const r = new Array(169).fill(0);
  for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = w;
  return r;
}
const cfg = (over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 10, stack: 10, board: parseCards(BOARD), betSizes: [[1], [1]], raiseSizes: [[], []], allinThreshold: 0, maxRaises: 0, addAllin: true,
  ranges: [classesToCombos(classes(['QQ', 'AA'])), classesToCombos(classes(['KK', 'JTs']))], ...over,
});
const shape = (s: PostflopSolution) => s.nodes.map((n) => (n.type === 'decision' ? `D${n.player}:${n.actions.map((a) => `${a.kind}${a.to}`).join(',')}` : n.type));
const decisions = (s: PostflopSolution) => s.nodes.filter((n) => n.type === 'decision');

describe('postflop tree edges', () => {
  it('stack 0: check / check / showdown only, EV = pot x equity', () => {
    const s = solvePostflop(engine, cfg({ stack: 0 }), { maxIterations: 10 });
    expect(shape(s)).toEqual(['D0:check0', 'D1:check0', 'showdown']);
    expect(s.exploitability).toBeCloseTo(0, 9);
    expect(s.ev[0] + s.ev[1]).toBeCloseTo(10, 9);
    for (const p of [0, 1] as const) for (const h of s.hands[p]) expect(h.ev).toBeCloseTo(10 * h.equity, 9);
  });

  it('no bet sizes still offers all-in (all-in-only tree), and a pot-size bet equal to the stack merges into all-in', () => {
    const allin = solvePostflop(engine, cfg({ betSizes: [[], []] }), { maxIterations: 50 });
    const pot = solvePostflop(engine, cfg(), { maxIterations: 50 });
    expect(shape(allin)).toEqual(shape(pot));
    expect(shape(allin).slice(0, 2)).toEqual(['D0:check0,allin10', 'D1:check0,allin10']);
    // only one side may bet: IP has no sizes but still gets all-in
    const oneSided = solvePostflop(engine, cfg({ stack: 100, betSizes: [[0.5], []] }), { maxIterations: 10 });
    expect(shape(oneSided)[0]).toBe('D0:check0,bet5,allin100');
    expect(shape(oneSided)[1]).toBe('D1:check0,allin100');
  });

  it('allinThreshold snaps a near-stack bet to all-in', () => {
    const noSnap = solvePostflop(engine, cfg({ stack: 12, betSizes: [[1], [1]] }), { maxIterations: 10 });
    expect(shape(noSnap)[0]).toBe('D0:check0,bet10,allin12');
    // 2 left behind < 0.1 x (10 + 2 x 10) = 3 -> merged
    const snap = solvePostflop(engine, cfg({ stack: 12, betSizes: [[1], [1]], allinThreshold: 0.1 }), { maxIterations: 10 });
    expect(shape(snap)[0]).toBe('D0:check0,allin12');
  });

  it('maxRaises 0..4 on a deep stack: tree grows strictly, and no node allows more raises than the cap', () => {
    let prev = 0;
    for (let r = 0; r <= 4; r++) {
      const s = solvePostflop(engine, cfg({ stack: 10000, raiseSizes: [[1], [1]], maxRaises: r }), { maxIterations: 5 });
      expect(s.nodes.length).toBeGreaterThan(prev);
      prev = s.nodes.length;
      // longest chain of raise/all-in-over-a-bet actions from the root
      const depth = (id: number, facing: boolean): number => {
        const n = s.nodes[id];
        if (n.type !== 'decision') return 0;
        return Math.max(...n.actions.map((a) => {
          const isRaise = a.kind === 'raise' || (a.kind === 'allin' && facing);
          const aggressive = a.kind === 'bet' || a.kind === 'raise' || a.kind === 'allin';
          return (isRaise ? 1 : 0) + depth(a.child, aggressive || (facing && a.kind !== 'call' && a.kind !== 'fold'));
        }));
      };
      expect(depth(0, false)).toBe(r);
      const sum = s.ev[0] + s.ev[1];
      expect(sum).toBeCloseTo(10, 6);
    }
  });

  it('every action child id is in range and every decision strategy sums to 1 per hand', () => {
    const s = solvePostflop(engine, cfg({ stack: 50, betSizes: [[0.33, 0.75], [0.5]], raiseSizes: [[0.6], [1]], maxRaises: 2, allinThreshold: 0.05 }), { maxIterations: 100 });
    for (const n of decisions(s)) {
      if (n.type !== 'decision') continue;
      const nh = s.hands[n.player].length;
      expect(n.strategy.length).toBe(nh * n.actions.length);
      for (const a of n.actions) expect(a.child).toBeGreaterThan(0), expect(a.child).toBeLessThan(s.nodes.length);
      for (let h = 0; h < nh; h++) {
        let t = 0;
        for (let a = 0; a < n.actions.length; a++) t += n.strategy[a * nh + h];
        expect(t).toBeCloseTo(1, 9);
      }
    }
  });
});

describe('postflop weights and ranges', () => {
  it('weights in (0, 1) are exported as given; >1 clamps to 1; uniform scaling leaves the solution unchanged', () => {
    const half = cfg({ ranges: [classesToCombos(classes(['QQ', 'AA'], 0.5)), classesToCombos(classes(['KK', 'JTs']))] });
    const full = solvePostflop(engine, cfg(), { maxIterations: 300, targetExploitability: 0 });
    const h = solvePostflop(engine, half, { maxIterations: 300, targetExploitability: 0 });
    for (const x of h.hands[0]) expect(x.weight).toBe(0.5);
    expect(h.ev[0]).toBeCloseTo(full.ev[0], 9);
    expect(Array.from((h.nodes[0] as { strategy: Float64Array }).strategy)).toEqual(Array.from((full.nodes[0] as { strategy: Float64Array }).strategy));
    const over = new Float64Array(cfg().ranges[0]).map((x) => x * 7);
    const o = solvePostflop(engine, cfg({ ranges: [over, cfg().ranges[1]] }), { maxIterations: 300, targetExploitability: 0 });
    for (const x of o.hands[0]) expect(x.weight).toBe(1);
    expect(o.ev[0]).toBeCloseTo(full.ev[0], 9);
  });

  it('non-uniform fractional weight shifts the solution (fewer QQ bluff-catchers -> higher OOP EV) and EVs still sum to the pot', () => {
    const r0 = classesToCombos(classes(['KK'], 1));
    const qq = classesToCombos(classes(['QQ'], 0.25));
    for (let i = 0; i < NUM_COMBOS; i++) r0[i] = Math.max(r0[i], qq[i]);
    const ip = classesToCombos(classes(['AA', 'JTs']));
    const s = solvePostflop(engine, cfg({ ranges: [r0, ip] }), { maxIterations: 400 });
    const full = solvePostflop(engine, cfg({ ranges: [classesToCombos(classes(['KK', 'QQ'])), ip] }), { maxIterations: 400 });
    expect(s.ev[0]).toBeGreaterThan(full.ev[0] + 0.5); // set of kings weighs more relative to QQ
    expect(s.ev[0] + s.ev[1]).toBeCloseTo(10, 6);
    expect(s.hands[0].filter((x) => x.weight === 0.25).length).toBe(6);
  });

  it('board-blocked combos are dropped; a range fully blocked by the board is rejected with the range message', () => {
    // KK with Ks on board: 3 combos survive
    const s = solvePostflop(engine, cfg(), { maxIterations: 10 });
    expect(s.hands[1].filter((h) => h.cards.every((c) => c >> 2 === 11)).length).toBe(3);
    const b = parseCards(BOARD);
    for (const h of [...s.hands[0], ...s.hands[1]]) for (const c of h.cards) expect(b).not.toContain(c);
    const blocked = new Float64Array(NUM_COMBOS);
    blocked[comboIndex(b[0], b[1])] = 1;
    blocked[comboIndex(b[2], 51)] = 1;
    blocked[comboIndex(b[4], b[3])] = 1;
    expect(() => engine.create(cfg({ ranges: [blocked, cfg().ranges[1]] }))).toThrow(/^Range trống/);
    expect(() => engine.create(cfg({ ranges: [cfg().ranges[0], blocked] }))).toThrow(/^Range trống/);
  });

  it('two ranges that can never coexist (same single combo) are rejected', () => {
    const one = new Float64Array(NUM_COMBOS);
    one[comboIndex(48, 44)] = 1; // AcKc
    expect(() => engine.create(cfg({ ranges: [one, one] }))).toThrow(/^Range trống/);
    // sharing one card only (AcKc vs AcQd) is also impossible
    const two = new Float64Array(NUM_COMBOS);
    two[comboIndex(48, 41)] = 1;
    expect(() => engine.create(cfg({ ranges: [one, two] }))).toThrow(/^Range trống/);
  });

  it('classesToCombos: clamps >1, ignores negative / NaN / missing entries', () => {
    const r = new Array(169).fill(0);
    r[HAND_BY_LABEL.get('AA')!.index] = 3;
    r[HAND_BY_LABEL.get('KK')!.index] = -1;
    r[HAND_BY_LABEL.get('QQ')!.index] = NaN;
    const w = classesToCombos(r);
    expect(w.reduce((s, x) => s + x, 0)).toBe(6);
    expect(classesToCombos([]).every((x) => x === 0)).toBe(true);
  });
});

describe('postflop validation messages', () => {
  const M = {
    input: 'Dữ liệu gửi cho solver bị lỗi',
    settings: 'Pot, stack, size cược hoặc số lần raise không hợp lệ',
    board: 'Board phải có 3 lá (flop), 4 lá (turn) hoặc 5 lá (river) khác nhau',
  };
  it.each([
    ['pot 0', { pot: 0 }, M.settings],
    ['pot NaN', { pot: NaN }, M.settings],
    ['stack -1', { stack: -1 }, M.settings],
    ['stack Infinity', { stack: Infinity }, M.settings],
    ['bet size 0', { betSizes: [[0], [1]] as [number[], number[]] }, M.settings],
    ['9 bet sizes', { betSizes: [[1, 2, 3, 4, 5, 6, 7, 8, 9], [1]] as [number[], number[]] }, M.settings],
    ['negative raise size', { raiseSizes: [[-1], []] as [number[], number[]] }, M.settings],
    ['negative all-in threshold', { allinThreshold: -0.1 }, M.settings],
    ['maxRaises 9', { maxRaises: 9 }, M.settings],
    ['maxRaises 1.5', { maxRaises: 1.5 }, M.input],
    ['maxRaises -1', { maxRaises: -1 }, M.input],
    ['board card 52', { board: [52, 1, 2, 3, 4] }, M.board],
    ['duplicate board card', { board: [5, 5, 1, 2, 3] }, M.board],
  ])('%s -> exact message', (_, over, msg) => {
    expect(() => engine.create(cfg(over as Partial<PostflopConfig>))).toThrow(new Error(msg));
  });

  it('maxRaises 8 (the cap) is accepted', () => {
    expect(() => engine.create(cfg({ maxRaises: 8 })).dispose()).not.toThrow();
  });

  it('a failed create does not poison the engine: the next valid solve works and its error code is cleared', () => {
    expect(() => engine.create(cfg({ pot: -1 }))).toThrow();
    const s = solvePostflop(engine, cfg(), { maxIterations: 20 });
    expect(s.ev[0] + s.ev[1]).toBeCloseTo(10, 6);
  });
});

describe('postflop export decoding', () => {
  it('result() is repeatable, survives further runs and matches iterations', () => {
    const s = engine.create(cfg());
    try {
      s.run(0);
      const r0 = s.result();
      expect(r0.iterations).toBe(0);
      s.run(30);
      const a = s.result(), b = s.result();
      expect(a.iterations).toBe(30);
      expect(b).toEqual(a);
      expect(a.exploitability).toBeCloseTo(s.exploitability(), 12);
      expect(r0.exploitability).toBeGreaterThan(a.exploitability);
    } finally {
      s.dispose();
    }
    s.dispose(); // double dispose is a no-op
    expect(() => s.result()).toThrow('Solve đã bị huỷ');
  });

  it('re-encoding a decoded solution in export layout decodes to the same object; tampered buffers are rejected', () => {
    const sol = solvePostflop(engine, cfg({ stack: 30, raiseSizes: [[1], [1]], maxRaises: 1 }), { maxIterations: 50 });
    const v: number[] = [6, sol.iterations, sol.exploitability, sol.ev[0], sol.ev[1], sol.nodeCount, sol.hands[0].length, sol.hands[1].length];
    for (const p of [0, 1] as const) for (const h of sol.hands[p]) v.push(h.cards[0], h.cards[1], h.weight, h.ev, h.equity);
    const street = [6, sol.nodes.length];
    sol.nodes.forEach((n, id) => {
      street.push(id, ['decision', 'fold', 'showdown'].indexOf(n.type), n.type === 'decision' ? n.player : n.type === 'fold' ? n.folder : -1, n.x[0], n.x[1]);
      if (n.type !== 'decision') return void street.push(0);
      street.push(n.actions.length);
      for (const a of n.actions) street.push(ACTION_KINDS.indexOf(a.kind), a.to, a.child);
      street.push(...n.strategy);
    });
    const buf = Float64Array.from(v), nHands: [number, number] = [sol.hands[0].length, sol.hands[1].length];
    expect(sol.nodeCount).toBe(sol.nodes.length); // a river game is one street
    expect(withStreet(decodeExport(buf), decodeStreet(Float64Array.from(street), nHands))).toEqual(sol);
    expect(() => decodeStreet(Float64Array.from([...street, 0]), nHands)).toThrow('Dữ liệu solver bị lệch');
    expect(() => decodeExport(Float64Array.from([...v, 0]))).toThrow('Dữ liệu solver bị lệch');
    expect(() => decodeExport(buf.slice(0, -1))).toThrow('Dữ liệu solver bị lệch');
    const wrongVersion = buf.slice();
    wrongVersion[0] = 1;
    expect(() => decodeExport(wrongVersion)).toThrow('Phiên bản dữ liệu solver không khớp');
  });
});
