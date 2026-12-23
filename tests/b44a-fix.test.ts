// QA round B-44a fixes (qa/reports/B-44a/fixer.md).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES, rangeWeight } from '../src/lib/hands';
import {
  calledPot, PREFLOP_REACH_EPS, PreflopGame, PreflopOpenerResult, REALIZATION, solvePreflopOpener, terminalStacks,
} from '../src/lib/preflop';
import { decodeOpener, evaluateDecoded } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import {
  missingNodeText, nodeSolution, noFlatLaterText, PF_KIND_NODE, PF_NARROW_LATER, preflopEquities, preflopReport, PreflopNode, PreflopNodeKind,
  summaryText, villainRanges,
} from '../src/lib/preflopStudy';
import { m } from './helpers';

const COMBOS = HAND_CLASSES.map((h) => h.combos.length);
const bbAnte = (n: number, stackBb: number): PreflopGame => ({ n, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2 });
/** % of hands the responder j plays (call + 3-bet + jam) vs opener k's raise. */
const defence = (r: PreflopOpenerResult, j: number) => {
  const fold = r.vsRaise[j]!.freq[0];
  let s = 0;
  for (let h = 0; h < 169; h++) s += COMBOS[h] * (1 - fold[h]);
  return (100 * s) / 1326;
};

describe('B-44a P-1 / P-2: no stack-off mixture in single-raised pots', () => {
  it('calledPot(stackOff = false) has φ = 0 whatever the SPR; 3-bet / 4-bet pots keep the mixture', () => {
    expect(calledPot(REALIZATION, 2, 14, 2.5, false).phi).toBe(0); // SRP 15bb: SPR ≈ 1.9
    expect(calledPot(REALIZATION, 2, 14, 2.5).phi).toBeGreaterThan(0);
    expect(calledPot(REALIZATION, 15, 60, 2.5).phi).toBeCloseTo(1 - 45 / 32.5 / 3, 12);
  });

  it('the srp terminal does not depend on commitSpr (15bb, SPR ≈ 2.2); the 3-bet pot does', () => {
    const g = bbAnte(8, 15), off = { ...g, realization: { commitSpr: 0 } };
    for (const share of [0, 0.37, 1]) expect(terminalStacks(g, 0, 7, 'srp', share)).toEqual(terminalStacks(off, 0, 7, 'srp', share));
    const g40 = bbAnte(8, 40);
    expect(terminalStacks(g40, 0, 7, 'threeBetPot', 0)).not.toEqual(terminalStacks({ ...g40, realization: { commitSpr: 0 } }, 0, 7, 'threeBetPot', 0));
  });

  it('BB defence at 15 / 18bb: vs BTN in [55, 80]%, vs UTG ≥ 35% (was 41% / 18% at 15bb)', () => {
    for (const S of [15, 18]) {
      const vsBtn = defence(solvePreflopOpener(m, bbAnte(8, S), 5), 7);
      const vsUtg = defence(solvePreflopOpener(m, bbAnte(8, S), 0), 7);
      expect(vsBtn, `${S}bb vs BTN`).toBeGreaterThanOrEqual(55);
      expect(vsBtn, `${S}bb vs BTN`).toBeLessThanOrEqual(80);
      expect(vsUtg, `${S}bb vs UTG`).toBeGreaterThanOrEqual(35);
    }
  }, 30000);

  it('HU BB vs a min-raise defends ≥ 70% at 12 and 15bb (was 65 / 68%)', () => {
    for (const S of [12, 15]) expect(defence(solvePreflopOpener(m, bbAnte(2, S), 0), 1), `${S}bb`).toBeGreaterThanOrEqual(70);
  }, 30000);

  it('SB open-jam share of the RFI does not rise from 20 to 25bb (P-2)', () => {
    const share = (S: number) => {
      const r = solvePreflopOpener(m, bbAnte(8, S), 6);
      const raise = rangeWeight(r.open.freq[1]), jam = rangeWeight(r.open.freq[2]);
      return jam / (raise + jam);
    };
    expect(share(25)).toBeLessThanOrEqual(share(20) + 0.01);
  }, 30000);
});

/** Every vs 3-bet row whose own reach is below ε (or masked) is the argmax of its EVs. */
function brViolations(r: PreflopOpenerResult, mask: (j: number) => Uint8Array | null | undefined): string[] {
  const bad: string[] = [];
  const raise = r.open.freq[r.open.actions.indexOf('raise')];
  for (let j = r.k + 1; j < r.n; j++) {
    const v3 = r.vs3bet[j];
    if (!v3) continue;
    const mk = mask(j);
    for (let h = 0; h < 169; h++) {
      if (!(raise[h] < PREFLOP_REACH_EPS) && !mk?.[h]) continue;
      const pub = v3.freq.findIndex((f) => f[h] === 1);
      const best = Math.max(...v3.ev.map((e) => e[h]));
      if (pub < 0 || best - v3.ev[pub][h] > 1e-9) bad.push(`${r.labels[r.k]} vs ${r.labels[j]} ${HAND_CLASSES[h].label}`);
    }
  }
  return bad;
}

describe('B-44a R-1: best-response vs 3-bet rows use the best continuation at vs 5-bet', () => {
  const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  it('shipped grid (40 / 50 / 60bb): every masked vs 3-bet row is the argmax of its EVs', () => {
    const files = readdirSync(dir).filter((f) => /-s(40|50|60)\.json$/.test(f));
    expect(files.length).toBeGreaterThan(50);
    const bad: string[] = [];
    for (const f of files) {
      const file = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
      for (const o of file.openers) {
        const d = decodeOpener(file, o.k);
        bad.push(...brViolations(evaluateDecoded(m, d), (j) => d.unreached.vs3bet[j]).map((x) => `${f}: ${x}`));
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  }, 60000);

  it('decodeOpener gives unstored rows a valid strategy (pure fold), never all-zero', () => {
    const file = JSON.parse(readFileSync(new URL('pf-bb1-ring-o2-s60.json', dir), 'utf8'));
    const d = decodeOpener(file, 1);
    let checked = 0;
    for (const key of ['vs3bet', 'vs5bet', 'vs4bet', 'vs4betRaise', 'vsResponderJam'] as const) {
      d.profile[key].forEach((rows, j) => {
        const mk = d.unreached[key][j];
        if (!rows || !mk) return;
        for (let h = 0; h < 169; h++) {
          expect(rows.reduce((a, f) => a + f[h], 0)).toBeCloseTo(1, 12);
          if (mk[h]) { expect(rows[0][h]).toBe(1); checked++; }
        }
      });
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('live solve: the same holds', () => {
    for (const [n, k] of [[6, 0], [9, 0]] as const) expect(brViolations(solvePreflopOpener(m, bbAnte(n, 60), k), () => null)).toEqual([]);
  }, 30000);
});

describe('B-44a T-1 / T-2 / R-4 / P-5: a missing node points to a node that exists for the same hero and villain', () => {
  const node = (kind: PreflopNodeKind, k: number, j: number): PreflopNode =>
    kind === 'vs3bet' || kind === 'vs3betJam' || kind === 'vs5bet' ? { kind, hero: k, opener: k, responder: j } : { kind, hero: j, opener: k };
  for (const S of [15, 25, 40]) {
    it(`8-max ${S}bb, every opener / responder`, () => {
      let missing = 0;
      for (let k = 0; k < 7; k++) {
        const r = solvePreflopOpener(m, bbAnte(8, S), k, { maxIterations: 4, target: 0 });
        for (let j = k + 1; j < 8; j++) {
          for (const kind of ['vs3bet', 'vs5bet', 'vs4bet', 'vs4betJam'] as const) {
            const nd = node(kind, k, j);
            if (nodeSolution(r, nd)) continue;
            missing++;
            const hero = r.labels[nd.hero], villain = r.labels[kind === 'vs4bet' || kind === 'vs4betJam' ? k : j];
            const t = missingNodeText({ kind, stackBb: S, hero, villain, threeBet: !!r.vs3bet[j] });
            expect(nodeSolution(r, node(t.target, k, j)), `${kind} k${k} j${j} → ${t.target}`).not.toBeNull();
            // The 3-bettor hero without a small 3-bet is addressed as "bạn (hero)"; otherwise the villain is named.
            expect(t.text).toContain(kind.startsWith('vs4') && !r.vs3bet[j] ? `bạn (${hero})` : villain);
            expect(t.text).not.toMatch(new RegExp(`^${hero} không có`));
          }
        }
      }
      expect(missing).toBeGreaterThan(0);
    }, 30000);
  }

  it('vs 5-bet with a 3-bet but no 4-bet to size points to the hero\'s own all-in on "Gặp 3-bet"', () => {
    const t = missingNodeText({ kind: 'vs5bet', stackBb: 30, hero: 'UTG', villain: 'BTN', threeBet: true });
    expect(t.target).toBe('vs3bet');
    expect(t.text).toMatch(/^Ở 30bb bạn \(UTG\) không có 4-bet nhỏ vs BTN .* khi gặp 3-bet\./);
  });
});

describe('B-44a P-3 / R-3 / U-6: Study copy', () => {
  const r60 = solvePreflopOpener(m, bbAnte(8, 60), 0);
  const eqs = preflopEquities(m, r60);
  it('no-flat note on later nodes names the 3-bettor', () => {
    expect(noFlatLaterText('BTN')).toMatch(/^Range 3-bet của BTN rộng hơn thực tế/);
  });

  it('narrow note on nodes after a raise uses PF_NARROW_LATER on the villain range', () => {
    for (let j = 1; j < 8; j++) {
      for (const kind of ['vs3bet', 'vs5bet'] as const) {
        const nd: PreflopNode = { kind, hero: 0, opener: 0, responder: j };
        if (!nodeSolution(r60, nd)) continue;
        const rep = preflopReport(r60, nd, eqs);
        expect(rep.narrow).toBe(!rep.rare && rep.openerFreq < PF_NARROW_LATER);
      }
    }
  });

  it('summary: states the base, hides 0.0% parts, "không có tay hỗn hợp"', () => {
    const rep = preflopReport(r60, { kind: 'vs3bet', hero: 0, opener: 0, responder: 5 }, eqs);
    expect(summaryText(rep)).toMatch(/^UTG đến đây với \d+\.\d% số tay \(open raise\)\. Trong các tay đó: Defend [\d.]+% = /);
    const fake = {
      node: { kind: 'vs5bet' as const, hero: 0, opener: 0, responder: 5 }, labels: r60.labels, mixed: 0, reach: [], reachFreq: 0.05,
      summary: [{ action: 'fold' as const, size: 0, pct: 30.4, combos: 1 }, { action: 'call' as const, size: 0, pct: 69.6, combos: 1 }],
    };
    expect(summaryText(fake)).toBe('UTG đến đây với 5.0% số tay (open raise rồi 4-bet nhỏ). Trong các tay đó: Call 69.6% · Fold 30.4% · không có tay hỗn hợp');
    const rfi = { node: { kind: 'rfi' as const, hero: 0, opener: 0 }, mixed: 3, summary: [
      { action: 'fold' as const, size: 0, pct: 82, combos: 1087 }, { action: 'raise' as const, size: 2, pct: 18, combos: 239 }, { action: 'allin' as const, size: 60, pct: 0.01, combos: 0.1 },
    ] };
    expect(summaryText(rfi)).toBe('Raise 18.0% (239/1326 combo) · Fold 82.0% · hỗn hợp: 3 loại tay');
  });
});

describe('B-44a F-3: an empty villain range costs no equity pass and still reads NaN', () => {
  it('equities match villainRanges: NaN rows exactly where the range is empty', () => {
    const r = solvePreflopOpener(m, bbAnte(8, 25), 0, { maxIterations: 30, target: 0 });
    const eqs = preflopEquities(m, r);
    for (const kind of Object.keys(PF_KIND_NODE) as (keyof typeof PF_KIND_NODE)[]) {
      const ranges = villainRanges(m, r, kind);
      ranges.forEach((range, j) => {
        const e = eqs[kind][j];
        if (!range) { expect(e).toBeNull(); return; }
        const empty = !range.some((x) => x > 0);
        expect(e!.every((x) => Number.isNaN(x))).toBe(empty);
      });
    }
  });
});
