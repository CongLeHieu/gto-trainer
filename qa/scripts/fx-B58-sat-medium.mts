// fixer B-58 (P-1): AA at the shipped "safe vs medium shover" satellite spots. Draws satellite bubble call tables with
// the shipped satelliteTable, keeps the safe-vs-medium ones (`medium`: hero 1.0–1.3·A and deepest, shover 0.55–0.75 ×
// hero, stone bubble), rebuilds them with the shipped satelliteSpot (same PRNG draws replayed), solves the designated
// node and counts AA folds. Usage: npx vite-node qa/scripts/fx-B58-sat-medium.mts [n] [seed]
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { defaultDrillConfig, drillStageSettings, scoreDecision } from '../../src/lib/drill';
import { withSpotUnits } from '../../src/lib/drillUnits';
import { satelliteSpot, satelliteTable } from '../../src/lib/drillSatellite';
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
const stage = drillStageSettings(s, cfg);
const want = Number(process.argv[2] ?? 12);
const rand = rng(Number(process.argv[3] ?? 99));
let got = 0, folds = 0, seen = 0;
const grades: Record<string, number> = {};
while (got < want) {
  const seq: number[] = [];
  const { draw } = satelliteTable(stage, cfg, () => { const x = rand(); seq.push(x); return x; });
  seen++;
  if (!draw.medium) continue;
  let i = 0;
  const sp = satelliteSpot(s, cfg, stage, () => (i < seq.length ? seq[i++] : rand()));
  const node = sp.candidates[0], g = sp.game, hs = g.stacks[node.hero], sh = g.stacks[node.opener];
  got++;
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const r = withSpotUnits(studyReport(m, g, res, node), sp);
  const f = r.freq[AA];
  if (f < 0.5) folds++;
  const sc = scoreDecision(r, AA, f < 0.5 ? 'play' : 'fold');
  grades[sc.grade] = (grades[sc.grade] ?? 0) + 1;
  console.log(`left=${sp.settings.playersLeft} hero ${sp.labels[node.hero]} ${hs}bb vs ${sp.labels[node.opener]} ${sh}bb stacks=${g.stacks.join(',')} | call ${(100 * playShare(r)).toFixed(1)}% AA=${f.toFixed(2)} (Δ ${r.diffBb[AA].toFixed(2)} table-bb) wrong-AA ${sc.lossBb.toFixed(2)}bb ${(sc.lossShare! * sp.sat! * 100).toFixed(2)}% ghế ${sc.grade}`);
}
console.log(`safe-vs-medium spots: ${got} of ${seen} satellite call tables; AA folds ${folds}/${got}; wrong-AA grades ${JSON.stringify(grades)}`);
