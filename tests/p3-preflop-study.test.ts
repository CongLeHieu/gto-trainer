// Phase 3 batch 1a (B-42): preflop Study node logic and report (src/lib/preflopStudy.ts).
import { describe, expect, it } from 'vitest';
import { solvePreflopOpener } from '../src/lib/preflop';
import {
  actionLabel, BEST_TIE_BB, defaultOpenerOf, fmtEvBb, nodeTitle, openerRanges, preflopEquities, preflopGameFromSettings, preflopNode, preflopReport,
  PreflopNodeKind, settingsHeroPosition, summaryText,
} from '../src/lib/preflopStudy';
import { callProb, RARE_NODE } from '../src/lib/chips';
import { positionLabels } from '../src/lib/pushfoldMulti';
import { defaultSettings, sitePreset, withTableSize } from '../src/lib/tournament';
import { HAND_CLASSES } from '../src/lib/hands';
import { idx, m, sum } from './helpers';

const N = 169;

describe('preflop study: game and node from the settings', () => {
  it('game: table size, antes and open size of the settings, uniform stack', () => {
    expect(preflopGameFromSettings(defaultSettings(), 25)).toEqual({ n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true });
    const wpt = preflopGameFromSettings(sitePreset('wpt'), 40);
    expect(wpt).toEqual({ n: 9, stackBb: 40, ante: { type: 'classic', amount: 0.125 }, openBb: 2.2 });
  });

  it('settings hero: seat 1 with the button on seat 1 is the BTN; a seat not at the table falls back to the BTN', () => {
    expect(settingsHeroPosition(defaultSettings(), 8)).toBe(5);
    expect(settingsHeroPosition({ ...defaultSettings(), heroSeat: 2 }, 8)).toBe(6); // SB
    expect(settingsHeroPosition({ ...defaultSettings(), heroSeat: 9 }, 8)).toBe(5);
    expect(settingsHeroPosition(withTableSize(defaultSettings(), 2), 2)).toBe(0); // HU: the button is the SB
  });

  it('node clamping for every table size; default opener = the position before the hero (BB: the BTN; vs a jam: the SB, B-63)', () => {
    for (const n of [2, 6, 7, 8, 9]) {
      for (const kind of ['rfi', 'vsRaise', 'vsJam'] as PreflopNodeKind[]) {
        for (let fromBb = -1; fromBb <= n + 1; fromBb++) {
          for (const opener of [null, -2, 0, 1, 3, n + 2]) {
            const node = preflopNode(n, { kind, heroFromBb: fromBb, openerFromBb: opener }, n - 3);
            expect(node.kind).toBe(kind);
            if (kind === 'rfi') {
              expect(node.hero).toBeGreaterThanOrEqual(0);
              expect(node.hero).toBeLessThanOrEqual(n - 2);
              expect(node.opener).toBe(node.hero);
            } else {
              expect(node.hero).toBeGreaterThanOrEqual(1);
              expect(node.hero).toBeLessThanOrEqual(n - 1);
              expect(node.opener).toBeGreaterThanOrEqual(0);
              expect(node.opener).toBeLessThan(node.hero);
              if (opener === null) expect(node.opener).toBe(defaultOpenerOf(n, kind, node.hero)); // B-63: vs a jam the BB faces the SB
            }
          }
        }
      }
    }
    expect(preflopNode(8, { kind: 'vsRaise', heroFromBb: 0, openerFromBb: null }, 5)).toEqual({ kind: 'vsRaise', hero: 7, opener: 5 }); // BB vs BTN
    expect(preflopNode(8, { kind: 'vsJam', heroFromBb: 2, openerFromBb: null }, 5)).toEqual({ kind: 'vsJam', hero: 5, opener: 4 }); // BTN vs CO
    expect(preflopNode(2, { kind: 'vsRaise', heroFromBb: null, openerFromBb: null }, 0)).toEqual({ kind: 'vsRaise', hero: 1, opener: 0 }); // HU
    expect(preflopNode(8, { kind: 'rfi', heroFromBb: 0, openerFromBb: null }, 5)).toEqual({ kind: 'rfi', hero: 6, opener: 6 }); // BB → SB
    expect(preflopNode(8, { kind: 'rfi', heroFromBb: null, openerFromBb: null }, 5)).toEqual({ kind: 'rfi', hero: 5, opener: 5 });
  });
});

describe('preflop study: node report', () => {
  const g = { n: 8, stackBb: 25, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
  const btn = solvePreflopOpener(m, g, 5);
  const utg = solvePreflopOpener(m, g, 0);
  const eqs = preflopEquities(m, btn);

  it('rows sum to 1 after rounding, fold EV = 0, best = argmax EV up to a tie, summary combos sum to 1326, mixed count', () => {
    for (const node of [{ kind: 'rfi', hero: 5, opener: 5 }, { kind: 'vsRaise', hero: 7, opener: 5 }, { kind: 'vsJam', hero: 6, opener: 5 }] as const) {
      const r = preflopReport(btn, node, eqs);
      for (let h = 0; h < N; h++) {
        expect(Math.abs(sum(r.freq.map((f) => f[h])) - 1)).toBeLessThanOrEqual(1e-9);
        for (const f of r.freq) expect(f[h] * 1000).toBeCloseTo(Math.round(f[h] * 1000), 6);
        expect(r.evVsFold[r.actions.indexOf('fold')][h]).toBe(0);
        const evs = r.evVsFold.map((e) => e[h]);
        // the top EV, or one within a tie of it that the solver plays at least as often (realism-2 D-5)
        const top = evs.indexOf(Math.max(...evs));
        // (from 20bb the BB's big pairs are not told to jam within 0.2bb of a small raise, critic P-4)
        expect(evs[top] - evs[r.best[h]]).toBeLessThan(node.kind === 'vsRaise' && r.actions[top] === 'allin' ? 0.2 : BEST_TIE_BB);
        if (r.best[h] !== top && evs[top] - evs[r.best[h]] < BEST_TIE_BB) expect(r.freq[r.best[h]][h]).toBeGreaterThanOrEqual(r.freq[top][h]);
      }
      expect(sum(r.summary.map((s) => s.combos))).toBeCloseTo(1326, 6);
      expect(sum(r.summary.map((s) => s.pct))).toBeCloseTo(100, 6);
      const mixed = HAND_CLASSES.filter((h) => r.freq.every((f) => f[h.index] < 0.9)).length;
      expect(r.mixed).toBe(mixed);
      expect(r.rare).toBe(false);
    }
  });

  it('equity vs the opener range (preflopEquities, computed in the worker): in [0, 1] on facing nodes, none for RFI or without it', () => {
    expect(preflopReport(btn, { kind: 'rfi', hero: 5, opener: 5 }, eqs).equityVsOpener).toBeNull();
    for (const node of [{ kind: 'vsRaise', hero: 7, opener: 5 }, { kind: 'vsJam', hero: 7, opener: 5 }, { kind: 'vsRaise', hero: 6, opener: 5 }] as const) {
      const r = preflopReport(btn, node, eqs);
      for (const e of r.equityVsOpener!) { expect(e).toBeGreaterThanOrEqual(0); expect(e).toBeLessThanOrEqual(1); }
      expect(preflopReport(btn, node).equityVsOpener).toBeNull();
    }
    // AA vs any opening range is a big favourite; 72o an underdog.
    const r = preflopReport(btn, { kind: 'vsRaise', hero: 7, opener: 5 }, eqs);
    expect(r.equityVsOpener![idx('AA')]).toBeGreaterThan(0.8);
    expect(r.equityVsOpener![idx('72o')]).toBeLessThan(0.4);
    expect(eqs.vsRaise.slice(0, 6).every((x) => x === null)).toBe(true);
  });

  it('opener ranges (built seat by seat) = raise / jam frequency × Π P(each responder between folds)', () => {
    for (const kind of ['vsRaise', 'vsJam'] as const) {
      const ranges = openerRanges(m, utg, kind);
      expect(ranges[0]).toBeNull();
      const a = utg.open.actions.indexOf(kind === 'vsJam' ? 'allin' : 'raise');
      for (let j = 1; j < 8; j++) {
        for (const h of [idx('AA'), idx('KQs'), idx('72o')]) {
          let p = utg.open.freq[a][h];
          for (let d = 1; d < j; d++) p *= callProb(m, h, utg[kind][d]!.freq[0]);
          expect(ranges[j]![h]).toBeCloseTo(p, 12);
        }
      }
    }
  });

  it('rare node: the opener (almost) never jams (UTG at 25bb) → rare, with his frequency', () => {
    const r = preflopReport(utg, { kind: 'vsJam', hero: 7, opener: 0 });
    expect(r.openerFreq).toBeLessThan(RARE_NODE);
    expect(r.rare).toBe(true);
    expect(preflopReport(utg, { kind: 'vsRaise', hero: 7, opener: 0 }).rare).toBe(false);
  });

  it('texts: titles, action labels with sizes, summaries, signed EVs', () => {
    const rfi = preflopReport(btn, { kind: 'rfi', hero: 5, opener: 5 }, eqs);
    expect(nodeTitle(rfi)).toBe('BTN open (RFI) — 25bb — chipEV');
    const vr = preflopReport(btn, { kind: 'vsRaise', hero: 7, opener: 5 }, eqs);
    expect(nodeTitle(vr)).toBe('BB vs BTN open 2bb — 25bb — chipEV');
    expect(nodeTitle(preflopReport(btn, { kind: 'vsJam', hero: 7, opener: 5 }, eqs))).toBe('BB vs BTN shove — 25bb — chipEV');
    expect(rfi.actions.map((a, i) => actionLabel('rfi', a, rfi.sizes[i]))).toEqual(['Fold', 'Raise 2bb', 'All-in 25bb']);
    expect(vr.actions.map((a, i) => actionLabel('vsRaise', a, vr.sizes[i]))).toEqual(['Fold', 'Call', '3-bet 8bb', 'All-in 24bb']);
    expect(summaryText(rfi)).toMatch(/^Raise [\d.]+% \(\d+\/1326 combo\) · All-in [\d.]+% · Fold [\d.]+% · hỗn hợp: \d+ loại tay$/);
    expect(summaryText(vr)).toMatch(/^Defend [\d.]+% = Call [\d.]+% · 3-bet [\d.]+% · All-in [\d.]+% · Fold [\d.]+% · hỗn hợp: \d+ loại tay$/);
    expect(fmtEvBb(0.523)).toBe('+0.52bb');
    expect(fmtEvBb(-1.2)).toBe('−1.20bb');
    expect(fmtEvBb(NaN)).toBe('—');
    expect(positionLabels(8)[vr.node.opener]).toBe('BTN');
  });
});
