// DRILL-3 tester probe (generation only, no solves): ranges, seats, stacks, node validity over events / fields / tables / configs.
// Usage: npx vite-node qa/scripts/drill3-tester-probe.mts
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, DRILL_STAGES, drillConfigErrors, drillMode, drillSeats, drillStageSettings, generateSpot, MIN_BB, playersLeftRange, pushFoldNodeOk, satelliteScenario, satSeats, type DrillConfig } from '../../src/lib/drill';
import { fieldMax, fieldSpot, rescaleStacks } from '../../src/lib/drillField';
import { satelliteSpot } from '../../src/lib/drillSatellite';
import { DrillLevel, levelConfigErrors } from '../../src/lib/drillLevel';
import { balancedNodes, levelSpotConfig, policyAllows } from '../../src/lib/drillPolicy';
import { equalSeats, paidCount, sitePreset, validateSettings, withCustomPayouts, withEventType, withFieldSize, withPayoutPreset, type TournamentSettings } from '../../src/lib/tournament';

const N = +(process.argv[2] ?? 12);
const gg = sitePreset('gg');
const bases: [string, TournamentSettings][] = [];
for (const ev of ['freezeout', 'pko', 'ko', 'satellite', 'sng'] as const)
  for (const f of [2, 3, 6, 7, 9, 10, 12, 18, 27, 45, 100, 1000]) bases.push([`${ev}/${f}`, withFieldSize(withEventType(gg, ev), f)]);
const fr = withEventType(gg, 'freezeout');
bases.push(['custom WTA/100', withCustomPayouts(withFieldSize(fr, 100), [1])]);
bases.push(['custom 2 equal/100', withCustomPayouts(withFieldSize(fr, 100), [0.5, 0.5])]);
bases.push(['custom 5 equal/100', withCustomPayouts(withFieldSize(fr, 100), [0.2, 0.2, 0.2, 0.2, 0.2])]);
bases.push(['custom 60 paid/100', withCustomPayouts(withFieldSize(fr, 100), [0.41, ...new Array(59).fill(0.01)])]);
for (const k of [1, 2, 3, 5, 7, 12]) bases.push([`sat ${k} seats/100`, withPayoutPreset(withFieldSize(withEventType(gg, 'satellite'), 100), 'satellite', k)]);
for (const p of ['winnerHeavy', 'flat', 'top20'] as const) bases.push([`${p}/20`, withPayoutPreset(withFieldSize(fr, 20), p)]);

const bad = new Map<string, { n: number; ex: string }>();
const fail = (k: string, ex: string) => { const b = bad.get(k); if (b) b.n++; else bad.set(k, { n: 1, ex }); };
let spots = 0, rejected = 0;
const sum = (x: readonly number[]) => x.reduce((a, b) => a + b, 0);

function check(name: string, base: TournamentSettings, c: DrillConfig, rand: () => number, level?: DrillLevel) {
  const st = drillStageSettings(base, c), sat = satelliteScenario(st, c);
  const [lo, hi] = playersLeftRange(st, c.stage);
  if (!(lo <= hi && lo >= 2 && hi <= base.fieldSize && Number.isInteger(lo) && Number.isInteger(hi))) fail('range invalid', `${name} [${lo},${hi}]`);
  let sp;
  try { sp = sat ? satelliteSpot(base, c, st, rand) : c.stacks === 'field' ? fieldSpot(base, c, st, rand) : generateSpot(base, c, rand); }
  catch (e) { fail('throw: ' + (e as Error).message.slice(0, 120), name); return; }
  spots++;
  const s = sp.game.stacks, left = sp.settings.playersLeft, n = s.length;
  if (!sat && !c.ftBubble && (left < lo || left > hi)) fail('left outside range', `${name} ${left} [${lo},${hi}]`);
  if (left <= equalSeats(sp.settings)) fail('everyone seated', `${name} left ${left}`);
  if (n > left) fail('more seats than players', `${name} ${n}>${left}`);
  if (n !== (sat ? satSeats : drillSeats)(left, c)) fail('seat count', `${name} n ${n} left ${left}`);
  if (s.some((x) => !(x >= MIN_BB) || Math.abs(x * 2 - Math.round(x * 2)) > 1e-9)) fail('stack grid/min', `${name} ${s}`);
  if (!sp.candidates.length) fail('no candidate', name);
  const errs = validateSettings(sp.settings);
  if (errs.length) fail('spot settings invalid: ' + errs[0], name);
  if (c.stacks === 'field' && !sat) {
    const A = st.avgStackBb, h = s[sp.candidates[0].hero];
    if (Math.max(...s) > Math.max(20, fieldMax(A))) fail('stack over cap', `${name} ${s}`);
    if (h < c.minBb || h > c.maxBb) fail('hero out of range', `${name} ${h}`);
    if (!pushFoldNodeOk(s, sp.candidates[0])) fail('node not ok', `${name} ${s}`);
    const nd = sp.candidates[0], fx = [...new Set([nd.hero, nd.opener])], F = fx.reduce((a, i) => a + s[i], 0), fr = n - fx.length;
    const want = Math.min(F + fr * fieldMax(A), Math.max(F + fr * MIN_BB, n * A));
    if (2 * n > left && want !== n * A) fail('INFO: n*A out of reach, stage ' + c.stage + ' n ' + n, `${name} A ${A} ${s}`);
    if (2 * n > left && Math.abs(sum(s) - want) > 0.5) fail('whole table sum != n*A', `${name} n ${n} A ${A} sum ${sum(s)} ${s}`);
  }
  if (sp.candidates.some((x) => x.hero >= n || x.opener >= n || (x.action === 'open' && !c.nodes.includes('open')) || (x.action === 'call' && !c.nodes.includes('call')))) fail('candidate type/seat', name);
  if (level && !policyAllows(level, { spot: sp, r: { node: sp.candidates[0], stacks: s } })) fail(`level ${level} policy rejects its own spot`, `${name} left ${left} n ${n}`);
}
for (const [name, base] of bases) for (const ts of [2, 6, 7, 8, 9] as const) {
  if (base.eventType === 'sng' && base.fieldSize > 2 * ts) continue; // not a valid SNG at this table
  const d = { ...defaultDrillConfig(base), tableSize: ts, source: 'random' as const };
  const rand = rng(ts * 1000 + name.length);
  for (const stage of DRILL_STAGES) for (const model of ['auto', 'icm'] as const) for (const [minBb, maxBb] of [[5, 15], [2, 2], [20, 20]]) for (const pko of [false, true]) for (const stacks of ['field', 'random', 'equal'] as const) {
    const c: DrillConfig = { ...d, stage, model, minBb, maxBb, pko, stacks };
    if (drillConfigErrors(c, base).length) { rejected++; continue; }
    for (let i = 0; i < Math.max(1, N / 6); i++) check(`${name} ts${ts} ${stage} ${drillMode(c)} ${minBb}-${maxBb} pko${+pko} ${stacks}`, base, { ...c, nodes: balancedNodes(c.nodes, { open: i, call: 1 }, rand) }, rand);
  }
  for (const lv of [1, 2, 3, 4] as DrillLevel[]) {
    if (levelConfigErrors(d, lv, base).length) { rejected++; continue; }
    for (let i = 0; i < N; i++) { const c = levelSpotConfig(d, lv, base, rand); check(`${name} ts${ts} L${lv} ${c.stage}${c.ftBubble ? '+ftb' : ''}`, base, c, rand, lv); }
  }
}
console.log(`spots ${spots}, configs rejected up front ${rejected}`);
for (const [k, v] of bad) console.log(`FAIL ${k}: ${v.n}x, e.g. ${v.ex}`);
console.log('ranges (mid / bubble / itm / finalTable):');
for (const [name, b] of bases.filter(([x]) => /\/(6|9|18|45|100|1000)$/.test(x) && !/^ko/.test(x))) for (const ts of [2, 6, 9] as const)
  console.log(name.padEnd(20), 'ts' + ts, 'paid', paidCount(b), (['mid', 'bubble', 'itm', 'finalTable'] as const).map((stage) => { const s = drillStageSettings(b, { tableSize: ts, stage, pko: false, stacks: 'field' }); const r = playersLeftRange(s, stage); return `${r[0]}..${r[1]} (${drillSeats(r[0], { tableSize: ts })}-h)`; }).join(' | '));
// rescaleStacks fuzz: sum within 0.5 of the reachable total, bounds, fixed untouched, order of free seats kept
const r2 = rng(9); let rs = 0;
for (let i = 0; i < 20000; i++) {
  const n = 2 + Math.floor(r2() * 8), hi = [20, 45, 90, 100][Math.floor(r2() * 4)];
  const x = Array.from({ length: n }, () => Math.round((2 + r2() * (hi - 2)) * 2) / 2), fixed = [...new Set([0, Math.floor(r2() * n)])];
  const total = Math.round(r2() * n * hi * 2) / 2, o = rescaleStacks(x, fixed, total, 2, hi), fr2 = x.map((_, j) => j).filter((j) => !fixed.includes(j));
  const F = sum(fixed.map((j) => x[j])), t = Math.min(F + fr2.length * hi, Math.max(F + fr2.length * 2, total));
  if (Math.abs(sum(o) - t) > 0.5 || fixed.some((j) => o[j] !== x[j]) || fr2.some((j) => o[j] < 2 || o[j] > hi) || fr2.some((j) => fr2.some((k) => x[j] < x[k] && o[j] > o[k] + 0.5))) { if (rs++ < 3) console.log('RESCALE', x, fixed, total, hi, '->', o); }
}
console.log('rescale fuzz violations', rs, '| no free seat:', rescaleStacks([5, 6], [0, 1], 60, 2, 90));
