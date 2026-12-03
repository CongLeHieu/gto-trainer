// poker-critic B-6: drill spot realism and grading measurements on the solver path the worker uses.
// Run: npx vite-node qa/scripts/pc-B6-drill.ts [spotsPerStage]
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { withFieldSize, sitePreset } from '../../src/lib/tournament';
import { solveMultiPushFold, bountyBb } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import {
  dealHand, defaultDrillConfig, DrillConfig, DRILL_STAGES, generateSpot, pickDrillNodes, hardClasses, scoreDecision,
  drillStats, drillMode, drillPko,
} from '../../src/lib/drill';
import { shippedTieMatrix } from '../../tests/helpers';

const m = shippedTieMatrix();
const base = withFieldSize(sitePreset('gg'), 1000);
const SPOTS = Number(process.argv[2] ?? 12);
const DEALS = 200;
const q = (a: number[], p: number) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
const f2 = (x: number) => x.toFixed(2);

for (const stage of DRILL_STAGES) {
  const c: DrillConfig = { ...defaultDrillConfig({ ...base, stage: stage === 'early' ? 'early' : stage === 'bubble' ? 'bubble' : stage === 'itm' ? 'itm' : 'finalTable' }), stage };
  const rand = rng(7);
  let none = 0, t0 = Date.now();
  const hardAbs: number[] = [], randAbs: number[] = [], hardCount: number[] = [];
  let mixedBig = 0, mixedN = 0, bestButZero = 0, nodeCounts: Record<string, number> = {};
  let neutralShare = 0, dealtN = 0;
  const heroRatio: number[] = []; const bountyCmp: string[] = []; const widths: string[] = [];
  const rowsBoundaryBlind: any[] = [], rowsMajority: any[] = [], rowsRandomPick: any[] = [], rowsAlwaysPlay: any[] = [];
  let info = '';
  for (let i = 0; i < SPOTS; i++) {
    const sp = generateSpot(base, c, rand);
    if (i === 0) info = `playersLeft=${sp.settings.playersLeft} paid=${sp.settings.payouts.length} avgStack=${sp.settings.avgStackBb} pool=${sp.pool} field=${JSON.stringify(sp.game.field)} ante=${JSON.stringify(sp.game.ante)} mode=${drillMode(c)} pko=${drillPko(c)} bountyBb(1x)=${bountyBb(sp.settings)?.toFixed(2)}`;
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const r = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1)[0] ?? null;
    if (!r) { none++; continue; }
    nodeCounts[`${r.node.action}`] = (nodeCounts[r.node.action] ?? 0) + 1;
    if (r.mode === 'icm') heroRatio.push(r.heroChipValue / r.chipValue);
    const bb1 = bountyBb(sp.settings);
    if (bb1 !== null && r.mode === 'icm') bountyCmp.push(`${f2(bb1)} vs ${f2(bb1 / (sp.settings.playersLeft * sp.settings.avgStackBb) / r.chipValue)}`);
    if (r.mode === 'icm') {
      const cg = { ...sp.game, mode: 'chipEV' as const }; delete (cg as any).payouts; delete (cg as any).field;
      if (cg.bounty) cg.bounty = { ...cg.bounty, buyIn: bb1! / 0.375 };
      const rc = studyReport(m, cg, solveMultiPushFold(m, cg, STUDY_SOLVE), r.node);
      const w = (f: number[]) => f.reduce((a, x, h) => a + x * HAND_CLASSES[h].combos.length, 0) / 1326 * 100;
      widths.push(`${r.node.action}${r.node.hero}/${r.node.opener} st${r.stacks[r.node.hero]} icm ${w(r.freq).toFixed(0)}% chip ${w(rc.freq).toFixed(0)}%`);
    }
    const hard = hardClasses(r);
    hardCount.push(hard.length);
    for (let h = 0; h < 169; h++) {
      const f = r.freq[h];
      if (f > 0.25 && f < 0.75) { mixedN++; if (Math.abs(r.diffBb[h]) >= 0.05) mixedBig++; }
      if ((r.diffBb[h] >= 0 && f < 0.25) || (r.diffBb[h] < 0 && f > 0.75)) bestButZero++;
    }
    const dr = rng(1000 + i);
    for (let d = 0; d < DEALS; d++) {
      const dh = dealHand(r, c.hardShare, dr);
      const a = Math.abs(r.diffBb[dh.cls]);
      (dh.hard ? hardAbs : randAbs).push(a);
      dealtN++; if (a < 0.05) neutralShare++;
      const maj = r.freq[dh.cls] >= 0.5 ? 'play' : 'fold';
      const mk = (act: 'play' | 'fold') => { const s = scoreDecision(r, dh.cls, act); return { grade: s.grade, ev_loss_bb: s.lossBb, stake_bb: s.stakeBb, ev_loss_icm: s.lossShare }; };
      rowsMajority.push(mk(maj));
      rowsRandomPick.push(mk(dr() < 0.5 ? 'play' : 'fold'));
      rowsAlwaysPlay.push(mk('play'));
      const ev = r.diffBb[dh.cls] >= 0 ? 'play' : 'fold';
      rowsBoundaryBlind.push(mk(Math.abs(r.diffBb[dh.cls]) > 0.5 ? ev : (ev === 'play' ? 'fold' : 'play')));
    }
  }
  const st = (rows: any[]) => { const s = drillStats(rows); return `acc ${f2(s.accuracy)} bb/100 ${f2(s.bbPer100)} grades ${JSON.stringify(s.counts)}`; };
  console.log(`\n=== ${stage} (${SPOTS} spots, ${((Date.now() - t0) / SPOTS / 1000).toFixed(1)}s/spot) ${info}`);
  console.log(`no drillable node: ${none}; nodes ${JSON.stringify(nodeCounts)}; hard classes/spot median ${q(hardCount, 0.5)} (min ${q(hardCount, 0)}, max ${q(hardCount, 1)})`);
  console.log(`|diffBb| dealt hard: p25 ${f2(q(hardAbs, .25))} p50 ${f2(q(hardAbs, .5))} p75 ${f2(q(hardAbs, .75))} p90 ${f2(q(hardAbs, .9))} max ${f2(q(hardAbs, 1))}; share >1bb ${f2(hardAbs.filter((x) => x > 1).length / hardAbs.length)}`);
  console.log(`|diffBb| dealt random: p50 ${f2(q(randAbs, .5))} p90 ${f2(q(randAbs, .9))}; dealt hands with |diff|<0.05: ${f2(neutralShare / dealtN)}`);
  console.log(`mixed classes (0.25<f<0.75): ${mixedN}, of which |diff|>=0.05bb: ${mixedBig}; classes where solver majority disagrees with EV sign: ${bestButZero}`);
  if (heroRatio.length) console.log(`heroChipValue/avgChipValue: p10 ${f2(q(heroRatio, .1))} p50 ${f2(q(heroRatio, .5))} p90 ${f2(q(heroRatio, .9))}`);
  if (bountyCmp.length) console.log(`bounty 1x: bountyBb() shown in why vs ICM bb-equivalent: ${bountyCmp.slice(0, 5).join('; ')}`);
  if (widths.length) console.log(`ICM vs chipEV range width: ${widths.join('; ')}`);
  console.log(`always solver majority: ${st(rowsMajority)}`);
  console.log(`right iff |diff|>0.5bb: ${st(rowsBoundaryBlind)}`);
  console.log(`coin-flip answers:      ${st(rowsRandomPick)}`);
  console.log(`always shove/call:      ${st(rowsAlwaysPlay)}`);
}
