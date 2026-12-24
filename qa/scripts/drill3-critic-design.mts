// DRILL-3 poker-critic design probe. argv[2]: a = plan yields and node-type steering, b = dispersion, c = Cấp 1 clear hands, d = short-handed PKO final tables.
import { rng } from '../../src/lib/cards';
import { bountyMean, defaultDrillConfig, drawBounties, drillStageSettings, heroDiffBb, nodesOf, pushFoldNodeOk, spotFromStacks, toSeatOrder, normal, roundTo, type DrillConfig } from '../../src/lib/drill';
import { fieldDraw, fieldCandidates } from '../../src/lib/drillField';
import { clearClasses } from '../../src/lib/drillLevel';
import { studyReport, STUDY_SOLVE, isDegenerate } from '../../src/lib/study';
import { drillSolvePlan } from '../../src/lib/pushfoldMulti';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { HAND_CLASSES } from '../../src/lib/hands';
import { sitePreset, defaultPlayersLeft, withFieldSize, withEventType, withStage, paidCount } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';
const W = HAND_CLASSES.map((h) => h.combos.length);
const pct = (f: number[]) => (100 * f.reduce((a, x, i) => a + x * W[i], 0)) / 1326;
const part = process.argv[2], rand = rng(11);
const gg = sitePreset('gg'), ps = { ...withEventType(gg, 'regular' as never) };
if (part === 'a') {
  const rows: [string, number, number, readonly [number, number]][] = [['custom mid', 8, 40, [5, 15]], ['L2 bubble', 8, 28, [5, 20]], ['L4 FT8', 8, 30, [3, 20]], ['FT5', 5, 30, [3, 20]], ['FT3', 3, 30, [3, 20]]];
  for (const [name, n, A, hr] of rows) {
    const ys: Record<string, number[]> = { open: [], call: [] };
    for (const t of ['open', 'call'] as const) for (let i = 0; i < 2000; i++) {
      const d = fieldDraw(n, A, [t], hr, rand);
      // the fallback can turn a call into an open
      ys[t].push(drillSolvePlan(fieldCandidates(d, rand), 3).nodes.slice(0, 3).length);
    }
    const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
    const out: string[] = [];
    for (const p of [0.5, 0.75, 1]) {
      const c = { open: 0, call: 0 }; let maxLag = 0; const s20: number[] = [];
      for (let i = 0; i < 20000; i++) {
        const lag = c.open < c.call ? 'open' : 'call', other = lag === 'open' ? 'call' : 'open';
        const t = c.open === c.call ? (rand() < 0.5 ? 'open' : 'call') : rand() < p ? lag : other;
        c[t] += ys[t][Math.floor(rand() * 2000)]; maxLag = Math.max(maxLag, Math.abs(c.open - c.call));
      }
      out.push(`p=${p}: call share ${(100 * c.call / (c.open + c.call)).toFixed(1)}% max gap ${maxLag}`);
    }
    console.log(name, 'yield open', mean(ys.open).toFixed(2), 'call', mean(ys.call).toFixed(2), out.join(' | '));
  }
}
if (part === 'b') {
  for (const [A, n] of [[40, 8], [28, 8], [30, 8], [30, 3]]) for (const sigma of [0.6, 0.7]) {
    let mx = 0, mean = 0, b3 = 0, b2 = 0, lo = 0, cv = 0; const T = 20000, hi = Math.min(100, 3 * A);
    for (let i = 0; i < T; i++) {
      const x = Array.from({ length: n - 1 }, () => Math.min(hi, Math.max(2, roundTo(A * Math.exp(sigma * normal(rand) - sigma * sigma / 2), 0.5))));
      const M = Math.max(...x); mx += M / A; const mu = x.reduce((a, b) => a + b, 0) / x.length; mean += mu / A;
      if (M >= 2.5 * A) b3++; if (M >= 2 * A) b2++; if (x.some((v) => v < 10)) lo++;
    }
    console.log(`A=${A} n=${n} sigma=${sigma}: mean/A ${(mean / T).toFixed(3)} biggest ${(mx / T).toFixed(2)}A, >=2A ${(100 * b2 / T).toFixed(0)}%, >=2.5A ${(100 * b3 / T).toFixed(0)}%, some other seat <10bb ${(100 * lo / T).toFixed(0)}%`);
  }
}
const field = (s: typeof gg, stage: string, stacks: number[], left: number, nodes: any[], pko: boolean) => {
  const c = { ...defaultDrillConfig(s), stage, stacks: 'field', model: 'icm', pko } as DrillConfig; const st = drillStageSettings(s, c);
  const by = toSeatOrder(stacks); const mean = bountyMean(st.fieldSize, left, st.bounty?.progressive ?? 0);
  return { mean, ...spotFromStacks(s, c, by, left, pko ? drawBounties(by, mean, rng(3)) : undefined, () => ({ nodeType: nodes[0].action, candidates: nodes })) };
};
if (part === 'c') {
  const base = [35, 22.5, 48, 18, 60, 0, 0, 33];
  for (const pko of [false, true]) for (const hero of [5, 6]) for (const bb of [8, 10, 13, 15]) {
    const stacks = [...base]; stacks[hero] = bb; stacks[11 - hero] = 28;
    const sp = field(gg, 'mid', stacks, 500, [{ action: 'open', hero, opener: hero }], pko); const t0 = Date.now();
    const r = studyReport(m, sp.game, solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, fromSeat: hero }), sp.candidates[0]);
    const cl = clearClasses(r); const w = (f: boolean) => cl.filter((h) => (r.freq[h] >= 0.5) === f).reduce((a, h) => a + W[h], 0) / 13.26;
    console.log(`${pko ? 'PKO' : 'ICM'} ${hero === 5 ? 'BTN' : 'SB '} ${bb}bb: shove ${pct(r.freq).toFixed(1)}% clear shove ${w(true).toFixed(1)}% clear fold ${w(false).toFixed(1)}% (worst shove ${Math.min(...Array.from(r.freq, (_, h) => heroDiffBb(r, h))).toFixed(2)}bb, folds losing >=0.5bb ${(Array.from(r.freq, (f, h) => (f <= 0.02 && heroDiffBb(r, h) <= -0.5 ? W[h] : 0)).reduce((a, b) => a + b, 0) / 13.26).toFixed(1)}%, ${cl.filter((h) => r.freq[h] < 0.5).length} classes) ${Date.now() - t0}ms`);
  }
}
if (part === 'd') {
  const T: [string, number[], any[]][] = [
    ['3-left hero 3bb', [3, 50, 37], [{ action: 'open', hero: 0, opener: 0 }]],
    ['3-left hero 10bb, leader covers', [10, 20, 60], [{ action: 'open', hero: 0, opener: 0 }]],
    ['3-left BB calls, SB 12 vs hero 15', [63, 12, 15], [{ action: 'call', hero: 2, opener: 1 }]],
    ['5-left hero 10bb', [40, 45, 10, 25, 30], [{ action: 'open', hero: 2, opener: 2 }, { action: 'call', hero: 4, opener: 2 }]]];
  for (const pko of [false, true]) for (const [name, st, nodes] of T) {
    const sp = field(gg, 'finalTable', st, st.length, nodes, pko); const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    for (const nd of nodes) { const r = studyReport(m, sp.game, res, nd);
      console.log(`${pko ? 'PKO' : 'ICM'} ${name} ${nd.action}: play ${pct(r.freq).toFixed(1)}% rare=${r.rare} forced=${r.forced} degen=${isDegenerate(r)} conv=${r.converged} meanBounty=${sp.mean.toFixed(1)} units=${sp.game.bounty?.units}`); }
  }
  console.log('top5 payouts', gg.payouts.slice(0, 5).map((x) => x.toFixed(3)).join(' '));
  for (const f of [6, 9, 12, 18, 27, 45, 100, 180, 1000]) {
    const s0 = withFieldSize({ ...gg }, f); const p = paidCount(s0);
    const g = (x: string) => defaultPlayersLeft(s0, x as never);
    console.log(`field ${f} paid ${p} mid [${2 * p},${Math.round(0.6 * f)}] preset ${g('mid')} | itm [${Math.round(0.6 * p)},${g('itm')}] | bubble ${g('bubble')} | FT ${g('finalTable')}`);
  }
}

if (part === 'e') {
  // Drawn PKO tables: share of drillable nodes that are any-two (degenerate), rare or forced; hero <= 20bb. Not summing to left x A yet.
  for (const left of [3, 5, 8]) { const k: Record<string, number> = {}; for (let i = 0; i < 4; i++) {
    const d = fieldDraw(left, 30, ['open', 'call'], [3, 20], rand); const sp = field(gg, 'finalTable', d.stacks, left, [d.node], true); const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    for (const a of ['open', 'call'] as const) for (const nd of nodesOf(left, a)) if (d.stacks[nd.hero] >= 3 && d.stacks[nd.hero] <= 20 && pushFoldNodeOk(d.stacks, nd)) {
      const r = studyReport(m, sp.game, res, nd); const t = r.rare ? 'rare' : r.forced ? 'forced' : isDegenerate(r) ? 'any-two' : 'ok'; k[a + ' ' + t] = (k[a + ' ' + t] ?? 0) + 1; }
  } console.log(`PKO FT ${left} left:`, JSON.stringify(k)); }
}
if (part === 'f') {
  // Cấp 1 with the current generator (both blinds in range, hero 10-15bb), and 8-13bb with the other blind from the field: classes per answer side.
  const s = sitePreset('gg');
  for (const pko of [false, true]) for (let i = 0; i < 4; i++) {
    const d = fieldDraw(8, 40, ['open'], i < 2 ? [10, 15] : [8, 13], rand, i < 2 ? 'btnSb' : 'any'); const h = i % 2 ? 6 : 5;
    const st = [...d.stacks]; if (i >= 2) st[h] = 8 + Math.round(rand() * 10) / 2;
    const node = { action: 'open' as const, hero: h, opener: h }; const sp = field(s, 'mid', st, 500, [node], pko);
    const r = studyReport(m, sp.game, solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, fromSeat: h }), node); const cl = clearClasses(r);
    const half = r.freq.map((f: number, x: number) => x).filter((x: number) => r.freq[x] <= 0.02 && heroDiffBb(r, x) < -0.5);
    console.log(`${pko ? 'PKO' : 'ICM'} hero ${st[h]}bb ${h === 5 ? 'BTN' : 'SB'} [${st}]: clear shove ${cl.filter((x) => r.freq[x] >= 0.5).length} classes, clear fold ${cl.filter((x) => r.freq[x] < 0.5).length}, fold beyond 0.5bb ${half.length}`);
  }
  let two = 0; for (let i = 0; i < 4000; i++) { const d = fieldDraw(8, 40, ['open'], [8, 13], rand, 'any'); const o = d.stacks[d.node.hero === 5 ? 6 : 5]; if (o >= 8 && o <= 13) two++; }
  console.log('second candidate in 8-13bb, sigma 0.6:', (two / 40).toFixed(1) + '%');
}
