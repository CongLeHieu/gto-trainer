// B-46: the SB may limp (docs/PREFLOP.md §10) — tree, sizes, chips, ICM, shipped grid, Study report, drill, hand histories.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  actionLabels, dealable, defaultPfdConfig, pfdMissingKinds, pfdNotes, pfdPrompt, pfdSizes, pfdUnits, seatStates, usableReport,
} from '../src/lib/drillPreflop';
import { pfdDecision, pfdReplay, readPfdDecision, sameSolution } from '../src/lib/drillPreflopHistory';
import { PFD_LEVELS, scorePfd } from '../src/lib/drillPreflopLevel';
import { heroPreflopSpots, parseHand } from '../src/lib/handHistory';
import { analyzeSpot, planSpot, PreflopPlan, situationLabel } from '../src/lib/hhAnalysis';
import {
  hasLimp, PreflopGame, preflopKey, PreflopNodeSolution, PreflopOpenerResult, PREFLOP_SEAT_NODES, preflopSeatValues, preflopSizes, preflopWalkValue, resultProfile,
  solvePreflopOpener, terminalStacks,
} from '../src/lib/preflop';
import { preflopIcmGame, preflopIcmPayoff } from '../src/lib/preflopIcm';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { canonicalPreflop } from '../src/lib/preflopGrid';
import { preflopService } from '../src/lib/preflopService';
import { limpNode, nodeTitle, preflopGameFromSettings, preflopReport, sbText, summaryText } from '../src/lib/preflopStudy';
import { importName, preflopImportActions } from '../src/lib/rangeImport';
import { defaultSettings, TournamentSettings } from '../src/lib/tournament';
import { HAND_CLASSES } from '../src/lib/hands';
import { BB_ANTE, idx, m, NO_ANTE, sum } from './helpers';

const N = 169;
const game = (n: number, stackBb: number, patch: Partial<PreflopGame> = {}): PreflopGame => ({ n, stackBb, ante: { ...BB_ANTE }, openBb: 2, sbLimp: true, ...patch });
const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), warn: () => undefined });
/** % of hands per action of a node, weighted by `w`. */
const mix = (s: PreflopNodeSolution, w?: ArrayLike<number>) => {
  const weight = (h: number) => HAND_CLASSES[h].combos.length * (w ? w[h] : 1);
  const total = HAND_CLASSES.reduce((a, _, h) => a + weight(h), 0);
  return Object.fromEntries(s.actions.map((a, i) => [a, (100 * HAND_CLASSES.reduce((x, _, h) => x + weight(h) * s.freq[i][h], 0)) / total]));
};
/** EV of the opener's sub-game for the SB (bb), all hands. */
const sbEv = (r: PreflopOpenerResult) => r.open.actions.reduce((x, _, i) => x + HAND_CLASSES.reduce((a, c, h) => a + (c.combos.length / 1326) * r.open.freq[i][h] * r.open.ev[i][h], 0), 0);
const maxDiff = (a: PreflopOpenerResult, b: PreflopOpenerResult) => {
  let d = 0;
  const cmp = (x: PreflopNodeSolution | null, y: PreflopNodeSolution | null) => {
    expect(x === null).toBe(y === null);
    if (!x || !y) return;
    x.freq.forEach((row, i) => row.forEach((f, h) => (d = Math.max(d, Math.abs(f - y.freq[i][h]), Math.abs(x.ev[i][h] - y.ev[i][h])))));
  };
  cmp(a.open, b.open);
  for (const key of PREFLOP_SEAT_NODES) a[key].forEach((x, j) => cmp(x, b[key][j]));
  return d;
};

describe('B-46 tree', () => {
  it('only the SB limps: the option is ignored for the other openers (key and solution)', () => {
    for (const n of [2, 6, 9]) for (let k = 0; k < n - 1; k++) expect(hasLimp(game(n, 25), k)).toBe(k === n - 2);
    expect(canonicalPreflop(game(6, 25), 3).game.sbLimp).toBeUndefined();
    expect(canonicalPreflop(game(6, 25), 4).game.sbLimp).toBe(true);
    // The key keeps it: with ICM the later SB's limp moves the fold value of every opener.
    expect(preflopKey(game(6, 25), 4)).not.toBe(preflopKey(game(6, 25, { sbLimp: undefined }), 4));
    const fixed = { target: 0, maxIterations: 60 };
    const r = solvePreflopOpener(m, game(6, 25), 3, fixed);
    expect(r.open.actions).toEqual(['fold', 'raise', 'allin']);
    expect(maxDiff(r, solvePreflopOpener(m, game(6, 25, { sbLimp: undefined }), 3, fixed))).toBe(0);
  });

  it('the BB raises to 3bb in position, 3.5bb heads-up (out of position), only up to a third of the stack', () => {
    expect(preflopSizes(game(8, 25), 6).iso).toBe(3);
    expect(preflopSizes(game(8, 10), 6).iso).toBe(3); // 3 ≤ 9 / 3 (the BB posted 1bb of ante)
    expect(preflopSizes(game(2, 25), 0).iso).toBe(3.5);
    expect(preflopSizes(game(2, 10), 0).iso).toBeNull();
    const r = solvePreflopOpener(m, game(2, 10), 0, { target: 0, maxIterations: 40 });
    expect(r.vsLimp[1]!.actions).toEqual(['call', 'allin']); // no fold: he posted
    expect(r.vsIso[1]).toBeNull();
    expect(r.vsLimpRaise[1]).toBeNull();
  });

  it('chips are conserved in every pot after a limp, and a fold gives back what was bet', () => {
    for (const ante of [NO_ANTE, BB_ANTE, { type: 'classic' as const, amount: 0.125 }]) for (const n of [2, 8]) {
      const g = game(n, 30, { ante }), k = n - 2, j = n - 1, live = preflopSizes(g, k).allIn;
      for (const t of ['limpPot', 'isoPot'] as const) for (const share of [0, 0.4, 1]) expect(sum(terminalStacks(g, k, j, t, share))).toBeCloseTo(n * 30, 9);
      for (const t of ['limpFold', 'isoFold'] as const) expect(sum(terminalStacks(g, k, j, t))).toBeCloseTo(n * 30, 9);
      for (const o of ['k', 'j', 'tie'] as const) expect(sum(terminalStacks(g, k, j, 'limpShowdown', o))).toBeCloseTo(n * 30, 9);
      expect(terminalStacks(g, k, j, 'limpFold')[k]).toBeCloseTo(live[k] - 1, 9);
      expect(terminalStacks(g, k, j, 'isoFold')[j]).toBeCloseTo(live[j] - (n === 2 ? 3.5 : 3), 9);
    }
  });

  it('winner-take-all ICM is chipEV with the limp too; the seat values add up to the chips', () => {
    const s: TournamentSettings = { ...defaultSettings(), tableSize: 6 };
    const icm = preflopIcmGame(s, 25);
    if (!('game' in icm)) throw new Error(icm.reason);
    const pay = preflopIcmPayoff({ ...icm.game, payouts: [1], field: [] });
    expect(pay.linear).toBe(false);
    const g = game(6, 25), fixed = { target: 0, maxIterations: 150 };
    const chip = solvePreflopOpener(m, g, 4, fixed);
    expect(maxDiff(solvePreflopOpener(m, g, 4, { ...fixed, payoff: pay, foldValue: preflopWalkValue(g, pay) }), chip)).toBeLessThan(1e-8);
    expect(sum(Array.from(preflopSeatValues(m, g, 4, resultProfile(chip), { foldValue: preflopWalkValue(g) })))).toBeCloseTo(150, 6);
  }, 30_000);
});

describe('B-46 shipped grid', () => {
  it.each([[8, 15], [8, 25], [8, 60], [2, 25]])('%i-max %ibb: loaded from the file, better for the SB than raise-only, sane ranges', async (n, S) => {
    const k = n - 2, j = n - 1;
    const r = await svc.get(game(n, S), k), old = await svc.get(game(n, S, { sbLimp: undefined }), k);
    expect(r.source).toBe('grid');
    expect(r.exploitability).toBeLessThanOrEqual(0.002);
    expect(r.open.actions).toEqual(['fold', 'call', 'raise', 'allin']);
    expect(old.open.actions).toEqual(['fold', 'raise', 'allin']);
    expect(old.vsLimp.every((x) => x === null)).toBe(true);
    expect(sbEv(r)).toBeGreaterThan(sbEv(old));
    const o = mix(r.open);
    expect(o.fold).toBeLessThan(mix(old.open).fold); // the discount to complete lets him play more hands
    expect(o.call).toBeGreaterThan(30);
    for (const l of ['AA', 'KK', 'AKs']) expect(r.open.freq[0][idx(l)]).toBeLessThan(0.01);
    expect(r.open.freq[0][idx('72o')]).toBeGreaterThan(0.9);
    // Behind the limp the BB mostly checks and raises his best hands; the limper does not fold a pair of aces he trapped with.
    const b = mix(r.vsLimp[j]!, undefined);
    expect(b.call).toBeGreaterThan(40);
    expect(r.vsLimp[j]!.freq[0][idx('AA')]).toBeLessThan(0.1);
    expect(r.vsLimpJam[j]!.freq[0][idx('AA')]).toBeLessThan(0.01);
    for (const key of ['open', 'vsLimp', 'vsLimpJam'] as const) {
      const x = key === 'open' ? r.open : r[key][j]!;
      for (let h = 0; h < N; h++) expect(x.freq.reduce((a, f) => a + f[h], 0)).toBeCloseTo(1, 6);
    }
  });

  it('the file answers like a fresh solve', async () => {
    const g = game(6, 20);
    const file = await svc.get(g, 4), fresh = solvePreflopOpener(m, g, 4, { target: 0.001, maxIterations: 4000 });
    expect(Math.abs(sbEv(file) - sbEv(fresh))).toBeLessThan(0.005);
    const a = mix(file.open), b = mix(fresh.open);
    for (const x of ['fold', 'call', 'raise', 'allin']) expect(Math.abs(a[x] - b[x])).toBeLessThan(2);
  }, 30_000);
});

describe('B-46 Study', () => {
  it('settings: the limp follows "Limp hoặc raise"; the settings line says what the SB does', () => {
    const s = defaultSettings();
    expect(preflopGameFromSettings({ ...s, open: { openBb: 2, sb: 'limpRaise' } }, 25).sbLimp).toBe(true);
    expect(preflopGameFromSettings({ ...s, open: { openBb: 2, sb: 'raiseOnly' } }, 25).sbLimp).toBeUndefined();
    expect(sbText({ tableSize: 8, open: { openBb: 2, sb: 'limpRaise' } })).toBe('SB limp hoặc raise 3bb');
    expect(sbText({ tableSize: 2, open: { openBb: 2, sb: 'raiseOnly' } })).toBe('SB/BTN chỉ raise 2bb');
  });

  it('reports: BB behind the limp has EVs against the check, titles and labels name the limp', async () => {
    const r = await svc.get(game(8, 25), 6);
    const rep = (kind: Parameters<typeof limpNode>[1]) => preflopReport(r, limpNode(8, kind), r.equities);
    const bb = rep('vsLimp');
    expect(bb.base).toBe('check');
    expect(bb.evVsFold[0].every((x) => x === 0)).toBe(true);
    expect(actionLabels(bb)).toEqual(['Check', 'Raise 3bb', 'All-in 24bb']);
    expect(nodeTitle(bb)).toBe('BB vs SB limp — 25bb — chipEV');
    expect(summaryText(bb)).toMatch(/^Check \d/);
    expect(bb.openerFreq * 100).toBeCloseTo(mix(r.open).call, 6);
    expect(bb.equityVsOpener!.every((x) => x > 0 && x < 1)).toBe(true);
    const iso = rep('vsIso');
    expect(iso.base).toBe('fold');
    expect(nodeTitle(iso)).toBe('SB limp, gặp BB raise 3bb — 25bb — chipEV');
    expect(iso.reach![idx('72o')]).toBeLessThan(0.1);
    expect(summaryText(iso)).toContain('(limp)');
    expect(rep('vsLimpJam').facingSize).toBe(24);
    expect(rep('vsLimpRaise').facingSize).toBe(25);
    expect(actionLabels(preflopReport(r, { kind: 'rfi', hero: 6, opener: 6 }))).toEqual(['Fold', 'Limp', 'Raise 3bb', 'All-in 25bb']);
  });

  it('range import: the SB gets Limp and all three; other seats and raise-only do not', () => {
    const keys = (g: PreflopGame, k: number) => preflopImportActions(g, { kind: 'rfi', hero: k, opener: k }).map((o) => o.key);
    expect(keys(game(8, 25), 6)).toEqual(['open', 'raise', 'allin', 'limp', 'play']);
    expect(keys(game(8, 25), 5)).toEqual(['open', 'raise', 'allin']);
    expect(keys(game(8, 25, { sbLimp: undefined }), 6)).toEqual(['open', 'raise', 'allin']);
    const node = { kind: 'rfi' as const, hero: 6, opener: 6 };
    expect(importName({ source: 'preflop', n: 8, stackBb: 25, node, picks: ['call'] })).toBe('8-max SB limp 25bb');
    expect(importName({ source: 'preflop', n: 8, stackBb: 25, node, picks: ['call', 'raise', 'allin'] })).toBe('8-max SB limp/raise/shove 25bb');
  });
});

describe('B-46 drill', () => {
  const settings: TournamentSettings = { ...defaultSettings(), tableSize: 8, open: { openBb: 2, sb: 'limpRaise' } };
  const raiseOnly: TournamentSettings = { ...settings, open: { openBb: 2, sb: 'raiseOnly' } };
  const node = limpNode(8, 'vsLimp');

  it('limp spots are dealt only when the settings let the SB limp', () => {
    const c = defaultPfdConfig();
    const kinds = (s: TournamentSettings) => new Set(pfdUnits(8, c, (bb) => preflopGameFromSettings(s, bb)).map((u) => u.node.kind));
    expect(kinds(settings).has('vsLimp')).toBe(true);
    for (const k of ['vsLimp', 'vsIso', 'vsLimpJam', 'vsLimpRaise'] as const) expect(kinds(raiseOnly).has(k)).toBe(false);
    const at = (bb: number) => preflopGameFromSettings(raiseOnly, bb);
    expect(pfdMissingKinds(8, c, at)).toEqual([]); // not worth a warning next to the other kinds …
    expect(pfdMissingKinds(8, { ...c, kinds: ['vsLimp'] }, at)).toEqual([{ label: 'BB gặp SB limp', from: null }]); // … but alone
    expect(PFD_LEVELS[1].kinds).not.toContain('vsLimp');
    expect(PFD_LEVELS[2].kinds).toContain('vsLimp');
  });

  it('BB behind a limp: story, prompt, no fold; a timeout checks', async () => {
    const res = await svc.get(preflopGameFromSettings(settings, 25), 6);
    const { r } = usableReport(res, node, res.equities)!;
    const z = pfdSizes(res, node);
    expect(seatStates(8, node, z).map((x) => x.text)).toEqual(['fold', 'fold', 'fold', 'fold', 'fold', 'fold', 'limp', 'bạn']);
    expect(pfdPrompt(8, node, z, 25)).toBe('Mọi người trước fold, SB limp. Bạn ở BB (25bb): bạn làm gì?');
    expect(pfdPrompt(8, limpNode(8, 'vsIso'), pfdSizes(res, limpNode(8, 'vsIso')), 25)).toBe('Bạn limp ở SB (25bb), BB raise lên 3bb. Bạn làm gì?');
    expect(r.actions).toEqual(['call', 'raise', 'allin']);
    const t = scorePfd(r, idx('72o'), 'timeout');
    expect(r.actions[t.score.chosen]).toBe('call');
    expect(t.score.lossBb).toBeLessThan(0.05);
    expect(t.score.grade).toBe('inaccuracy');
  });

  it('limp artefacts are not dealt (P-1 / P-2): deep all-ins with small pairs / suited connectors, ties behind the limp', async () => {
    for (const [n, S] of [[8, 25], [8, 40], [2, 40]]) {
      const res = await svc.get(game(n, S), n - 2);
      const bb = usableReport(res, limpNode(n, 'vsLimp'), res.equities)!, sb = usableReport(res, { kind: 'rfi', hero: n - 2, opener: n - 2 }, res.equities)!;
      for (const { r, hard } of [bb, sb]) for (const l of ['22', '76s', '43s']) if (r.actions[r.best[idx(l)]] === 'allin') expect(dealable(r, idx(l)), `${l} ${n}-max ${S}bb`).toBe(false), expect(hard).not.toContain(idx(l));
      const gaps = HAND_CLASSES.map((_, h) => h).filter((h) => dealable(bb.r, h)).map((h) => { const [check, ...bets] = bb.r.evVsFold.map((x) => x[h]); return Math.abs(Math.max(...bets) - check); });
      expect(gaps.length).toBeGreaterThan(40);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.05);
      expect(dealable(bb.r, idx('AKo'))).toBe(true);
    }
    expect(pfdNotes(8, node, ['call', 'raise', 'allin'], true)[0]).toMatch(/all-in quá nhiều/);
  });

  it('history: a limp decision is stored, read back and replayed with the SB allowed to limp', async () => {
    const res = await svc.get(preflopGameFromSettings(settings, 25), 6);
    const { r } = usableReport(res, node, res.equities)!;
    const { score } = scorePfd(r, idx('AA'), 0);
    const d = pfdDecision({ sessionId: 's', node, stackBb: 25, model: 'chipEV', settings, cls: idx('AA'), hard: false, actions: r.actions, labels: actionLabels(r), title: nodeTitle(r), score, level: null });
    expect(d).toMatchObject({ node: 'vsLimp', action: 'call', spot: { sbLimp: true, act: 'Check' } });
    const back = JSON.parse(JSON.stringify(d));
    expect(readPfdDecision(back)).toEqual(d);
    expect(readPfdDecision({ ...back, spot: { ...back.spot, sbLimp: undefined } })).toBeNull(); // no limp in that game
    expect(readPfdDecision({ ...back, spot: { ...back.spot, opener: 3 } })).toBeNull(); // only the SB limps
    expect(pfdReplay(raiseOnly, d)).toMatchObject({ node, settings: { open: { openBb: 2, sb: 'limpRaise' } } });
    // The limp only matters for the pots the SB opens, and with ICM for everyone (R-2).
    expect(sameSolution(settings, raiseOnly, 'chipEV', { opener: 6 })).toBe(false);
    expect(sameSolution(settings, raiseOnly, 'chipEV', { opener: 0 })).toBe(true);
    expect(sameSolution(settings, raiseOnly, 'icm', { opener: 0 })).toBe(false);
  });

  it('the database accepts every node kind of the app (the old constraint is replaced)', () => {
    const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
    expect(sql).toContain('drop constraint if exists preflop_decisions_node_check;');
    expect(sql).not.toContain("('preflop_decisions_node_check'");
    expect(sql).toMatch(/preflop_decisions_node_v2_check', 'check \(node in \([^)]*''vsLimpRaise''\)\)'/);
  });
});

describe('B-46 hand histories', () => {
  const HH = readFileSync(new URL('./fixtures/hh/ps-bbante.txt', import.meta.url), 'utf8')
    .replace('Seat 7: p7 (14000 in chips)', 'Seat 7: p7 (30000 in chips)');
  const hand = (hero: 'p7' | 'p9', acts: string) => {
    const t = HH.replace('Dealt to Hero [7s 7c]', `Dealt to ${hero} [7s 7c]`)
      .replace(/Hero: raises 1200 to 2400[\s\S]*?\*\*\* SUMMARY \*\*\*\nTotal pot 4200/, `Hero: folds\n${acts}\n*** SUMMARY ***\nTotal pot 3600`);
    const h = parseHand(t);
    return { h, s: heroPreflopSpots(h)[0] };
  };
  const LIMP_CHECK = 'p7: calls 600\np9: checks\n*** FLOP *** [2c 7d Kh]\np7: checks\np9: bets 1200\np7: folds\nUncalled bet (1200) returned to p9\np9 collected 3600 from pot';
  const solvers = { pushFold: async () => { throw new Error('not used'); }, preflop: (g: PreflopGame, k: number) => svc.get(g, k) };

  it("the SB's limp and the BB's check behind it are graded with the limp tree", async () => {
    const sb = hand('p7', LIMP_CHECK);
    expect(planSpot(sb.h, sb.s)).toMatchObject({ model: 'preflop', situation: 'rfi', action: 'call', game: { n: 6, sbLimp: true }, node: { kind: 'rfi', hero: 4 } });
    const bb = hand('p9', LIMP_CHECK);
    expect(situationLabel(bb.s)).toBe('Gặp SB limp');
    const p = planSpot(bb.h, bb.s) as PreflopPlan;
    expect(p).toMatchObject({ model: 'preflop', situation: 'vsLimp', action: 'call', game: { sbLimp: true }, node: { kind: 'vsLimp', hero: 5, opener: 4 } });
    expect(p.modelLabel).toContain('SB có limp');
    const { result } = await analyzeSpot(bb.h, bb.s, solvers);
    expect(result).toMatchObject({ chosen: 'Check', best: 'Raise' }); // 77 at 25bb: the BB raises it
  });

  it("the BB's raise over the limp is scored near the model's size, not far from it", () => {
    const act = (to: number) => `p7: calls 600\np9: raises ${to - 1200} to ${to}\np7: folds\nUncalled bet (${to - 1200}) returned to p9\np9 collected 3600 from pot`;
    const near = hand('p9', act(4800));
    const p = planSpot(near.h, near.s) as PreflopPlan;
    expect(p).toMatchObject({ situation: 'vsLimp', action: 'raise' });
    expect(p.notes).toContain('Bạn raise 4bb → lời giải raise 3bb');
    for (const to of [2, 5, 8]) {
      const far = hand('p9', act(to * 1200));
      expect(planSpot(far.h, far.s)).toEqual({ model: null, reason: `Raise ${to}bb sau limp: lời giải chỉ có cỡ 3bb` });
    }
  });
});
