// QA P4-1 fixer: street-relative action labels (P-1), stack-0 / all-in end notes (T-2), exploitability display (T-4),
// header facts (P-5), the node cap (R-2), time-sliced solving (perf F-4) and the rebalanced turn sample (P-2).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { HAND_BY_LABEL, parseRange } from '../src/lib/hands';
import {
  actionFrequencies, classesToCombos, PostflopConfig, PostflopEngine, PostflopSolution, PostflopSolve, runSolve, solvePostflop, streetStart, withStreet,
} from '../src/lib/postflop/postflop';
import { actionLabel, endNote, fmtExploitability, potLabel } from '../src/lib/postflop/labels';
import { PRESETS } from '../src/lib/postflop/spot';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
const classes = (labels: string[]) => { const r = new Array(169).fill(0); for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1; return r; };
const cfg = (over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 12, stack: 30, board: parseCards('Ks 8h 5d 2c'), betSizes: [[0.5], [0.5]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 1, addAllin: true,
  ranges: [classesToCombos(classes(['AA', 'KQs', '88', 'QJs', '76s'])), classesToCombos(classes(['KK', 'AKo', '55', 'JTs', '64s']))], ...over,
});

type Decision = PostflopSolution['nodes'][number] & { type: 'decision' };
const decision = (sol: PostflopSolution, id: number) => sol.nodes[id] as Decision;
const child = (sol: PostflopSolution, id: number, kind: string) => decision(sol, id).actions.find((a) => a.kind === kind)!;

describe('P4-1 P-1: bet / raise / all-in labels count from the start of the street', () => {
  const solve = engine.create(cfg());
  solve.run(1);
  const turn = solve.result();
  // turn: OOP bets 50 % (6 bb), IP calls -> chance -> first river: OOP to act with x = [6, 6]
  const bet = child(turn, 0, 'bet');
  const call = child(turn, bet.child, 'call');
  const chance = turn.nodes[call.child];
  if (chance.type !== 'chance') throw new Error('expected a chance node after bet-call');
  const riverRoot = chance.children[0];
  const sol = withStreet(turn, solve.street(riverRoot));
  solve.dispose();
  const path = [0, bet.child, call.child, riverRoot];

  it('streetStart is [0, 0] on the turn and the chance node x on the river', () => {
    expect(streetStart(sol, [0])).toEqual([0, 0]);
    expect(streetStart(sol, [0, bet.child])).toEqual([0, 0]);
    expect(streetStart(sol, path)).toEqual([6, 6]);
  });

  it('a river bet of 50 % of the 24bb pot reads 12 bb, the all-in reads the 24bb left', () => {
    const n = decision(sol, riverRoot);
    const base = streetStart(sol, path);
    expect(actionLabel(child(sol, riverRoot, 'bet'), n.x, 0, 12, base)).toBe('Bet 50% pot · 12bb');
    expect(actionLabel(child(sol, riverRoot, 'allin'), n.x, 0, 12, base)).toBe('All-in 24bb');
    // facing that bet, IP's raise is told from the street start too, the call by the chips still to put in
    const facing = child(sol, riverRoot, 'bet').child;
    const f = decision(sol, facing);
    expect(actionLabel(child(sol, facing, 'call'), f.x, 1, 12, base)).toBe('Call 12bb');
    const allin = child(sol, facing, 'allin');
    expect(actionLabel(allin, f.x, 1, 12, base)).toBe('All-in 24bb');
    // the turn's own labels are unchanged
    expect(actionLabel(bet, [0, 0], 0, 12, [0, 0])).toBe('Bet 50% pot · 6bb');
  });

  it('pot label: pot, stack behind and SPR when no bet is pending', () => {
    expect(potLabel(12, 30, [6, 6])).toBe('pot 24bb · còn 24bb (SPR 1)');
    expect(potLabel(12, 30, [6, 18], 0)).toBe('pot 36bb · còn 24bb'); // the player to act, not the one who bet
    expect(potLabel(12, 30, [6, 18])).toBe('pot 36bb · còn 12bb');
  });
});

describe('P4-1 T-2 / T-4: end notes and exploitability display', () => {
  it('stack 0: the check into the dealt river says no chips are left, not all-in', () => {
    const sol = solvePostflop(engine, cfg({ stack: 0 }), { maxIterations: 1 });
    const ipNode = child(sol, 0, 'check').child;
    expect(endNote(sol, child(sol, ipNode, 'check'), 'turn')).toBe('hết chip, chia nốt river');
    expect(fmtExploitability(sol.exploitability)).toBe('0.00');
  });

  it('a called turn all-in says all-in; a check into a playable river and a fold say so', () => {
    const sol = solvePostflop(engine, cfg(), { maxIterations: 1 });
    const allin = child(sol, 0, 'allin');
    expect(endNote(sol, child(sol, allin.child, 'call'), 'turn')).toBe('all-in, chia nốt river');
    expect(endNote(sol, child(sol, allin.child, 'fold'), 'turn')).toBe('kết thúc');
    expect(endNote(sol, child(sol, child(sol, 0, 'check').child, 'check'), 'turn')).toBeNull();
    expect(fmtExploitability(-1e-12)).toBe('0.00');
    expect(fmtExploitability(0.256)).toBe('0.26');
  });
});

describe('P4-1 R-2: node cap', () => {
  it('narrow ranges with deep stacks and many sizes (1.1M nodes before) are refused as too large', () => {
    const c = cfg({
      pot: 10, stack: 1000, betSizes: [[0.25, 0.5, 0.75, 1], [0.25, 0.5, 0.75, 1]], raiseSizes: [[0.6, 1], [0.6, 1]], maxRaises: 3,
      ranges: [classesToCombos(classes(['AA'])), classesToCombos(classes(['QQ']))],
    });
    expect(() => engine.create(c)).toThrow(/Cây quá lớn/);
  });
});

describe('P4-1 perf F-4: time-sliced runSolve', () => {
  it('slicing does not change the result at a fixed iteration count, and reports every slice', () => {
    const a = engine.create(cfg());
    const b = engine.create(cfg());
    try {
      expect(a.entries()).toBeGreaterThan(0);
      a.run(30);
      const slices: number[] = [];
      runSolve(b, { maxIterations: 30, targetExploitability: -1, step: 25, sliceMs: 0, onSlice: (d) => slices.push(d) });
      expect(slices[0]).toBe(1);
      expect(slices.at(-1)).toBe(30);
      expect(b.exploitability()).toBe(a.exploitability());
    } finally {
      a.dispose();
      b.dispose();
    }
  });

  it('stops near the deadline even when a step of iterations would take much longer', () => {
    let iterations = 0;
    const slow = {
      run(n: number) { const t = Date.now() + 20 * n; while (Date.now() < t); iterations += n; },
      exploitability: () => 50,
    } as unknown as PostflopSolve;
    const ticks: number[] = [];
    const t0 = Date.now();
    runSolve(slow, { maxIterations: 1000, step: 500, maxMs: 300, sliceMs: 100, onSlice: (d) => ticks.push(d) });
    const ms = Date.now() - t0;
    expect(ms).toBeLessThan(450);
    expect(iterations).toBeLessThan(25);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
  });
});

describe('P4-1 P-2: the turn sample is a plausible BB-vs-BTN spot', () => {
  it('OOP mixes at the root (leads some, checks most) and the solve converges', () => {
    const p = PRESETS.turn;
    const sizes = (s: string) => s.split(/[,\s]+/).filter(Boolean).map((x) => Number(x) / 100);
    const sol = solvePostflop(engine, {
      pot: Number(p.pot), stack: Number(p.stack), board: parseCards(p.board), betSizes: [sizes(p.oopBets), sizes(p.ipBets)],
      raiseSizes: [sizes(p.raises), sizes(p.raises)], allinThreshold: 0.1, maxRaises: Number(p.maxRaises), addAllin: p.addAllin,
      ranges: [classesToCombos(parseRange(p.oop)), classesToCombos(parseRange(p.ip))],
    }, { maxIterations: 300, targetExploitability: 0.3, step: 25 });
    expect(sol.exploitability).toBeLessThan(0.3);
    const f = actionFrequencies(sol, 0, Float64Array.from(sol.hands[0], (h) => h.weight));
    expect(f[0]).toBeGreaterThan(0.6); // check
    expect(1 - f[0]).toBeGreaterThan(0.03); // some leads
    // the river sample continues the turn check-check line: same pot and stack, the turn board plus one card
    expect(PRESETS.river.board.startsWith(p.board)).toBe(true);
    expect([PRESETS.river.pot, PRESETS.river.stack]).toEqual([p.pot, p.stack]);
  });
});
