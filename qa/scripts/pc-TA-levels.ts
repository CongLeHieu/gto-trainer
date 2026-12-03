// poker-critic T-A: what Cấp 1 / Cấp 2 actually deal, and how simulated players fare against the adaptive thresholds.
// Run: npx vite-node qa/scripts/pc-TA-levels.ts [spotsPerStage]
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { withFieldSize, sitePreset } from '../../src/lib/tournament';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, effectiveStack } from '../../src/lib/study';
import { defaultDrillConfig, DrillConfig, DRILL_STAGES, generateSpot, pickDrillNodes, hardClasses, scoreDecision, drillStats, heroDiffBb } from '../../src/lib/drill';
import { clearClasses, dealForLevel, levelConfig } from '../../src/lib/drillLevel';
import { positionLabels } from '../../src/lib/pushfoldMulti';
import { shippedTieMatrix } from '../../tests/helpers';
import { writeFileSync } from 'node:fs';

const m = shippedTieMatrix();
const base = withFieldSize(sitePreset('gg'), 1000);
const SPOTS = Number(process.argv[2] ?? 10);
const DEALS = 150;
const f2 = (x: number) => x.toFixed(2);
const q = (a: number[], p: number) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };
const label = (h: number) => HAND_CLASSES[h].label;
// Simple "top x% by a fixed strength order" heuristic: hand class strength by Chen-ish rank via HU equity vs random.
const vsRandom = HAND_CLASSES.map((_, h) => { let s = 0, w = 0; for (let j = 0; j < 169; j++) { const ww = (m as any).w[h * 169 + j]; s += ww * (m as any).eq[h * 169 + j]; w += ww; } return s / w; });
// STRENGTH[h] = cumulative combo share of classes at least as strong (vs random): "top x%" of hands.
const STRENGTH: number[] = new Array(169);
{ const ord = HAND_CLASSES.map((_, h) => h).sort((a, b) => vsRandom[b] - vsRandom[a]); let acc = 0; for (const h of ord) { acc += HAND_CLASSES[h].combos.length; STRENGTH[h] = acc / 1326; } }

type Row = { grade: any; ev_loss_bb: number; stake_bb: number; ev_loss_icm: number | null };
const dump: any = {};
for (const level of [1, 2] as const) {
  for (const stage of DRILL_STAGES) {
    const c0: DrillConfig = { ...defaultDrillConfig({ ...base, stage: stage as any }), stage, nodes: ['open', 'call'] };
    const c = levelConfig(c0, level);
    const rand = rng(17 + level);
    const dealtCounts = new Map<number, number>();
    let play = 0, fold = 0, nDeals = 0, clearEmpty = 0, nSpots = 0;
    const clearN: number[] = [], absD: number[] = [], posCount: Record<string, number> = {}, effs: number[] = [];
    const rows: Record<string, Row[]> = { solver: [], alwaysFold: [], alwaysPlay: [], top20: [], top35: [], coin: [] };
    for (let i = 0; i < SPOTS; i++) {
      const sp = generateSpot(base, c, rand);
      const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
      const rs = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), sp.game.mode === 'icm' ? 3 : 1);
      for (const r of rs) {
        nSpots++;
        const cl = clearClasses(r);
        clearN.push(cl.length);
        if (!cl.length) clearEmpty++;
        const pos = positionLabels(r.stacks.length)[r.node.hero] + (r.node.action === 'call' ? 'vs' + positionLabels(r.stacks.length)[r.node.opener] : '');
        posCount[pos] = (posCount[pos] ?? 0) + 1;
        effs.push(effectiveStack(r.stacks, r.node));
        // width of the solver's range in this node (combo%)
        const width = r.freq.reduce((a, f, h) => a + f * HAND_CLASSES[h].combos.length, 0) / 1326;
        const order = HAND_CLASSES.map((_, h) => h).sort((a, b) => heroDiffBb(r, b) - heroDiffBb(r, a)); void order;
        for (let d = 0; d < DEALS; d++) {
          const dh = dealForLevel(r, level, c.hardShare, rand);
          nDeals++;
          dealtCounts.set(dh.cls, (dealtCounts.get(dh.cls) ?? 0) + 1);
          if (r.freq[dh.cls] >= 0.5) play++; else fold++;
          absD.push(Math.abs(heroDiffBb(r, dh.cls)));
          const mk = (a: 'play' | 'fold'): Row => { const s = scoreDecision(r, dh.cls, a); return { grade: s.grade, ev_loss_bb: s.lossBb, stake_bb: s.stakeBb, ev_loss_icm: s.lossShare }; };
          rows.solver.push(mk(r.freq[dh.cls] >= 0.5 ? 'play' : 'fold'));
          rows.alwaysFold.push(mk('fold'));
          rows.alwaysPlay.push(mk('play'));
          rows.coin.push(mk(rand() < 0.5 ? 'play' : 'fold'));
          // top-x% player by a fixed hand ranking (pairs/high cards): approximated by HAND_CLASSES strength via preflop equity rank
          const rank = STRENGTH[dh.cls];
          rows.top20.push(mk(rank <= 0.2 ? 'play' : 'fold'));
          rows.top35.push(mk(rank <= 0.35 ? 'play' : 'fold'));
        }
        void width;
      }
    }
    const top = [...dealtCounts.entries()].sort((a, b) => b[1] - a[1]);
    const share = (k: number) => top.slice(0, k).reduce((a, x) => a + x[1], 0) / nDeals;
    console.log(`\n=== Cấp ${level} / ${stage}: ${nSpots} nodes, ${nDeals} deals; nodes ${JSON.stringify(posCount)}`);
    console.log(`eff stack p10/p50/p90 ${f2(q(effs, .1))}/${f2(q(effs, .5))}/${f2(q(effs, .9))}`);
    if (level === 1) console.log(`clear classes per node: min ${q(clearN, 0)} p50 ${q(clearN, .5)} max ${q(clearN, 1)}; nodes with none: ${clearEmpty}`);
    console.log(`distinct classes dealt ${top.length}; top-10 classes share ${f2(share(10))}; correct answer: play ${f2(play / nDeals)} fold ${f2(fold / nDeals)}`);
    console.log(`|diff| bb dealt: p10 ${f2(q(absD, .1))} p50 ${f2(q(absD, .5))} p90 ${f2(q(absD, .9))}; <1bb: ${f2(absD.filter((x) => x < 1).length / absD.length)}`);
    console.log(`most dealt: ${top.slice(0, 12).map(([h, n]) => `${label(h)}:${n}`).join(' ')}`);
    for (const [k, v] of Object.entries(rows)) { const s = drillStats(v); console.log(`  ${k.padEnd(10)} good% ${f2(s.goodPct)} acc ${f2(s.accuracy)} counts ${JSON.stringify(s.counts)}`); }
    dump[`${level}/${stage}`] = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v]));
  }
}
writeFileSync('/tmp/claude-0/-home-user-gto-trainer/c2b3d0f1-c354-5592-9dbc-cb98e0a7008b/scratchpad/pc-TA-rows.json', JSON.stringify(dump));
