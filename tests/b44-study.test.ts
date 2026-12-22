// B-44 (PREFLOP.md §9.3): Preflop Study nodes after a raise — vs 3-bet / 3-bet shove / 4-bet / 4-bet shove / 5-bet shove.
import { describe, expect, it } from 'vitest';
import { rangeWeight } from '../src/lib/hands';
import { PreflopGame, solvePreflopOpener } from '../src/lib/preflop';
import {
  actionLabel, defaultResponder, heroNote, heroReach, isOpenerHero, keepVillain, missingNodeText, nodeSolution, nodeTitle, PF_FACING_KINDS,
  PF_KIND_NODE, preflopEquities, preflopNode, preflopReport, PreflopNodeKind, rareText, summaryText, villainRanges,
} from '../src/lib/preflopStudy';
import { idx, m } from './helpers';

const g60: PreflopGame = { n: 8, stackBb: 60, ante: { type: 'bb', amount: 1 }, openBb: 2 };
const res = solvePreflopOpener(m, g60, 0); // UTG 60bb: 4-bet to size vs every responder
const eqs = preflopEquities(m, res);
const choice = (kind: PreflopNodeKind, patch: { heroFromBb?: number | null; openerFromBb?: number | null; villainFromBb?: number | null } = {}) =>
  ({ kind, heroFromBb: 7, openerFromBb: null, villainFromBb: null, ...patch });

describe('B-44 Study: node positions', () => {
  it('opener-hero kinds: hero UTG..SB, responder after him (default BTN, else BB); responder-hero kinds: as facing an open', () => {
    expect(['rfi', 'vs3bet', 'vs3betJam', 'vs5bet'].every((k) => isOpenerHero(k as PreflopNodeKind))).toBe(true);
    expect(isOpenerHero('vs4bet') || isOpenerHero('vs4betJam')).toBe(false);
    expect(defaultResponder(8, 0)).toBe(5);
    expect(defaultResponder(8, 5)).toBe(7);
    expect(defaultResponder(2, 0)).toBe(1);
    expect(preflopNode(8, choice('vs3bet'), 0)).toEqual({ kind: 'vs3bet', hero: 0, opener: 0, responder: 5 });
    // A picked responder before (or at) the hero is clamped after him; BB asked as an opener → SB.
    expect(preflopNode(8, choice('vs5bet', { heroFromBb: 2, villainFromBb: 4 }), 0)).toEqual({ kind: 'vs5bet', hero: 5, opener: 5, responder: 6 });
    expect(preflopNode(8, choice('vs3bet', { heroFromBb: 0 }), 0)).toMatchObject({ hero: 6, responder: 7 });
    expect(heroNote(8, 'vs3bet', 7, 6)).toBe('BB không open → SB');
    // vs 4-bet: the hero is the 3-bettor, the opener before him.
    expect(preflopNode(8, choice('vs4bet', { heroFromBb: 2, openerFromBb: 7 }), 0)).toEqual({ kind: 'vs4bet', hero: 5, opener: 0 });
    expect(keepVillain({ villainFromBb: 0 }, 3)).toBe(0);
    expect(keepVillain({ villainFromBb: 3 }, 3)).toBeNull();
  });
});

describe('B-44 Study: reports of the new nodes (8-max 60bb UTG)', () => {
  const j = 5;
  it('every later kind maps to the solved node of responder j, with its actions', () => {
    for (const kind of PF_FACING_KINDS) {
      const node = isOpenerHero(kind) ? { kind, hero: 0, opener: 0, responder: j } : { kind, hero: j, opener: 0 };
      expect(nodeSolution(res, node)).toBe(res[PF_KIND_NODE[kind]][j]);
    }
    expect(nodeSolution(res, { kind: 'vs3bet', hero: 0, opener: 0, responder: j })!.actions).toEqual(['fold', 'call', 'raise', 'allin']);
    expect(actionLabel('vs3bet', 'raise', 15)).toBe('4-bet 15bb');
    expect(actionLabel('vs4bet', 'allin', 60)).toBe('All-in 60bb');
  });

  it('vs 3-bet: shares of the opener\'s raising range, title with the 3-bet size, equity vs the 3-bet range', () => {
    const node = { kind: 'vs3bet' as const, hero: 0, opener: 0, responder: j };
    const r = preflopReport(res, node, eqs);
    expect(r.reach).not.toBeNull();
    expect(r.reachFreq).toBeCloseTo(rangeWeight(res.open.freq[1]), 12);
    expect(r.summary.reduce((a, s) => a + s.pct, 0)).toBeCloseTo(100, 6);
    expect(r.summary.reduce((a, s) => a + s.combos, 0)).toBeCloseTo(1326 * r.reachFreq, 6);
    expect(nodeTitle(r)).toBe('UTG vs BTN 3-bet 6bb — 60bb — chipEV');
    expect(summaryText(r)).toMatch(/^UTG đến đây với \d+\.\d% số tay \(open raise\)\. Trong các tay đó: Defend /);
    expect(r.rare).toBe(false);
    expect(Number.isFinite(r.equityVsOpener![idx('AA')])).toBe(true);
    expect(r.equityVsOpener![idx('AA')]).toBeGreaterThan(0.75);
  });

  it('vs 4-bet / 4-bet shove (hero = the 3-bettor) and vs 5-bet shove (hero = the opener)', () => {
    const r4 = preflopReport(res, { kind: 'vs4bet', hero: j, opener: 0 }, eqs);
    expect(nodeTitle(r4)).toBe('BTN vs UTG 4-bet 15bb — 60bb — chipEV');
    expect(r4.actions).toEqual(['fold', 'call', 'allin']);
    expect(r4.reach).toEqual(heroReach(res, { kind: 'vs4bet', hero: j, opener: 0 }));
    expect(nodeTitle(preflopReport(res, { kind: 'vs4betJam', hero: j, opener: 0 }, eqs))).toBe('BTN vs UTG 4-bet shove — 60bb — chipEV');
    const r5 = preflopReport(res, { kind: 'vs5bet', hero: 0, opener: 0, responder: j }, eqs);
    expect(nodeTitle(r5)).toBe('UTG vs BTN 5-bet shove — 60bb — chipEV');
    // KK calls a 5-bet jam.
    expect(r5.freq[1][idx('KK')]).toBeGreaterThan(0.99);
    // The villain's range at vs 5-bet: j's 3-bet × his 5-bet jam.
    const v = villainRanges(m, res, 'vs5bet')[j]!;
    expect(r5.openerFreq).toBeCloseTo(rangeWeight(v), 12);
  });

  it('a node the sub-game does not have: no 4-bet to size at 30bb (message names the 4-bet shove node)', () => {
    const r30 = solvePreflopOpener(m, { ...g60, stackBb: 30 }, 0, { maxIterations: 20, target: 0 });
    expect(nodeSolution(r30, { kind: 'vs4bet', hero: 5, opener: 0 })).toBeNull();
    expect(nodeSolution(r30, { kind: 'vs5bet', hero: 0, opener: 0, responder: 5 })).toBeNull();
    expect(missingNodeText({ kind: 'vs4bet', stackBb: 30, hero: 'BTN', villain: 'UTG', threeBet: true })).toMatchObject({ target: 'vs4betJam', targetLabel: 'Gặp 4-bet shove' });
    expect(missingNodeText({ kind: 'vs3bet', stackBb: 15, hero: 'UTG', villain: 'BB', threeBet: false }).text).toMatch(/^BB không có 3-bet nhỏ ở 15bb/);
  });

  it('rare text names the hero when he (almost) never gets here, else the villain', () => {
    const base = { node: { kind: 'vs4bet' as const, hero: 5, opener: 0 }, labels: res.labels, stackBb: 60 };
    expect(rareText({ ...base, openerFreq: 0.02, reachFreq: 0.0002 })).toMatch(/^BTN gần như không 3-bet nhỏ/);
    expect(rareText({ ...base, openerFreq: 0.0002, reachFreq: 0.05 })).toMatch(/^UTG gần như không 4-bet/);
  });
});
