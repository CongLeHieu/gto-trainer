// The rules and the preflop walk of hands with small raises in the tournament run (docs/TRAINER.md §7.1).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { preflopShape, PreflopNodeSolution, solvePreflopOpener, tableDepth } from '../src/lib/preflop';
import { act, allInHand, Betting, legal, nextStreet, startPreflop } from '../src/lib/play/betting';
import { asPlayed, atKey, LineAct, lineKey } from '../src/lib/play/tableNodes';
import { besideShort } from '../src/lib/preflopStudy';
import { shippedTieMatrix } from './helpers';

const start = (stacks: number[]): Betting => startPreflop(stacks.map((x, p) => (p === stacks.length - 1 ? x - 1 : x)), stacks.map((_, p) => (p === stacks.length - 1 ? 1 : p === stacks.length - 2 ? 0.5 : 0)));
const run = (s: Betting, ...moves: (string | number)[]) => moves.reduce<Betting>((x, m) => act(x, typeof m === 'number' ? { kind: 'raise', to: m } : { kind: m as 'fold' }), s);

describe('betting rules', () => {
  it('goes round the table; the BB may still raise a limped pot', () => {
    let s = run(start([30, 30, 30, 30]), 'fold', 'call', 'call');
    expect(s.turn).toBe(3);
    expect(legal(s)).toMatchObject({ fold: false, check: true, raise: { min: 2, max: 29 } });
    s = act(s, { kind: 'check' });
    expect(s.turn).toBeNull();
    s = nextStreet(s);
    expect(s.turn).toBe(2); // the SB is first after the flop
    expect(legal(s).raise).toEqual({ min: 1, max: 29 });
  });
  it('a raise adds at least the raise before it', () => {
    expect(legal(run(start([30, 30, 30, 30]), 2.2)).raise!.min).toBeCloseTo(3.4, 9);
    expect(legal(run(start([30, 30, 30, 30]), 2.2, 7)).raise!.min).toBeCloseTo(11.8, 9);
    expect(() => run(start([30, 30, 30, 30]), 2.2, 3)).toThrow();
  });
  it('an all-in for less than a raise does not reopen the betting', () => {
    const s = run(start([30, 9, 30, 30]), 7, 9, 'fold', 'fold');
    expect(s.turn).toBe(0);
    expect(legal(s)).toMatchObject({ fold: true, call: 2, raise: null });
    // a player who has not acted yet may raise over it
    expect(legal(run(start([30, 9, 30, 30]), 7, 9)).raise!.min).toBeCloseTo(15, 9);
  });
  it('ends when one is left or nobody can bet', () => {
    expect(run(start([30, 30, 30, 30]), 2.2, 'fold', 'fold', 'fold').turn).toBeNull();
    const s = run(start([20, 30, 30, 30]), 20, 'fold', 'fold', 'call');
    expect(allInHand(s)).toBe(true);
    expect(s.paid[3]).toBeCloseTo(20, 9);
    expect(nextStreet(s).turn).toBeNull();
  });
  it('heads-up the button acts first before the flop and last after it', () => {
    const s = run(start([20, 20]), 'call', 'check');
    expect(nextStreet(s).turn).toBe(1);
  });
  it('chips are conserved over random hands', () => {
    const rand = rng(5);
    for (let t = 0; t < 400; t++) {
      const stacks = Array.from({ length: 2 + Math.floor(rand() * 7) }, () => 3 + Math.floor(rand() * 40));
      let s = start(stacks), turns = 0;
      for (let street = 0; street < 4; street++) {
        while (s.turn !== null) {
          const can = legal(s), x = rand();
          s = act(s, can.raise && x < 0.3 ? { kind: 'raise', to: can.raise.min + (can.raise.max - can.raise.min) * (rand() < 0.3 ? 1 : rand() * 0.3) } : can.check ? { kind: 'check' } : x < 0.6 ? { kind: 'fold' } : { kind: 'call' });
          expect(++turns).toBeLessThan(400);
        }
        expect(s.inHand.some(Boolean)).toBe(true);
        s.behind.forEach((b, p) => expect(b + s.paid[p] + (p === stacks.length - 1 ? 1 : 0)).toBeCloseTo(stacks[p], 6));
        // everybody still in has matched the bet or is all-in
        const top = Math.max(...s.bet);
        s.inHand.forEach((x, p) => { if (x && s.inHand.filter(Boolean).length > 1) expect(s.bet[p] > top - 1e-6 || s.behind[p] < 1e-6).toBe(true); });
        s = nextStreet(s);
      }
    }
  });
});

describe('decisions of the solution', () => {
  it('every line with at most three players is found, with its raise sizes', () => {
    const stacks = [38, 31, 45, 27, 52, 35], g = { n: 6, stackBb: 45, stacks, ante: { type: 'bb' as const, amount: 1 }, openBb: 2.2 };
    const res = solvePreflopOpener(shippedTieMatrix(), g, 2, { maxIterations: 10 });
    const rand = rng(9), names = new Set<string>();
    for (let t = 0; t < 4000; t++) {
      let s = run(start(stacks), 'fold', 'fold');
      const line: LineAct[] = [];
      while (s.turn !== null) {
        const seat = s.turn, key = lineKey(line, seat), node = key ? atKey(res, key) : null;
        if (new Set([...line.map((x) => x.seat), seat]).size > 3) break;
        expect(node, `${JSON.stringify(line)} ${seat} ${key}`).toBeTruthy();
        names.add(key!.split(':')[0]);
        const a = Math.floor(rand() * node!.actions.length), kind = node!.actions[a], can = legal(s);
        if (kind !== 'fold') line.push({ seat, kind });
        s = act(s, kind === 'fold' ? { kind } : kind === 'call' ? { kind: can.check ? 'check' : 'call' } : { kind: 'raise', to: kind === 'allin' ? can.raise!.max : node!.sizes[a] });
      }
    }
    expect(names.size).toBeGreaterThan(20);
  });
});

describe('rules found by the realism round 6', () => {
  it('a blind who covers the all-in of the last player left has nothing to decide', () => {
    let s = startPreflop([20, 20, 20, 0.4], [0, 0, 0.5, 0.4]);
    s = act(s, { kind: 'fold' });
    s = act(s, { kind: 'fold' });
    expect(s.turn).toBeNull();
  });
  it('short all-ins that add up to a full raise open the betting again', () => {
    // opens to 2.5, all-in 3.5, all-in 4.4: 1.9 more than his bet, a full raise is 1.5
    let s = startPreflop([40, 3.5, 4.4, 30, 30], [0, 0, 0, 0.5, 1]);
    s = act(s, { kind: 'raise', to: 2.5 });
    s = act(s, { kind: 'raise', to: 3.5 });
    const once = s;
    s = act(s, { kind: 'raise', to: 4.4 });
    for (let i = 0; i < 2; i++) s = act(s, { kind: s.turn === 3 ? 'call' : 'fold' });
    expect(s.turn).toBe(0);
    expect(legal(s).raise).not.toBeNull();
    let t = once;
    for (let i = 0; i < 3; i++) t = act(t, { kind: t.turn === 3 ? 'call' : 'fold' });
    expect(t.turn).toBe(0);
    expect(legal(t).raise).toBeNull();
  });
});

it('a short blind who folded is not counted as all-in beside the 3-bet or the jam, one who came in is', () => {
  const stacks = [30, 30, 30, 40, 40, 2.5], g = { n: 6, stackBb: 40, stacks, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
  const raw = solvePreflopOpener(shippedTieMatrix(), g, 3, { maxIterations: 100 }), res = besideShort(raw);
  const line = (kind: LineAct['kind']): LineAct[] => [{ seat: 3, kind: 'raise' }, { seat: 4, kind }];
  const at = (x: typeof res, kind: LineAct['kind']) => atKey(x, lineKey(line(kind), 3)!);
  expect(res.beside!.threeBet[4]).toBe(5); // else this table tests nothing
  expect(at(res, 'raise')).not.toBe(at(raw, 'raise'));
  expect(at(asPlayed(res, 4, null), 'raise')).toBe(at(raw, 'raise'));
  expect(at(asPlayed(res, 4, null), 'allin')).toBe(at(raw, 'allin'));
  expect(at(asPlayed(res, 4, 5), 'raise')).toBe(raw.extra!['vs3bet+5:4']);
  expect(asPlayed(res, 4, null).beside!.threeBet[4]).toBeNull();
  expect(at(asPlayed(raw, 4, 5), 'raise')).toBe(raw.extra!['vs3bet+5:4']);
});

it('what a decision offers is known without solving it, for every decision of the solution', () => {
  const ante = { type: 'bb' as const, amount: 1 };
  for (const [stacks, k] of [[[38, 31, 45, 27, 52, 35], 2], [[30, 30, 30, 40, 40, 2.5], 3], [[14, 60, 22], 0], [[18, 25], 0]] as const) {
    const g = { n: stacks.length, stackBb: tableDepth(stacks), stacks: [...stacks], ante, openBb: 2.2, sbLimp: true };
    const rows = (x: unknown): unknown => (Array.isArray(x) ? x.map(rows) : x && typeof x === 'object' ? ('actions' in x ? [(x as PreflopNodeSolution).actions, (x as PreflopNodeSolution).sizes] : Object.fromEntries(Object.entries(x).map(([key, y]) => [key, rows(y)]))) : typeof x === 'number' ? 0 : x);
    expect(rows(preflopShape(g, k))).toEqual(rows({ ...solvePreflopOpener(shippedTieMatrix(), g, k, { maxIterations: 2 }), converged: false }));
  }
});
