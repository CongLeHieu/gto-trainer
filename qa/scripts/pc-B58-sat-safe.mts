// poker-critic B-58: does the satellite "safe seat" call scenario (B-60) produce the fold-AA lesson? Solves only the
// designated call node of safe-bucket spots (hero ≥ 1.3·A), split into medium (≥ 0.5·A) and tiny (≤ 0.3·A) shovers,
// and prints AA's frequency and margin, the hero's seat equity, and hero / shover / short-stack context.
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { defaultDrillConfig, scoreDecision } from '../../src/lib/drill';
import { generateDrillSpot } from '../../src/lib/drillSatellite';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { rangeWeight } from '../../src/lib/hands';
const playShare = (r: { freq: ArrayLike<number> }) => rangeWeight(r.freq); // inlined in drillPremium (B-58 simplify)
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
const m = shippedMatrix();
const AA = HAND_CLASSES.findIndex((h) => h.label === 'AA');
const s = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
const cfg = { ...defaultDrillConfig(s), stage: 'bubble' as const, model: 'auto' as const, pko: false, nodes: ['call' as const] };
const want = { medium: Number(process.argv[2] ?? 10), tiny: Number(process.argv[3] ?? 6) };
const got = { medium: 0, tiny: 0 }, fold = { medium: 0, tiny: 0 };
const rand = rng(99);
for (let i = 0; i < 5000 && (got.medium < want.medium || got.tiny < want.tiny); i++) {
  const sp = generateDrillSpot(s, cfg, rand);
  const A = sp.settings.avgStackBb, node = sp.candidates[0], g = sp.game;
  if (node.action !== 'call' || g.stacks[node.hero] < 1.3 * A) continue;
  const sh = g.stacks[node.opener];
  const kind = sh <= 0.3 * A ? 'tiny' : sh >= 0.5 * A ? 'medium' : null;
  if (!kind || got[kind] >= want[kind]) continue;
  got[kind]++;
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const r = { ...studyReport(m, g, res, node), sat: sp.sat } as any;
  const f = r.freq[AA];
  if (f < 0.5) fold[kind]++;
  const sc = scoreDecision(r, AA, f < 0.5 ? 'play' : 'fold');
  const shorts = g.stacks.filter((x: number, k: number) => k !== node.hero && x <= 0.35 * A).length;
  console.log(`${kind} left=${sp.settings.playersLeft} hero ${sp.labels[node.hero]} ${g.stacks[node.hero]}bb vs ${sp.labels[node.opener]} ${sh}bb (hero after a loss ${(g.stacks[node.hero] - sh).toFixed(1)}bb) shortsAtTable=${shorts} field=${(g.field ?? []).map((x: any) => x.count + 'x' + x.stack.toFixed(1)).join(' ')} stacks=${g.stacks.join(',')} | call ${(100 * playShare(r)).toFixed(1)}% AA=${f.toFixed(2)} wrong-AA loss ${(sc.lossShare * sp.sat! * 100).toFixed(2)}% seat ${sc.grade}`);
}
console.log({ got, aaFolds: fold });
