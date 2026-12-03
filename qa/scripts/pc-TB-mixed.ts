// poker-critic T-B: how many mixed hands per drill node (drillRng isMixed), their EV gaps, the realised Cấp 3 deal mix,
// solver-frequency stability of the mixed classes, and how three player types fare at the Cấp 3 gate.
// Run: npx vite-node qa/scripts/pc-TB-mixed.ts [spotsPerStage]
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { withFieldSize, sitePreset } from '../../src/lib/tournament';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { defaultDrillConfig, DrillConfig, DRILL_STAGES, generateSpot, pickDrillNodes, scoreDecision, heroDiffBb, isGood, GRADE_LIMITS } from '../../src/lib/drill';
import { dealForLevel, levelConfig, adaptStep, LevelState } from '../../src/lib/drillLevel';
import { isMixed, mixedClasses, dealRng, drawRoll, rngScore, rngThreshold, rngAction } from '../../src/lib/drillRng';
import { timeoutScore } from '../../src/lib/drillTimebank';
import { shippedTieMatrix } from '../../tests/helpers';

const m = shippedTieMatrix();
const base = withFieldSize(sitePreset('gg'), 1000);
const SPOTS = Number(process.argv[2] ?? 6);
const DEALS = 200;
const f2 = (x: number) => x.toFixed(2), f3 = (x: number) => x.toFixed(3);
const q = (a: number[], p: number) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
const label = (h: number) => HAND_CLASSES[h].label;
const LONG = { evs: true, target: 0.00002, maxIterations: 20000 } as const;

type Res = { g: any; h: boolean; t?: boolean; mixed: boolean };
const seqs: Record<string, Res[]> = { rngPerfect: [], evBest: [], majority: [], rngPerfect_to10: [], rngPerfect_to20: [] };
const allMixedDiff: number[] = [], mixedPerNode: number[] = [], bandNoGap: number[] = [], freqShift: number[] = [], flipped: string[] = [];
let nodes = 0, nodesWithMixed = 0, deals = 0, mixedDeals = 0, hardDeals = 0;
const rand = rng(99);

for (const stage of DRILL_STAGES) {
  const c0: DrillConfig = { ...defaultDrillConfig({ ...base, stage: stage as any }), stage, nodes: ['open', 'call'] };
  const c = levelConfig(c0, 3);
  let sNodes = 0, sMixed = 0;
  for (let i = 0; i < SPOTS; i++) {
    const sp = generateSpot(base, c, rand);
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const longRes = i < 2 ? solveMultiPushFold(m, sp.game, LONG) : null;
    const rs = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), sp.game.mode === 'icm' ? 3 : 1);
    for (const r of rs) {
      nodes++; sNodes++;
      const mix = mixedClasses(r);
      mixedPerNode.push(mix.length);
      if (mix.length) { nodesWithMixed++; sMixed++; }
      for (const h of mix) allMixedDiff.push(Math.abs(heroDiffBb(r, h)));
      bandNoGap.push(r.freq.filter((f, h) => f >= 0.1 && f <= 0.9 && !isMixed(r, h)).length);
      if (longRes) {
        const r2 = studyReport(m, sp.game, longRes, r.node);
        for (const h of mix) {
          freqShift.push(Math.abs(r.freq[h] - r2.freq[h]));
          if ((r.freq[h] >= 0.5) !== (r2.freq[h] >= 0.5) || !isMixed(r2, h)) flipped.push(`${stage} ${label(h)} ${f2(r.freq[h])}->${f2(r2.freq[h])}${isMixed(r2, h) ? '' : '(pure)'}`);
        }
      }
      for (let d = 0; d < DEALS; d++) {
        const dh = dealRng(r, () => dealForLevel(r, 3, c.hardShare, rand), rand);
        const roll = drawRoll(rand);
        deals++;
        const mx = isMixed(r, dh.cls);
        if (mx) mixedDeals++;
        if (dh.hard) hardDeals++;
        const best = scoreDecision(r, dh.cls, 'play').best;
        const t = rngThreshold(r.freq[dh.cls]);
        const grade = (a: 'play' | 'fold') => rngScore(r, dh.cls, roll, scoreDecision(r, dh.cls, a)).score.grade;
        const rngA = mx ? rngAction(roll, t) : best;
        seqs.rngPerfect.push({ g: grade(rngA), h: dh.hard, mixed: mx });
        seqs.evBest.push({ g: grade(best), h: dh.hard, mixed: mx });
        seqs.majority.push({ g: grade(r.freq[dh.cls] >= 0.5 ? 'play' : 'fold'), h: dh.hard, mixed: mx });
        for (const [k, p] of [['rngPerfect_to10', 0.1], ['rngPerfect_to20', 0.2]] as const) {
          const to = rand() < p;
          const g = to ? rngScore(r, dh.cls, roll, timeoutScore(r, dh.cls), true).score.grade : grade(rngA);
          seqs[k].push({ g, h: dh.hard, t: to, mixed: mx });
        }
      }
    }
  }
  console.log(`${stage}: nodes ${sNodes}, with ≥1 mixed ${sMixed}`);
}
console.log(`\nnodes ${nodes}; with ≥1 mixed class ${nodesWithMixed} (${f2(nodesWithMixed / nodes)}); mixed/node p50 ${q(mixedPerNode, .5)} p90 ${q(mixedPerNode, .9)} max ${q(mixedPerNode, 1)}`);
console.log(`freq in [0.1,0.9] but |diff| ≥ ${GRADE_LIMITS.inaccuracy}bb (shown as "Tay thuần"): per node p50 ${q(bandNoGap, .5)} max ${q(bandNoGap, 1)}, total ${bandNoGap.reduce((a, b) => a + b, 0)}`);
console.log(`|diff| of mixed classes (bb): n ${allMixedDiff.length} p50 ${f3(q(allMixedDiff, .5))} p90 ${f3(q(allMixedDiff, .9))} max ${f3(q(allMixedDiff, 1))}; ≥0.05bb: ${allMixedDiff.filter((x) => x >= 0.05).length}`);
console.log(`Cấp 3 deals ${deals}: mixed ${f2(mixedDeals / deals)}, hard-flagged ${f2(hardDeals / deals)}`);
console.log(`freq shift STUDY_SOLVE vs long solve on mixed classes: n ${freqShift.length} p50 ${f3(q(freqShift, .5))} p90 ${f3(q(freqShift, .9))} max ${f3(q(freqShift, 1))}; majority flips / no longer mixed: ${flipped.length}`);
console.log(flipped.slice(0, 15).join('\n'));

// Per-player hard-decision Best/Correct %, mixed-hand Best/Correct %, and the adaptive gate from Cấp 3.
for (const [k, seq] of Object.entries(seqs)) {
  const hard = seq.filter((x) => x.h || x.t), mixed = seq.filter((x) => x.mixed);
  const hg = hard.filter((x) => isGood(x.g)).length / hard.length;
  const mg = mixed.filter((x) => isGood(x.g)).length / Math.max(1, mixed.length);
  // Gate: 400 runs of 150 decisions drawn at random from this player's results, starting at Cấp 3 (Cấp 4 for timeouts).
  const start = k.includes('_to') ? 4 : 3;
  let up = 0, down = 0;
  for (let run = 0; run < 400; run++) {
    let st: LevelState = { v: 1, level: start as any, auto: true, window: [] };
    for (let i = 0; i < 150; i++) {
      const x = seq[Math.floor(rand() * seq.length)];
      const o = adaptStep(st, { grade: x.g, ev_loss_bb: 0, stake_bb: 0, spot: { level: st.level, hard: x.h, ...(x.t ? { timeout: true } : {}) } });
      if (o.change) { if (o.change.dir === 'up') up++; else down++; break; }
      st = o.state;
    }
  }
  console.log(`${k.padEnd(16)} hard good ${f2(hg)}  mixed good ${f2(mg)}  from Cấp ${start} in 150 decisions: up ${f2(up / 400)} down ${f2(down / 400)}`);
}
