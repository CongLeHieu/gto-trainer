// The solved flops shipped with the bot game (T-11a, src/lib/play/flopSet.ts).
import { describe, expect, it } from 'vitest';
import { fnv1a64 } from '../src/lib/preflopGrid';
import { decodeFlop, FlopFile, flopClasses, flopFileName, sampleFlops, SUIT_MAPS } from '../src/lib/play/flopSet';
import { FLOP_SET_ID } from '../src/lib/play/flopSetId';
import { BOTS, BOTS_KEY, flopRanges } from '../src/lib/play/bots';
import { bbSeat, EXTRA_SHARE, EXTRA_WEIGHT, FLOP_TARGET, flopConfig, flopsOf, FLOP_SPOTS, PLAY_SPOTS } from '../src/lib/play/spots';
import { preflopSpot, RARE_SHARE } from '../src/lib/postflop/preflopSpot';
import { comboIndex, handIndex, SAME_SUITS } from '../src/lib/postflop/postflop';
import { parseCards, rankOf, suitOf } from '../src/lib/cards';
import { shippedTieMatrix } from './helpers';
import { flopFile, flopNames, preflopOf } from './playHelpers';
import { playGame } from '../src/lib/play/spots';

describe('flop sample', () => {
  const classes = flopClasses();
  it('groups the 22,100 flops into 1,755 classes', () => {
    expect(classes).toHaveLength(1755);
    expect(classes.reduce((s, c) => s + c.count, 0)).toBe(22100);
  });
  it('has about the real share of paired and one-suited flops', () => {
    const f = sampleFlops(200, 0.5, classes);
    expect(new Set(f.map(String)).size).toBeGreaterThan(195);
    expect(f.filter((x) => new Set(x.map(rankOf)).size < 3).length / 200).toBeCloseTo(0.171, 1);
    expect(f.filter((x) => new Set(x.map(suitOf)).size === 1).length / 200).toBeCloseTo(0.052, 1);
  });
});

const pots = FLOP_SPOTS.flatMap((spot) => spot.pots.map((pot) => ({ spot, pot })));
describe('shipped flops', () => {
  it('are all there, under the hash of their contents', () => {
    const names = pots.flatMap(({ spot, pot }) => Array.from({ length: flopsOf(pot) }, (_, i) => flopFileName(spot, pot, i)));
    expect(flopNames().sort()).toEqual(names.slice().sort());
    expect(fnv1a64(names.map((n) => `${n}\n${JSON.stringify(flopFile(n))}`).join('\n'))).toBe(FLOP_SET_ID);
  });

  it.each(pots.map((x) => [flopFileName(x.spot, x.pot, 0).slice(0, -3), x] as const))('%s: ranges of the preflop solution, solved to the target', async (_, { spot, pot }) => {
    const game = playGame(spot);
    const covers = await Promise.all((spot.covers ?? []).map((stackBb) => preflopOf({ ...game, stackBb }, spot.opener)));
    const res = await preflopOf(game, spot.opener), { spot: s } = flopRanges(shippedTieMatrix(), spot, res, pot, covers)!;
    const solver = preflopSpot(game, res, bbSeat(spot), pot, true)!.ranges;
    // the hands only a flawed bot brings weigh next to nothing in the solve
    s.ranges.forEach((r, p) => {
      const extra = r.filter((_, h) => solver[p][h] <= 0), sum = (x: number[]) => x.reduce((a, w) => a + w, 0);
      expect(Math.max(0, ...extra)).toBeLessThanOrEqual(EXTRA_WEIGHT);
      expect(sum(extra)).toBeLessThanOrEqual(EXTRA_SHARE * sum(solver[p]) + 1e-9);
    });
    expect(Math.min(...s.shares)).toBeGreaterThan(RARE_SHARE); // a line the solution really plays
    for (let i = 0; i < flopsOf(pot); i++) {
      const file = flopFile(flopFileName(spot, pot, i)) as FlopFile;
      const f = decodeFlop(file, SAME_SUITS);
      expect(file.bots).toBe(BOTS_KEY); // else run npm run build:flops
      expect(f.sol.exploitability).toBeLessThanOrEqual(FLOP_TARGET);
      expect([f.pot, f.stack]).toEqual([expect.closeTo(s.pot, 3), expect.closeTo(s.stack, 3)]);
      const { ranges } = flopConfig(s, pot, parseCards(file.flop));
      for (const p of [0, 1] as const) {
        const worst = Math.max(...f.sol.hands[p].map((h) => Math.abs(h.weight - ranges[p][comboIndex(...h.cards)])));
        expect(worst).toBeLessThan(1e-4);
      }
      f.sol.nodes.forEach((n, id) => {
        if (n.type !== 'decision') return;
        const nh = f.sol.hands[n.player].length, loss = f.loss.get(id);
        for (let h = 0; h < nh; h++) {
          const rows = n.actions.map((__, a) => a * nh + h);
          if (Math.abs(rows.reduce((x, r) => x + n.strategy[r], 0) - 1) > 1e-9) throw new Error(`${file.flop}: node ${id}, hand ${h}`);
          if (loss && Math.min(...rows.map((r) => loss[r])) > 1e-9) throw new Error(`${file.flop}: no best action at node ${id}, hand ${h}`);
        }
      });
    }
  });

  it('hold the best exploit of every flawed bot at every decision of the player', async () => {
    const [spot, pot] = [PLAY_SPOTS[0], 'threeBetPot'] as const;
    const { bots } = flopRanges(shippedTieMatrix(), spot, await preflopOf(playGame(spot), spot.opener), pot)!;
    expect(bots.map((b) => `${b.bot.id} ${b.player}`).sort()).toEqual(
      ['bluffer 0', 'bluffer 1', 'floater 0', 'floater 1', 'folder 0', 'folder 1', 'light3bet 1', 'station 0', 'station 1']);
    const file = flopFile(flopFileName(spot, pot, 3));
    for (const b of BOTS) {
      const f = decodeFlop(file, SAME_SUITS, b.id);
      const at = f.sol.nodes.flatMap((n, id) => (n.type === 'decision' && n.actions.length > 1 && bots.some((x) => x.bot === b && x.player !== n.player) ? [id] : []));
      expect([...f.exploit.keys()]).toEqual(at);
      expect(at.length > 0).toBe(b.id !== 'gto');
    }
  });

  it('keep every strategy when the suits are renamed', () => {
    const file = flopFile(flopNames()[0]);
    const a = decodeFlop(file, SAME_SUITS), map = SUIT_MAPS[17], b = decodeFlop(file, map);
    const cards = a.sol.hands[0][5].cards;
    const moved = cards.map((c) => (c & ~3) | map[c & 3]) as [number, number];
    expect(handIndex(b.sol, 0, moved)).toBe(5);
    expect(b.flop).toEqual(a.flop.map((c) => (c & ~3) | map[c & 3]));
  });

  it('gives no loss to a hand that cannot be graded', () => {
    const file = flopFile(flopNames()[0]) as FlopFile;
    const id = file.nodes.findIndex((n) => n.l), node = file.nodes[id], na = node.a!.length;
    const l = Buffer.from(node.l!, 'base64'), nh = l.length / na;
    for (let a = 0; a < na; a++) l[a * nh] = 255; // what encodeFlop writes for NaN
    const nodes = file.nodes.map((n, i) => (i === id ? { ...n, l: l.toString('base64') } : n));
    const loss = decodeFlop({ ...file, nodes }, SAME_SUITS).loss.get(id)!;
    for (let a = 0; a < na; a++) expect(loss[a * nh]).toBeNaN();
    expect(Number.isFinite(loss[1])).toBe(true);
  });

  it('refuses a damaged file', () => {
    expect(() => decodeFlop({ format: 99 }, SAME_SUITS)).toThrow(/bị lỗi/);
    const file = flopFile(flopNames()[0]) as FlopFile;
    const nodes = file.nodes.map((n) => (n.f ? { ...n, f: n.f.slice(0, 8) } : n));
    expect(() => decodeFlop({ ...file, nodes }, SAME_SUITS)).toThrow(/bị lỗi/);
  });
});
