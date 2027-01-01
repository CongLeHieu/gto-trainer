// "Tra cứu → Sau flop": the report summary against the shipped files, types of board, and the ranges handed to the next street.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import raw from '../src/lib/play/flop-report.json';
import { average, BOARD_TYPES, byType, flopReport, leadLine, lineTitle, nextRange, ownFlopConfig, PackedReport, realHands, reportKey, samePath, sameFlop, seatNames, lacks, straightPossible, unpackReport } from '../src/lib/play/flopLookup';
import { decodeFlop, flopFileName } from '../src/lib/play/flopSet';
import { FLOP_SET_ID } from '../src/lib/play/flopSetId';
import { EXTRA_WEIGHT, FLOP_SPOTS, flopsOf } from '../src/lib/play/spots';
import { comboIndex, mapCard, reachAlong, SAME_SUITS } from '../src/lib/postflop/postflop';
import type { CalledPot } from '../src/lib/preflop';

const pots = raw.pots as unknown as Record<string, PackedReport>, spot = (id: string) => FLOP_SPOTS.find((s) => s.id === id)!;
const load = (id: string, pot: CalledPot, i: number) => decodeFlop(JSON.parse(readFileSync(`public/flops/${FLOP_SET_ID}/${flopFileName({ id }, pot, i)}.json`, 'utf8')), SAME_SUITS);

describe('report summary', () => {
  it('is made from the shipped flops, every spot and pot (else: run scripts/flop-report.ts)', () => {
    expect(raw.id).toBe(FLOP_SET_ID);
    expect(Object.keys(pots).sort()).toEqual(FLOP_SPOTS.flatMap((s) => s.pots.map((p) => reportKey(s, p))).sort());
    for (const s of FLOP_SPOTS) for (const p of s.pots) {
      const r = unpackReport(pots[reportKey(s, p)]), { lines, flop } = flopReport(load(s.id, p, 3));
      expect(r.flops.length).toBe(flopsOf(p));
      expect(r.lines).toEqual(lines);
      expect(r.flops[3]).toEqual(flop);
      expect(r.lines.some((l) => l.key === leadLine(s, p))).toBe(true);
      for (const f of r.flops) for (const q of f.freq) expect(Math.abs(q.reduce((a, b) => a + b, 0) - 1)).toBeLessThan(0.004);
    }
  });
  it('averages: a type of board and its opposite add up to all flops', () => {
    const r = unpackReport(pots['btn40-srp']), i = r.lines.findIndex((l) => l.key === 'check'), all = average(r, i, r.flops), rows = byType(r, i);
    for (const g of new Set(rows.map((x) => x.group))) {
      const mine = rows.filter((x) => x.group === g);
      expect(mine.reduce((s, x) => s + x.n, 0)).toBe(all.n);
      expect(mine.reduce((s, x) => s + x.n * x.freq[0], 0) / all.n).toBeCloseTo(all.freq[0], 9);
    }
  });
});

describe('who and what', () => {
  it('names the seats and the usual question', () => {
    expect(seatNames(spot('btn40'))).toEqual(['BB', 'BTN']);
    expect(seatNames(spot('sb25'))).toEqual(['SB', 'BB']);
    expect(seatNames(spot('hu40'))).toEqual(['BB', 'SB']); // heads-up the small blind has the button
    expect(leadLine(spot('btn40'), 'srp')).toBe('check');
    expect(leadLine(spot('btn40'), 'threeBetPot')).toBe('');
    expect(leadLine(spot('sb25'), 'srp')).toBe('');
    expect(leadLine(spot('sb25'), 'isoPot')).toBe('check');
    expect(lineTitle('check,bet33', ['BB', 'BTN'])).toBe('BB khi BTN bet 33% pot');
    expect(lineTitle('bet33', ['BB', 'BTN'])).toBe('BTN khi BB bet 33% pot');
  });
  it('types of board', () => {
    const types = (s: string) => BOARD_TYPES.filter((t) => t.is(parseCards(s))).map((t) => t.key);
    expect(types('As 5d 4c')).toEqual(['A', 'unpaired', 'rainbow', 'straight']);
    expect(types('Ks Kd 4s')).toEqual(['K', 'paired', 'two', 'dry']);
    expect(types('9s 8s 2s')).toEqual(['mid', 'unpaired', 'mono', 'dry']);
    expect(straightPossible(parseCards('Ah Kd Tc'))).toBe(true);
    expect(straightPossible(parseCards('Ah Kd 2c'))).toBe(false);
    expect(straightPossible(parseCards('7h 7d 6c'))).toBe(false);
  });
});

describe('walking a flop', () => {
  it('finds a shipped flop under other suits', () => {
    const r = unpackReport(pots['btn40-srp']), f = r.flops[5].flop, other = f.map((c) => mapCard([2, 3, 0, 1], c)).reverse(), hit = sameFlop(r.flops, other)!;
    expect(hit.index).toBe(5);
    expect(f.map((c) => mapCard(hit.suits, c)).sort()).toEqual(other.slice().sort());
    expect(sameFlop(r.flops.slice(0, 5), other)).toBeNull();
  });
  it('leaves out the hands only the flawed bots bring, and gives the next street the hands that got there', () => {
    const f = load('btn40', 'srp', 0), sol = realHands(f.sol);
    for (const hs of sol.hands) for (const h of hs) expect(h.weight === 0 || h.weight > EXTRA_WEIGHT).toBe(true);
    const root = sol.nodes[0], turn = parseCards('7h').find((c) => !f.flop.includes(c)) ?? parseCards('6h')[0];
    if (root.type !== 'decision') throw new Error();
    const path = [0, root.actions.find((a) => a.kind === 'check')!.child], reach = reachAlong(sol, path), r = nextRange(sol, 0, reach[0], [...f.flop, turn])!;
    expect(Math.max(...r)).toBe(1);
    sol.hands[0].forEach(({ cards, weight }) => { if (!weight || cards.includes(turn)) expect(r[comboIndex(...cards)]).toBe(0); });
    expect(nextRange(sol, 0, new Float64Array(reach[0].length), f.flop)).toBeNull();
  });
  it('a limped pot of the player\'s own opens with one size', () => {
    const s = { ranges: [new Array(169).fill(1), new Array(169).fill(1)], pot: 3, stack: 38, oopRaised: false } as unknown as Parameters<typeof ownFlopConfig>[0];
    expect(ownFlopConfig(s, 'limpPot', parseCards('Kd8s5h')).streets!.flop!.betSizes).toEqual([[0.33], [0.33]]);
    expect(ownFlopConfig(s, 'srp', parseCards('Kd8s5h')).streets!.flop!.betSizes[1]).toEqual([0.33, 0.75]);
  });
});

describe('beside the chip solution (QA realism-10)', () => {
  it('finds the same decision in a solution numbered otherwise', () => {
    const { sol } = load('btn40', 'srp', 0), root = sol.nodes[0];
    if (root.type !== 'decision') throw new Error('root');
    const check = root.actions.find((a) => a.kind === 'check')!.child, at = sol.nodes[check];
    if (at.type !== 'decision') throw new Error('ip');
    const path = [0, check, at.actions.find((a) => a.kind === 'bet')!.child], n = sol.nodes.length;
    /** The same tree with its nodes in another order. */
    const move = (i: number) => (i === 0 ? 0 : n - i), nodes = sol.nodes.slice();
    sol.nodes.forEach((x, i) => { nodes[move(i)] = x.type === 'decision' ? { ...x, actions: x.actions.map((a) => ({ ...a, child: move(a.child) })) } : x; });
    expect(samePath(sol, path, { ...sol, nodes })).toEqual(path.map(move));
  });
  it('says which hands the BB does not have', () => {
    const { sol } = load('btn40', 'srp', 0);
    expect(lacks(sol, 0)).toEqual(['pairs']);
    expect(lacks(sol, 1)).toEqual([]);
  });
});
