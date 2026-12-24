// DRILL-3 poker-critic audit of the built generator, through the same steps as DrillRun.prepare. argv: part, solves, seed.
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings, satelliteScenario, heroDiffBb, heroUnit, heroUnitOf, ownAvg, scoreDecision, pushFoldNodeOk, type DrillConfig } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { satelliteSpot } from '../../src/lib/drillSatellite';
import { balancedNodes, levelSpotConfig } from '../../src/lib/drillPolicy';
import { clearSides, clearClasses, dealForLevel, level1Dealable, type DrillLevel } from '../../src/lib/drillLevel';
import { withSpotUnits } from '../../src/lib/drillUnits';
import { drillSolvePlan, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { isDegenerate, STUDY_SOLVE, studyReport } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';
const W = HAND_CLASSES.map((h) => h.combos.length), L = HAND_CLASSES.map((h) => h.label);
const pct = (f: ArrayLike<number>) => (100 * Array.from(f).reduce((a, x, i) => a + x * W[i], 0)) / 1326;
const [, , part, N = '20', seed = '7'] = process.argv; const n = +N, rand = rng(+seed);
const gg = sitePreset('gg'), fz = withEventType(gg, 'freezeout');
const build = (s: typeof gg, level: DrillLevel, given: any) => {
  const base = levelSpotConfig({ ...defaultDrillConfig(s), nodes: ['open', 'call'] } as DrillConfig, level, s, rand);
  const cfg = { ...base, nodes: balancedNodes(base.nodes, given, rand) }; const st = drillStageSettings(s, cfg);
  return satelliteScenario(st, cfg) ? satelliteSpot(s, cfg, st, rand) : fieldSpot(s, cfg, st, rand);
};
const run = (sp: any) => {
  const plan = drillSolvePlan(sp.candidates as any[], 3); const res = solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, fromSeat: plan.fromSeat });
  return plan.nodes.map((nd: any) => withSpotUnits(studyReport(m, sp.game, res, nd), sp));
};
if (part === '1') for (const [name, s] of [['freezeout', fz], ['PKO', gg]] as const) {
  let rej = 0, hands = 0, spots0 = 0, anytwo = 0, rare = 0, flips = 0, dealt = 0; const cnt: Record<string, number> = {}, sh: Record<string, number> = {}; const fs: number[] = [], ps: number[] = [], mar: number[] = []; const rejd: string[] = []; const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const sp = build(s, 1, { open: 0, call: 0 }); let got = 0;
    const reps = run(sp); const alt = { ...sp.game, mode: 'chipEV', bounty: s === gg ? sp.game.bounty : undefined };
    for (const r of reps) {
      if (r.rare || r.forced) { rare++; continue; } if (isDegenerate(r)) { anytwo++; continue; }
      const who = `${r.node.hero === r.stacks.length - 3 ? 'BTN' : 'SB'} ${r.stacks[r.node.hero]}bb`;
      if (!level1Dealable(r)) { rej++; rejd.push(`${who} shove ${pct(r.freq).toFixed(0)}%`); continue; }
      got++; hands++; const c = clearSides(r); fs.push(c.fold.length); ps.push(c.play.length);
      const others = clearClasses(r).filter((h) => r.freq[h] < 0.5).length;
      const bad = [...c.fold.filter((h) => r.evAction[h] >= r.evFold[h]), ...c.play.filter((h) => r.evAction[h] <= r.evFold[h])]; if (bad.length) console.log('WRONG', bad.map((h) => L[h]));
      const worst = Math.max(...c.fold.map((h) => heroDiffBb(r, h))); mar.push(worst);
      if (i < 12) console.log(`${name} ${who} [${r.stacks}] shove ${pct(r.freq).toFixed(1)}% fold cls ${c.fold.length} (>=1bb: ${others}; least margin ${worst.toFixed(2)}): ${c.fold.slice(-10).map((h) => L[h]).join(' ')}`);
      for (let k = 0; k < 200; k++) { const d = dealForLevel(r, 1, 0, rand); dealt++; (r.freq[d.cls] < 0.5 ? cnt : sh)[L[d.cls]] = ((r.freq[d.cls] < 0.5 ? cnt : sh)[L[d.cls]] ?? 0) + 1; const g = scoreDecision(r, d.cls, r.freq[d.cls] < 0.5 ? 'fold' : 'play'); if (g.grade !== 'best') flips++; }
    }
    if (!got) spots0++;
  }
  const top = (c: typeof cnt) => { const t = Object.values(c).reduce((a, b) => a + b, 0); return `${Object.keys(c).length} classes; top: ` + Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${(100 * v / t).toFixed(1)}%`).join(' '); };
  fs.sort((a, b) => a - b);
  console.log(`== ${name}: ${n} solves ${((Date.now() - t0) / n / 1000).toFixed(1)}s each; hands ${hands}; empty solves ${spots0}; rejected ${rej} [${rejd.join('; ')}]; any-two ${anytwo}; rare ${rare}; fold classes sorted ${fs}; min margin ${Math.max(...mar).toFixed(2)}; right answer not Best ${flips}/${dealt}`);
  console.log('folds dealt', top(cnt)); console.log('shoves dealt', top(sh));
}
if (part === '4') for (const [name, s] of [['ICM', fz], ['PKO', gg]] as const) {
  const k: Record<string, number> = {}; const given = { open: 0, call: 0 }; let empty = 0;
  for (let i = 0; i < n; i++) {
    let sp: any; do sp = build(s, 4, given); while (sp.settings.playersLeft > 7);
    let got = 0; for (const r of run(sp)) {
      const t = r.rare ? 'rare' : r.forced ? 'forced' : isDegenerate(r) ? 'any-two' : 'ok'; k[t] = (k[t] ?? 0) + 1; if (t !== 'ok') continue;
      if (++got > 3) break; (given as any)[r.node.action]++;
      const o = ownAvg(r), aa = L.indexOf('AA'), low = L.indexOf('72o'); const aaS = scoreDecision(r, aa, 'fold'), lo = scoreDecision(r, low, 'play');
      let mis = 0, blu = 0; for (let h = 0; h < 169; h++) { const w = scoreDecision(r, h, r.evAction[h] >= r.evFold[h] ? 'fold' : 'play'); if (w.grade === 'blunder') blu += W[h]; else if (w.grade === 'mistake') mis += W[h]; }
      const left = sp.settings.playersLeft, pay = sp.game.payouts;
      const nd = r.node, S = r.stacks;
      console.log(`${name} ${left} left [${S}] ${r.labels[nd.hero]} ${S[nd.hero]}bb ${nd.action}${nd.action === 'call' ? ' vs ' + r.labels[nd.opener] + ' ' + S[nd.opener] : ''}: play ${pct(r.freq).toFixed(1)}% | floor ${r.floor.toFixed(4)} pay[${left}]=${pay[left - 1].toFixed(4)} unit/avg ${(heroUnitOf(r) / r.chipValue).toFixed(2)} ${o === null ? 'marginal' : 'OWN-AVG (marg ' + (heroUnit(r) / r.chipValue).toFixed(2) + ')'} | fold AA costs ${aaS.lossBb.toFixed(1)} , 72o play ${lo.best === 'play' ? 'right' : lo.lossBb.toFixed(1)} ${lo.grade} | wrong: blunder ${(blu / 13.26).toFixed(0)}% mistake ${(mis / 13.26).toFixed(0)}% conv ${r.converged}`);
      if (!pushFoldNodeOk(S, nd) || Math.abs(S.reduce((a: number, b: number) => a + b, 0) - 30 * left) > 0.6 || r.freq[aa] < 0.99) console.log('  ANOMALY AA', r.freq[aa]);
    }
    if (!got) empty++;
  }
  console.log(`== ${name}: nodes`, JSON.stringify(k), 'empty solves', empty, '/', n, JSON.stringify(given));
}
if (part === 's') {
  const s = withFieldSize(withEventType(gg, 'satellite'), 200); const g = { open: 0, call: 0 }; const y: any = { open: [], call: [] }; let empty = 0;
  for (let i = 0; i < n; i++) { const sp: any = build(s, 2, g); const ok = run(sp).filter((r: any) => !r.rare && !r.forced && !isDegenerate(r)).slice(0, 3);
    y[sp.nodeType].push(ok.length); if (!ok.length) empty++; for (const r of ok) (g as any)[r.node.action]++; }
  const old = Array.from({ length: 300 }, () => 0); let a = 0, b = 0;
  for (const _ of old) for (const both of [true, false]) { const c = { ...defaultDrillConfig(s), nodes: ['open', 'call'] } as DrillConfig; const base = levelSpotConfig(c, 2, s, rand); const cf = both ? base : { ...base, nodes: balancedNodes(base.nodes, { open: 0, call: 0 }, rand) }; const sp = satelliteSpot(s, cf, drillStageSettings(s, cf), rand); const p = drillSolvePlan(sp.candidates as any[], 3).nodes.slice(0, 3).length; if (both) a += p; else b += p; }
  console.log('satellite', JSON.stringify(g), 'per solve', JSON.stringify(y), 'empty', empty, 'planned hands per solve: both types', a / 300, 'one type', b / 300);
}

if (part === 'q') { // satellite, Cấp 2: hands per solve and empty solves, one drawn type (built) vs both types (before)
  for (const F of [200, 1000]) for (const one of [true, false]) {
    const s = withFieldSize(withEventType(gg, 'satellite'), F), g: any = { open: 0, call: 0 }, y: any = { open: [], call: [] }, why: any = {}; let empty = 0, run0 = 0, maxRun = 0;
    for (let i = 0; i < n; i++) {
      const base = levelSpotConfig({ ...defaultDrillConfig(s), nodes: ['open', 'call'] } as DrillConfig, 2, s, rand); const c = one ? { ...base, nodes: balancedNodes(base.nodes, g, rand) } : base;
      const sp: any = satelliteSpot(s, c, drillStageSettings(s, c), rand);
      const all = run(sp); const ok = all.filter((r: any) => !r.rare && !r.forced && !isDegenerate(r)).slice(0, 3);
      for (const r of all) { const t = r.node.action + ' ' + (r.rare ? 'rare' : r.forced ? 'forced' : isDegenerate(r) ? 'degenerate ' + (pct(r.freq) > 50 ? 'all' : 'none') : 'ok'); why[t] = (why[t] ?? 0) + 1; }
      y[sp.nodeType].push(ok.length); if (ok.length) run0 = 0; else { empty++; maxRun = Math.max(maxRun, ++run0); } for (const r of ok) g[r.node.action]++;
    }
    const mean = (x: number[]) => x.length ? (x.reduce((a, b) => a + b, 0) / x.length).toFixed(2) : '-';
    console.log(`field ${F} ${one ? 'ONE TYPE (built)' : 'both (before)'}: hands ${JSON.stringify(g)} per solve open ${mean(y.open)} (${y.open.length}) call ${mean(y.call)} (${y.call.length}) empty ${empty}/${n} longest ${maxRun}`, JSON.stringify(why));
  }
}
if (part === 'u') { // marginal / own-average ratio with and without the banked payout, 3-7 left
  for (const [name, s] of [['ICM', fz], ['PKO', gg]] as const) { let k = 0, own = 0, flip = 0, lo = 9; const lr: string[] = [];
    for (let i = 0; i < n; i++) { let sp: any; do sp = build(s, 4, { open: 0, call: 0 }); while (sp.settings.playersLeft > 7);
      for (const r of run(sp)) { if (r.rare || r.forced) continue; k++; let e = 0; for (let h = 0; h < 169; h++) e += W[h] * r.evFold[h] / 1326; const ow = (e - r.floor) / r.stacks[r.node.hero]; const q = r.heroChipValue / ow; if (q < lo) { lo = q; lr.push(`${sp.settings.playersLeft} left [${r.stacks}] hero ${r.stacks[r.node.hero]} ${q.toFixed(2)}`); }
        if (ownAvg(r) !== null) own++; if (ownAvg({ ...r, floor: 0 } as any) !== null) flip++; } }
    console.log(`${name}: ${k} nodes, own-average unit used ${own}, would be used without the floor ${flip}, lowest ratio ${lr[lr.length - 1]}`); }
}

if (part === 'e') for (const lv of [2, 3] as const) for (const [name, s] of [['ICM', fz], ['PKO', gg]] as const) { // empty solves and any-two nodes, both node types on
  const g: any = { open: 0, call: 0 }, why: any = {}; let empty = 0;
  for (let i = 0; i < n; i++) { const all = run(build(s, lv, g)); const ok = all.filter((r: any) => !r.rare && !r.forced && !isDegenerate(r)).slice(0, 3); if (!ok.length) empty++; for (const r of ok) g[(r as any).node.action]++;
    for (const r of all) { const t = r.rare ? 'rare' : r.forced ? 'forced' : isDegenerate(r) ? 'any-two' : 'ok'; why[t] = (why[t] ?? 0) + 1; } }
  console.log(`Cấp ${lv} ${name}: hands ${JSON.stringify(g)} empty ${empty}/${n}`, JSON.stringify(why));
}
