// QA P4-3 tester: preflopSpot over the whole shipped grid's settings, suit maps on random boards against evaluator.ts,
// and action EVs across a chance node against the EVs of the street below.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeCard, parseCards } from '../src/lib/cards';
import { evaluate } from '../src/lib/evaluator';
import { parseRange } from '../src/lib/hands';
import { CalledPot, calledPotChips, inPosition, PreflopGame } from '../src/lib/preflop';
import { PF_GRID } from '../src/lib/preflopGrid';
import { preflopGridUrl, preflopService } from '../src/lib/preflopService';
import {
  classesToCombos, dealCard, handIndex, mapCard, PostflopConfig, PostflopEngine, PostflopSolution, PostflopSolve, reachAlong, suitsAlong, withStreet,
} from '../src/lib/postflop/postflop';
import { preflopSpot, preflopSpotForm } from '../src/lib/postflop/preflopSpot';
import { spotConfig } from '../src/lib/postflop/spot';
import { m } from './helpers';

const FULL = !!process.env.P43_FULL;
const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
const range = (s: string) => classesToCombos(parseRange(s));

describe('preflopSpot over the grid', () => {
  const service = preflopService({
    m, saveData: () => true,
    fetchFile: async (name) => JSON.parse(readFileSync(new URL(`../public${preflopGridUrl('/', name)}`, import.meta.url), 'utf8')),
  });
  it('every pot conserves chips, keeps positions and gives a form that parses back', async () => {
    let spots = 0, missing = 0, worst = 0;
    const empty: string[] = [];
    // without P43_FULL: each table size, ante and open at two depths
    for (const n of PF_GRID.tables) for (const a of PF_GRID.antes) for (const openBb of PF_GRID.opens) for (const stackBb of FULL ? PF_GRID.stacks : [20, 60]) {
      if (!FULL && (n + PF_GRID.antes.indexOf(a) + PF_GRID.opens.indexOf(openBb)) % 3) continue;
      const game: PreflopGame = { n, stackBb, ante: { type: a.type, amount: a.amount }, openBb };
      for (let k = 0; k <= n - 2; k++) {
        if (!FULL && k !== 0 && k !== n - 2) continue;
        const res = await service.get(game, k);
        expect(res.source).toBe('grid');
        for (let j = k + 1; j < n; j++) for (const pot of ['srp', 'threeBetPot', 'fourBetPot'] as CalledPot[]) {
          const id = `${n}max ${a.tag} o${openBb} s${stackBb} k${k} j${j} ${pot}`;
          const chips = calledPotChips(game, k, j, pot), s = preflopSpot(game, res, j, pot);
          if (!chips) { expect(s, id).toBeNull(); missing++; continue; }
          if (!s) { empty.push(id); continue; }
          spots++;
          // pot = both matched bets + folded blinds + antes; nobody else put chips in
          const ante = a.type === 'none' ? 0 : a.type === 'bb' ? a.amount : n * a.amount;
          const sb = n === 2 ? 0 : n - 2;
          const folded = [sb, n - 1].filter((p) => p !== k && p !== j).reduce((t, p) => t + (p === n - 1 ? 1 : 0.5), 0);
          const invested = (s.pot - ante - folded) / 2;
          expect(invested, id).toBeGreaterThanOrEqual(openBb - 1e-9);
          const left = (p: number) => stackBb - (a.type === 'bb' ? (p === n - 1 ? a.amount : 0) : a.amount);
          expect(s.stack, id).toBeCloseTo(Math.min(left(k), left(j)) - invested, 9);
          expect(s.stack, id).toBeGreaterThan(0);
          expect([...s.seats].sort((x, y) => x - y), id).toEqual([k, j]);
          expect(inPosition(n, s.seats[0], s.seats[1]), id).toBe(true); // seat 1 has position on seat 0
          const lastRaiser = pot === 'threeBetPot' ? j : k;
          expect(s.oopRaised, id).toBe(s.seats[0] === lastRaiser);
          for (const r of s.ranges) {
            expect(r.length).toBe(169);
            expect(Math.max(...r), id).toBe(1);
            expect(r.every((x) => x === 0 || (x >= 0.02 && x <= 1)), id).toBe(true);
          }
          const c = spotConfig(preflopSpotForm(s, 'Ks 8h 5d'));
          s.ranges.forEach((r, p) => { const w = classesToCombos(r); for (let i = 0; i < w.length; i++) worst = Math.max(worst, Math.abs(w[i] - c.ranges[p][i])); });
          expect(c.pot, id).toBeCloseTo(s.pot, 3);
          expect(c.stack, id).toBeCloseTo(s.stack, 3);
        }
      }
    }
    if (FULL) console.log({ spots, missing, empty: empty.length, sample: empty.slice(0, 40), worst });
    expect(worst).toBeLessThanOrEqual(0.0051);
    // a 4-bet to size that exists in the tree but that no hand ever makes or calls: no spot; the same for a 3-bet against the first seat
    expect(empty.every((id) => id.endsWith('fourBetPot') || (id.endsWith('threeBetPot') && / k0 /.test(id) && !id.startsWith('2max'))), empty.join()).toBe(true);
    expect(empty.length).toBeLessThan(spots / 5);
  }, 900_000);
});

const cfg = (board: number[], over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 6, stack: 20, board, betSizes: [[0.66], [0.66]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 0, addAllin: false,
  ranges: [range('88, KTs, QJs, 76s, A5s'), range('AA, KQs, T9s, 65s, QQ')], ...over,
});
function decision(sol: PostflopSolution, id: number) {
  const n = sol.nodes[id];
  if (n?.type !== 'decision') throw new Error(`node ${id}: ${n?.type}`);
  return n;
}
function deal(s: PostflopSolve, sol: PostflopSolution, chancePath: number[], dealt: number[], card: number) {
  const n = sol.nodes[chancePath[chancePath.length - 1]];
  if (n?.type !== 'chance') throw new Error('not a chance node');
  const next = dealCard(n, suitsAlong(sol, chancePath, dealt), card);
  if (!next) return null;
  return { sol: withStreet(sol, s.street(next.child)), path: [...chancePath, next.child], dealt: [...dealt, card] };
}
/** Both players check from the end of `path`; ends on a chance node. */
const checked = (sol: PostflopSolution, path: number[]) => {
  const ip = decision(sol, path[path.length - 1]).actions[0].child;
  return [...path, ip, decision(sol, ip).actions[0].child];
};
const disjoint = (a: readonly number[], b: readonly number[]) => !a.some((c) => b.includes(c));

describe('suit maps on random boards', () => {
  let seed = 43;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x80000000; };
  it("IP's check on a real river is worth its equity on that real board", () => {
    let mapped = 0;
    for (let b = 0; b < (FULL ? 40 : 10); b++) {
      const deck = Array.from({ length: 52 }, (_, i) => i).sort(() => rnd() - 0.5);
      // half of the flops monotone or two-tone, where cards are equivalent
      const flop = b % 2 ? deck.slice(0, 3) : [makeCard(b % 13, 0), makeCard((b + 3) % 13, 0), makeCard((b + 7) % 13, b % 4 ? 1 : 0)];
      const rest = deck.filter((c) => !flop.includes(c));
      const s = engine.create(cfg(flop));
      try {
        s.run(3);
        const first = s.result();
        for (let t = 0; t < 3; t++) {
          const turn = rest[2 * t], river = rest[2 * t + 1];
          const a = deal(s, first, checked(first, [0]), [], turn)!;
          const r = deal(s, a.sol, checked(a.sol, a.path), a.dealt, river)!;
          expect(deal(s, a.sol, checked(a.sol, a.path), a.dealt, turn)).toBeNull();
          const map = suitsAlong(r.sol, r.path, r.dealt);
          if (map.some((x, i) => x !== i)) mapped++;
          expect(flop.map((c) => mapCard(map, c)).sort()).toEqual([...flop].sort());
          const ip = decision(r.sol, r.path[r.path.length - 1]).actions[0].child;
          const reach = reachAlong(r.sol, [...r.path, ip])[0];
          const ev = s.actionEv(ip, reach); // action 0 = check behind
          const board = [...flop, turn, river];
          const real = r.sol.hands[0].map(({ cards }) => ({ cards, w: disjoint(cards, board) ? reach[handIndex(r.sol, 0, cards, map)] : 0, v: evaluate([...board, ...cards]) }));
          for (const { cards } of r.sol.hands[1]) {
            if (!disjoint(cards, board)) continue;
            const mine = evaluate([...board, ...cards]);
            let won = 0, all = 0;
            for (const o of real) if (o.w > 0 && disjoint(o.cards, cards)) { all += o.w; won += o.w * (mine > o.v ? 1 : mine === o.v ? 0.5 : 0); }
            if (all > 0.01) expect(ev[handIndex(r.sol, 1, cards, map)]).toBeCloseTo((6 * won) / all, 2);
          }
        }
      } finally { s.dispose(); }
    }
    expect(mapped).toBeGreaterThan(3);
  }, 120_000);
});

describe('action EV across a chance node', () => {
  /** Best-response value of real hand `h` of `p` below node `path` end, from the action EVs of the river only. */
  function below(s: PostflopSolve, sol: PostflopSolution, path: number[], p: 0 | 1, evs: Map<string, Float64Array>, reaches: Map<string, Float64Array>, h: number): number {
    const id = path[path.length - 1], n = decision(sol, id), nh = sol.hands[p].length, key = path.join();
    if (!reaches.has(key)) reaches.set(key, reachAlong(sol, path)[1 - p]);
    const reach = reaches.get(key)!;
    if (n.player === p) {
      if (!evs.has(key)) evs.set(key, s.actionEv(id, reach));
      const ev = evs.get(key)!;
      return Math.max(...n.actions.map((_, a) => ev[a * nh + h]));
    }
    const mine = sol.hands[p][h].cards, opp = sol.hands[1 - p], no = opp.length;
    let total = 0, value = 0;
    opp.forEach(({ cards }, o) => { if (disjoint(cards, mine)) total += reach[o]; });
    n.actions.forEach((a, i) => {
      let q = 0;
      opp.forEach(({ cards }, o) => { if (disjoint(cards, mine)) q += reach[o] * n.strategy[i * no + o]; });
      if (q > 1e-9 * total) {
        const child = sol.nodes[a.child];
        value += (q / total) * (child.type === 'decision' ? below(s, sol, [...path, a.child], p, evs, reaches, h) : 0);
      }
    });
    return value;
  }
  it.each(['Kh 8h 5c 2h', 'Kh 8d 5c 2s', 'Kh 8h 5h 2h'])("IP's check on the turn %s is the mean over the 44 real rivers", (board) => {
    const s = engine.create(cfg(parseCards(board)));
    try {
      s.run(30);
      const sol = s.result(), chance = checked(sol, [0]), ip = chance[1];
      const reach = reachAlong(sol, [0, ip])[0], ev = s.actionEv(ip, reach);
      const n1 = sol.hands[1].length, sum = new Float64Array(n1), tot = new Float64Array(n1);
      for (let c = 0; c < 52; c++) {
        const r = deal(s, sol, chance, [], c);
        if (!r) continue;
        const map = suitsAlong(r.sol, r.path, r.dealt), evs = new Map<string, Float64Array>(), reaches = new Map<string, Float64Array>();
        for (let h = 0; h < n1; h++) {
          const { cards } = sol.hands[1][h];
          if (cards.includes(c)) continue;
          // weight of this river for the hand: the opponent's hands that can still be there
          let w = 0;
          sol.hands[0].forEach((o, i) => { if (disjoint(o.cards, [...cards, c])) w += reach[i]; });
          if (w < 1e-6) continue;
          sum[h] += w * below(s, r.sol, r.path, 1, evs, reaches, handIndex(sol, 1, cards, map));
          tot[h] += w;
        }
      }
      let checkedHands = 0;
      for (let h = 0; h < n1; h++) if (tot[h] > 0) { checkedHands++; expect(ev[h]).toBeCloseTo(sum[h] / tot[h], 3); }
      expect(checkedHands).toBeGreaterThan(10);
    } finally { s.dispose(); }
  }, 60_000);
});
