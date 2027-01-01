// ICM after the flop: what a result is worth in prizes, and a solve played for it (docs/POSTFLOP.md "ICM after the flop").
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { HAND_BY_LABEL } from '../src/lib/hands';
import { stageGame, stageWorth } from '../src/lib/play/flopLookup';
import { FLOP_SPOTS } from '../src/lib/play/spots';
import { actionFrequencies, classesToCombos, PostflopConfig, PostflopEngine, reachAlong, solvePostflop } from '../src/lib/postflop/postflop';
import { resultWorth } from '../src/lib/postflop/utility';
import { defaultSettings } from '../src/lib/tournament';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
const range = (...labels: string[]) => { const r = new Array(169).fill(0); for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1; return classesToCombos(r); };
const spot = { pot: 10, stack: 20, behind: [20, 35, 15], seats: [1, 0] as [number, number] };

describe('worth of a result', () => {
  it('on chips: the chips won, the same for the two players, nothing for giving up', () => {
    const [oop, ip] = resultWorth({ ...spot, util: (x) => x.slice() });
    for (const w of [oop, ip]) {
      expect(w.table[0]).toBeCloseTo(-20, 2);
      expect(w.table[w.table.length - 1]).toBeCloseTo(30, 2);
      expect(w.table[20]).toBeCloseTo(-20 + (50 * 20) / 48, 6);
      expect(w.ends[0]).toBeCloseTo(-20, 9);
      expect(w.ends[1]).toBeCloseTo(30, 9);
    }
  });
  it('on prizes: a chip lost costs more than a chip won, each from his own stack', () => {
    const [oop, ip] = resultWorth({ ...spot, util: (x) => x.map(Math.sqrt) });
    for (const w of [oop, ip]) expect(-w.ends[0] / 20).toBeGreaterThan(w.ends[1] / 30);
    // the shorter stack (IP here) goes out, the other still has 15
    expect(ip.ends[0]).toBeCloseTo(-Math.sqrt(20), 9);
    expect(oop.ends[0]).toBeCloseTo(Math.sqrt(15) - Math.sqrt(35), 9);
  });
  it('a bounty is won only by busting the other', () => {
    const [oop, ip] = resultWorth({ ...spot, util: (x, winner, loser) => x.map((s, p) => s + (p === winner && loser !== undefined && x[loser] === 0 ? 7 : 0)) });
    expect(oop.ends[1]).toBeCloseTo(37, 9);
    expect(oop.table[oop.table.length - 1]).toBeCloseTo(30, 2);
    expect(ip.ends[1]).toBeCloseTo(30, 9); // 15 left: nobody is out
  });
});

describe('a solve for prizes', () => {
  const config: PostflopConfig = {
    pot: 10, stack: 20, board: parseCards('2c 7d 9h Ks 3c'), betSizes: [[1], [1]], raiseSizes: [[], []], allinThreshold: 0, maxRaises: 0, addAllin: true,
    ranges: [range('QQ', 'JJ', 'KTs'), range('KK', 'JTs', 'JTo', 'AKs')],
  };
  /** How often OOP calls the all-in after his check. */
  const calls = (c: PostflopConfig) => {
    const sol = solvePostflop(engine, c, { maxIterations: 1500, targetExploitability: 0.05 }), root = sol.nodes[0];
    if (root.type !== 'decision') throw new Error('root');
    const ip = root.actions.find((a) => a.kind === 'check')!.child, at = sol.nodes[ip];
    if (at.type !== 'decision') throw new Error('ip');
    const facing = at.actions.find((a) => a.kind === 'allin')!.child, node = sol.nodes[facing];
    if (node.type !== 'decision') throw new Error('facing');
    return { sol, call: actionFrequencies(sol, facing, reachAlong(sol, [0, ip, facing])[0])[node.actions.findIndex((a) => a.kind === 'call')] };
  };
  it('worth equal to chips changes nothing; prizes make the all-in harder to call', () => {
    const chips = calls(config), same = calls({ ...config, utility: resultWorth({ ...spot, util: (x) => x.slice() }) });
    expect(same.call).toBeCloseTo(chips.call, 1);
    expect(same.sol.ev[0]).toBeCloseTo(chips.sol.ev[0], 1);
    const prizes = calls({ ...config, utility: resultWorth({ ...spot, util: (x) => x.map((s) => Math.sqrt(s) * 8) }) });
    expect(prizes.call).toBeLessThan(chips.call - 0.05);
  });
  it('the lookup: the bubble of the spot\'s table, the two stacks beside each other', () => {
    const s = FLOP_SPOTS.find((x) => x.id === 'btn40')!, r = stageGame(defaultSettings(), s, 'bubble');
    if ('reason' in r) throw new Error(r.reason);
    expect(r.game.mode).toBe('icm');
    expect(r.game.stacks).toEqual(new Array(9).fill(40));
    const [oop, ip] = stageWorth(r.game, s)(5.9, 36.8)!;
    for (const w of [oop, ip]) expect(-w.ends[0] / 36.8).toBeGreaterThan((1.15 * w.ends[1]) / 42.7);
  });
});
