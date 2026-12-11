// poker-critic B-58 (adapted from pc-dog-sat.mts): satellite bubble scenario (B-60) on the branch generator.
// Part 1 (pure, many draws): players left, hero bucket, hero stack vs A, node type / position.
// Part 2 (solve n spots): the node the drill keeps (skipDegenerate), play %, AA freq, premium node, AA call/fold loss in
// % seat and bounded bb, worst bounded loss vs the hero's stack, plus safe medium / tiny shover lessons.
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withEventType, withFieldSize, paidCount } from '../../src/lib/tournament';
import { defaultDrillConfig, drillStageSettings, scoreDecision, heroUnit } from '../../src/lib/drill';
import { generateDrillSpot, satelliteDraw } from '../../src/lib/drillSatellite';
import { premiumNode, dealAt, PREMIUM } from '../../src/lib/drillPremium';
import { rangeWeight } from '../../src/lib/hands';
const playShare = (r: { freq: ArrayLike<number> }) => rangeWeight(r.freq); // inlined in drillPremium (B-58 simplify)
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, pickDrillNodes, isDegenerate } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
const m = shippedMatrix();
const AA = HAND_CLASSES.findIndex((h) => h.label === 'AA');
const s = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
const cfg = { ...defaultDrillConfig(s), stage: 'bubble' as const, model: 'auto' as const, pko: false };
const st = drillStageSettings(s, cfg);
console.log({ seats: paidCount(st), left: st.playersLeft, avg: st.avgStackBb, tableSize: cfg.tableSize, model: cfg.model, source: cfg.source });
// Part 1
const r1 = rng(4242);
const left: Record<number, number> = {}; const hero: number[] = []; let over20 = 0, overA = 0, opens = 0, calls = 0;
const bucket: Record<string, number> = {};
const N1 = 3000;
for (let i = 0; i < N1; i++) {
  const sp = generateDrillSpot(s, cfg, r1);
  left[sp.settings.playersLeft] = (left[sp.settings.playersLeft] ?? 0) + 1;
  const node = sp.candidates[0];
  const h = sp.game.stacks[node.hero]; hero.push(h);
  if (h > 20) over20++; if (h > st.avgStackBb) overA++;
  node.action === 'open' ? opens++ : calls++;
}
for (let i = 0; i < N1; i++) { const d = satelliteDraw(8, 28, ['open', 'call'], r1); bucket[d.bucket] = (bucket[d.bucket] ?? 0) + 1; }
hero.sort((a, b) => a - b);
console.log('players left', left, 'hero>20bb', (over20 / N1).toFixed(3), 'hero>A', (overA / N1).toFixed(3), 'hero p10/50/90', hero[N1 * 0.1 | 0], hero[N1 / 2 | 0], hero[N1 * 0.9 | 0], 'open/call', opens, calls, 'buckets', bucket);
// Part 2
const nSpots = Number(process.argv[2] ?? 30);
const r2 = rng(12345);
let kept = 0, premN = 0, aaFoldKept = 0, aaCallKept = 0, degenSkipped = 0, worstRatio = 0, premDealt = 0, premTot = 0, fallbackNoNode = 0;
for (let i = 0; i < nSpots; i++) {
  const sp = generateDrillSpot(s, cfg, r2);
  const g = sp.game;
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const all = sp.candidates.map((n) => studyReport(m, g, res, n));
  degenSkipped += all.filter((r) => isDegenerate(r)).length;
  const [r0] = pickDrillNodes(sp.candidates, (n) => all[sp.candidates.indexOf(n)], 1, true);
  if (!r0) { fallbackNoNode++; console.log(`spot ${i}: NO kept node (candidates ${sp.candidates.length})`); continue; }
  kept++;
  const r = { ...r0, sat: sp.sat } as any;
  const node = r.node, hs = g.stacks[node.hero];
  const des = sp.candidates[0];
  const isDes = des.action === node.action && des.opener === node.opener;
  const aaWrong = r.freq[AA] > 0.5 ? 'fold' : 'play';
  const aa = scoreDecision(r, AA, aaWrong);
  const aaOld = scoreDecision({ ...r0, stacks: undefined, node: undefined } as any, AA, aaWrong);
  let worst = 0, worstH = 0;
  for (let h = 0; h < 169; h++) { if (!Number.isFinite(r.evAction[h])) continue; const sc = scoreDecision(r, h, r.evAction[h] >= r.evFold[h] ? 'fold' : 'play'); if (sc.lossBb > worst) { worst = sc.lossBb; worstH = h; } }
  worstRatio = Math.max(worstRatio, worst / hs);
  const prem = premiumNode(r);
  if (prem) { premN++; const rr = rng(i + 1); for (let k = 0; k < 400; k++) { premTot++; const d = dealAt(r, null, 0.6, rr); if (PREMIUM.includes(d.cls)) premDealt++; } }
  if (node.action === 'call' && r.freq[AA] < 0.5) aaFoldKept++;
  if (node.action === 'call' && r.freq[AA] >= 0.5) aaCallKept++;
  const A = sp.settings.avgStackBb;
  console.log(`spot ${i}: left=${sp.settings.playersLeft} stacks=${g.stacks.join(',')} ${node.action === 'open' ? 'open' : 'call vs ' + sp.labels[node.opener] + '(' + g.stacks[node.opener] + ')'} hero=${sp.labels[node.hero]} ${hs}bb (${(hs / A).toFixed(2)}A) designated=${isDes} play ${(100 * playShare(r)).toFixed(1)}% AA=${r.freq[AA].toFixed(2)} prem=${prem} seatEq(fold AA)=${(r.evFold[AA] * sp.sat! * 100).toFixed(1)}% AA-${aaWrong}: ${(aa.lossShare! * sp.sat! * 100).toFixed(1)}% seat ${aa.lossBb.toFixed(2)}bb ${aa.grade} (marginal unit ${aaOld.lossBb.toFixed(1)}bb ${aaOld.grade}) worst ${HAND_CLASSES[worstH].label} ${worst.toFixed(2)}bb`);
}
console.log({ nSpots, kept, fallbackNoNode, degenerateCandidatesSkipped: degenSkipped, premiumNodes: premN, premShareAtPremNodes: (premDealt / Math.max(1, premTot)).toFixed(3), callAAFold: aaFoldKept, callAACall: aaCallKept, worstLossOverStack: worstRatio.toFixed(3) });
// PC example and the worst trash call (hand-built safe seat from the dogfood script)
const pcEx = { evAction: Array(169).fill(0.0849), evFold: Array(169).fill(0.0966), freq: Array(169).fill(0), chipValue: 0.003, heroChipValue: 0.0002, mode: 'icm', stacks: [17, 18, 5.5], node: { action: 'call', hero: 0, opener: 1 }, sat: 10 } as any;
const e = scoreDecision(pcEx, AA, 'play');
console.log(`PC example: ${(e.lossShare! * 10 * 100).toFixed(1)}% seat, ${e.lossBb.toFixed(2)}bb, ${e.grade}`);
