// B-45 tester (QA round B-45): edge cases of the preflop drill 15–60bb not covered by b45-drill-preflop.test.ts —
// node enumeration and seat stories at every table size (HU..9-max), config parsing edge values, dealing fallbacks,
// scoring invariants, and a sweep of real shipped-grid sub-games (texts never show NaN / undefined, keys unique).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { positionLabels } from '../src/lib/chips';
import {
  ACTION_KEYS, actionLabels, candidateNodes, dealPreflop, defaultPfdConfig, drawNode, nodesOfKind, parsePfdConfig, pfdConfigErrors, pfdNotes,
  pfdPrompt, PfdSizes, pfdSizes, PFD_KINDS, PFD_STACKS, reached, sameNode, scorePreflop, seatStates, usableReport,
} from '../src/lib/drillPreflop';
import { HAND_CLASSES } from '../src/lib/hands';
import { PREFLOP_REACH_EPS } from '../src/lib/preflop';
import { decodeOpener, evaluateDecoded } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { isCallKind, isLimpKind, isOpenerHero, preflopEquities, PreflopNodeKind, responderOf } from '../src/lib/preflopStudy';
import { m } from './helpers';

const KINDS = PFD_KINDS.map(([k]) => k);
const TABLES = [2, 3, 4, 5, 6, 7, 8, 9];
const Z: PfdSizes = { open: 2, squeeze: 8, threeBet: 6, fourBet: 15, openerAllIn: 40, responderAllIn: 39.5, iso: 3 };

describe('B-45 edge: nodes at every table size', () => {
  it('counts: RFI n − 1 nodes, facing kinds n(n − 1)/2 (opener < responder), SB-limp kinds 1, kinds after a cold call n(n − 1)(n − 2)/6, all distinct', () => {
    for (const n of TABLES) {
      for (const kind of KINDS) {
        const xs = nodesOfKind(n, kind);
        expect(xs).toHaveLength(kind === 'rfi' ? n - 1 : isLimpKind(kind) ? 1 : isCallKind(kind) ? (n * (n - 1) * (n - 2)) / 6 : (n * (n - 1)) / 2);
        for (const x of xs) {
          expect(x.kind).toBe(kind);
          expect(x.opener).toBeGreaterThanOrEqual(0);
          expect(x.opener).toBeLessThan(n - 1); // the BB never opens
          if (kind !== 'rfi') {
            const j = responderOf(x);
            expect(j).toBeGreaterThan(x.opener);
            expect(j).toBeLessThan(n);
            expect(x.hero).toBe(isOpenerHero(kind) ? x.opener : isCallKind(kind) && x.hero === x.caller ? x.caller : j);
          }
        }
        for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) expect(sameNode(xs[i], xs[j])).toBe(false);
      }
    }
  });

  it('heads-up: RFI is the SB only; every facing node is SB (0) vs BB (1)', () => {
    expect(nodesOfKind(2, 'rfi')).toEqual([{ kind: 'rfi', hero: 0, opener: 0 }]);
    for (const kind of KINDS.slice(1).filter((k) => !isCallKind(k))) {
      const [x] = nodesOfKind(2, kind);
      expect(x.opener).toBe(0);
      expect(responderOf(x)).toBe(1);
    }
  });

  it('candidateNodes: exactly the enabled nodes of the opener sub-game, the draw first, each once', () => {
    const rand = rng(3);
    for (const n of [2, 6, 9]) {
      for (let i = 0; i < 40; i++) {
        const kinds = KINDS.filter(() => rand() < 0.5);
        if (!kinds.length || (n === 2 && kinds.some(isCallKind))) continue; // heads-up nobody is left to call
        const first = drawNode(n, { kinds }, rand);
        const c = candidateNodes(n, { kinds }, first, rand);
        const expected = kinds.flatMap((k) => nodesOfKind(n, k)).filter((x) => x.opener === first.opener);
        expect(c).toHaveLength(expected.length);
        expect(sameNode(c[0], first)).toBe(true);
        for (const e of expected) expect(c.filter((x) => sameNode(x, e))).toHaveLength(1);
      }
    }
  });

  it('drawNode: the kind is uniform among the enabled kinds (not weighted by node count)', () => {
    const rand = rng(99);
    let rfi = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) if (drawNode(9, { kinds: ['rfi', 'vs3bet'] }, rand).kind === 'rfi') rfi++;
    expect(rfi / N).toBeGreaterThan(0.45);
    expect(rfi / N).toBeLessThan(0.55);
  });
});

describe('B-45 edge: seat states and prompts for every node (HU..9-max)', () => {
  it('one hero seat; the opener / responder seats tell what they did; nobody before the opener is still to act', () => {
    for (const n of TABLES) {
      for (const kind of KINDS) {
        for (const node of nodesOfKind(n, kind)) {
          const s = seatStates(n, node, Z);
          expect(s).toHaveLength(n);
          expect(s.filter((x) => x.cls === 'hero')).toHaveLength(1);
          expect(s[node.hero].cls).toBe('hero');
          for (let p = 0; p < node.opener; p++) expect(s[p].text).toBe('fold');
          const villains = [node.opener, node.caller, responderOf(node)].filter((p) => p !== undefined && p !== node.hero);
          if (kind !== 'rfi') expect(villains.some((p) => ['raise', 'shove'].includes(s[p!].cls)), kind).toBe(true);
          // Only facing the open (hero = responder) may seats behind the hero still be waiting; after a 3-bet nobody waits.
          const waiting = s.map((x, p) => (x.cls === 'wait' ? p : -1)).filter((p) => p >= 0);
          if (kind === 'rfi' || kind === 'vsRaise' || kind === 'vsJam' || kind === 'vsCall' || kind === 'coldJam') expect(waiting.every((p) => p > node.hero)).toBe(true);
          else expect(waiting).toEqual([]);
          for (const x of s) expect(x.text).not.toMatch(/NaN|undefined/);
        }
      }
    }
  });

  it('prompt names the hero position and the stack, never NaN / undefined, ends with a question', () => {
    for (const n of TABLES) {
      const L = positionLabels(n);
      for (const kind of KINDS) {
        for (const node of nodesOfKind(n, kind)) {
          const t = pfdPrompt(n, node, Z, 40);
          expect(t).not.toMatch(/NaN|undefined/);
          expect(t).toContain(L[node.hero]);
          expect(t).toMatch(/\?$/);
          expect(t[0]).toBe(t[0].toUpperCase());
        }
      }
    }
  });

  // QA B-45 P-5: the no-limp note also in HU (the button never limps there either), worded from the node's actions.
  it('notes: the no-limp note only at the SB / HU button RFI', () => {
    for (const n of TABLES) {
      for (const kind of KINDS) {
        for (const node of nodesOfKind(n, kind)) {
          const notes = pfdNotes(n, node, ['fold', 'call', 'raise', 'allin'], 25);
          const sb = notes.some((x) => /không limp/.test(x));
          expect(sb).toBe((kind === 'rfi' && node.hero === n - 2) || (n > 2 && (kind === 'vsRaise' || kind === 'vsJam') && node.opener === n - 2));
        }
      }
    }
  });
});

describe('B-45 edge: config parsing', () => {
  const d = defaultPfdConfig();
  it('kinds / stacks keep the canonical order and drop duplicates, whatever the stored order', () => {
    const c = parsePfdConfig({ kinds: ['vs5bet', 'rfi', 'rfi', 'vs3bet'], stacks: [60, 15, 60, 25] })!;
    expect(c.kinds).toEqual(['rfi', 'vs3bet', 'vs5bet']);
    expect(c.stacks).toEqual([15, 25, 60]);
  });
  it('bad scalars fall back to defaults: model, hardShare NaN / negative / > 1 / string', () => {
    expect(parsePfdConfig({ model: 'ICM' })!.model).toBe('chipEV');
    for (const hs of [NaN, -0.1, 1.01, '0.5', null, Infinity]) expect(parsePfdConfig({ hardShare: hs })!.hardShare).toBe(d.hardShare);
    expect(parsePfdConfig({ hardShare: 0 })!.hardShare).toBe(0);
    expect(parsePfdConfig({ hardShare: 1 })!.hardShare).toBe(1);
  });
  it('non-array kinds / stacks mean "all"; arrays with nothing usable mean "invalid" (null)', () => {
    expect(parsePfdConfig({ kinds: 'rfi', stacks: 25 })).toEqual(d);
    expect(parsePfdConfig({ stacks: ['25', 25.0001] })).toBeNull();
    expect(parsePfdConfig(null)).toBeNull();
    expect(parsePfdConfig([])).toEqual(d); // an array is an object without fields: defaults
  });
  it('errors: NaN hardShare and unknown kinds are invalid; every grid stack alone is valid', () => {
    expect(pfdConfigErrors({ ...d, hardShare: NaN })).toHaveLength(1);
    expect(pfdConfigErrors({ ...d, kinds: ['rfi', 'bogus' as PreflopNodeKind] })).toHaveLength(1);
    for (const s of PFD_STACKS) expect(pfdConfigErrors({ ...d, stacks: [s] })).toEqual([]);
    expect(PFD_STACKS[0]).toBe(15);
    expect(PFD_STACKS[PFD_STACKS.length - 1]).toBe(60);
  });
});

describe('B-45 edge: dealing and scoring without a solve (synthetic report)', () => {
  // 3 actions; reach: only AA (idx 0 in HAND_CLASSES order? use first and last classes) and one more class reached.
  const N = 169;
  const reach = new Array(N).fill(0);
  reach[0] = 1; reach[100] = 0.5; reach[168] = PREFLOP_REACH_EPS / 2; // the last is below the reach threshold
  const r = {
    reach,
    freq: [new Array(N).fill(1), new Array(N).fill(0), new Array(N).fill(0)],
    evVsFold: [new Array(N).fill(0), new Array(N).fill(-5), new Array(N).fill(-10)],
    best: new Array(N).fill(0),
  };
  it('no close decision + share 1 → falls back to the natural weights, never marked hard, only reached classes', () => {
    const rand = rng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) {
      const x = dealPreflop(r, 1, rand, []);
      expect(x.hard).toBe(false);
      expect(reached(r, x.cls)).toBe(true);
      seen.add(x.cls);
      const [a, b] = x.cards;
      expect(a).not.toBe(b);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 100]);
  });
  it('share 0 never marks a deal hard even with close classes', () => {
    const rand = rng(6);
    for (let i = 0; i < 200; i++) expect(dealPreflop(r, 0, rand, [0, 100]).hard).toBe(false);
  });
  it('a first decision (reach null) can deal every class, weighted by combos (pairs rarer than offsuit)', () => {
    const rand = rng(8);
    const r0 = { ...r, reach: null };
    const cnt = { pair: 0, suited: 0, off: 0 };
    for (let i = 0; i < 6000; i++) {
      const h = HAND_CLASSES[dealPreflop(r0, 0, rand, []).cls];
      cnt[h.combos.length === 6 ? 'pair' : h.combos.length === 4 ? 'suited' : 'off']++;
    }
    // 78 / 312 / 936 of 1326 combos
    expect(cnt.pair / 6000).toBeGreaterThan(0.04);
    expect(cnt.pair / 6000).toBeLessThan(0.08);
    expect(cnt.off / 6000).toBeGreaterThan(0.66);
  });
  it('score: loss = EV(best) − EV(chosen) ≥ 0, stake = EV(best) − EV(worst); invalid index throws', () => {
    const s = scorePreflop(r, 0, 2);
    expect(s.lossBb).toBe(10);
    expect(s.stakeBb).toBe(10);
    expect(s.grade).toBe('blunder');
    expect(scorePreflop(r, 0, 1).lossBb).toBe(5);
    expect(() => scorePreflop(r, 0, -1)).toThrow();
    expect(() => scorePreflop(r, 0, 3)).toThrow();
    // A non-finite EV (class without data) is refused rather than graded.
    const bad = { ...r, evVsFold: [r.evVsFold[0], r.evVsFold[1].map((v, h) => (h === 7 ? NaN : v)), r.evVsFold[2]] };
    expect(() => scorePreflop(bad, 7, 0)).toThrow();
  });
});

describe('B-45 edge: shipped grid sweep (every usable node of several sub-games)', () => {
  const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const FILES = ['pf-bb1-hu-o2-s15', 'pf-bb1-hu-o2-s60', 'pf-bb1-ring-o2-s15', 'pf-bb1-ring-o2-s25', 'pf-bb1-ring-o2-s60', 'pf-cl0.125-6max-o2.5-s40'];
  it('usable nodes: ≥ 2 actions, unique keyboard keys, finite sizes in the prompt, seats / labels sane, a deal reaches the node', () => {
    const bad: string[] = [];
    const kindsSeen = new Set<string>();
    const rand = rng(45);
    for (const f of FILES) {
      const file = JSON.parse(readFileSync(new URL(`${f}.json`, dir), 'utf8'));
      for (const o of file.openers as { k: number; limp?: true }[]) {
        const res = evaluateDecoded(m, decodeOpener(file, o.k, undefined, o.limp));
        const eqs = preflopEquities(m, res);
        const n = res.n;
        for (const kind of KINDS) {
          for (const node of nodesOfKind(n, kind).filter((x) => x.opener === res.k)) {
            const u = usableReport(res, node, eqs);
            if (!u) continue;
            kindsSeen.add(kind);
            const tag = `${f} ${kind} h${node.hero} o${node.opener} r${responderOf(node)}`;
            const { r, hard } = u;
            if (r.actions.length < 2) bad.push(`${tag}: < 2 actions`);
            const keys = r.actions.map((a) => ACTION_KEYS[a]);
            if (new Set(keys).size !== keys.length) bad.push(`${tag}: duplicate keys ${keys}`);
            const z = pfdSizes(res, node);
            const prompt = pfdPrompt(n, node, z, res.stackBb);
            if (/NaN|undefined/.test(prompt)) bad.push(`${tag}: prompt ${prompt}`);
            if (seatStates(n, node, z).some((x) => /NaN|undefined/.test(x.text))) bad.push(`${tag}: seats`);
            if (actionLabels(r).some((l) => /NaN|undefined/.test(l))) bad.push(`${tag}: labels ${actionLabels(r)}`);
            if (hard.some((h) => !reached(r, h))) bad.push(`${tag}: unreached hard class`);
            for (let i = 0; i < 5; i++) {
              const d = dealPreflop(r, 0.6, rand, hard);
              if (!reached(r, d.cls)) bad.push(`${tag}: dealt unreached ${HAND_CLASSES[d.cls].label}`);
              const s = scorePreflop(r, d.cls, r.best[d.cls]);
              if (s.lossBb !== 0) bad.push(`${tag}: best loses ${s.lossBb}`);
              for (let a = 0; a < r.actions.length; a++) {
                const x = scorePreflop(r, d.cls, a);
                if (!(x.lossBb >= 0 && x.lossBb <= x.stakeBb + 1e-12)) bad.push(`${tag}: loss ${x.lossBb} stake ${x.stakeBb}`);
              }
            }
          }
        }
      }
    }
    expect(bad.slice(0, 8)).toEqual([]);
    // Every node kind is drillable somewhere in the sweep.
    expect([...kindsSeen].sort()).toEqual([...KINDS].sort());
  }, 120000);
});



