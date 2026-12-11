// poker-critic B-58: prototype of a fixed "safe seat vs medium shover" draw: hero 1.0–1.3·A (28–36bb at A = 28), the
// shover 0.55–0.75 × hero (≤ 20bb), ≥ 2 short stacks (≤ 0.35·A) at the table, other seats from drawFieldStacks. Built
// like drillSatellite.satelliteSpot; prints AA's call frequency at the designated call node.
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { defaultDrillConfig, drillSettings, drillStageSettings, drillMode, roundTo } from '../../src/lib/drill';
import { drawFieldStacks, satPlayersLeft } from '../../src/lib/drillSatellite';
import { gameFromSettings, seatOrder, positionLabels } from '../../src/lib/pushfoldMulti';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { rangeWeight } from '../../src/lib/hands';
const playShare = (r: { freq: ArrayLike<number> }) => rangeWeight(r.freq); // inlined in drillPremium (B-58 simplify)
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
const m = shippedMatrix();
const AA = HAND_CLASSES.findIndex((h) => h.label === 'AA');
const KK = HAND_CLASSES.findIndex((h) => h.label === 'KK');
const base = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
const cfg = { ...defaultDrillConfig(base), stage: 'bubble' as const, model: 'auto' as const, pko: false };
const stage = drillStageSettings(base, cfg);
const A = stage.avgStackBb;
const rand = rng(2024);
const N = Number(process.argv[2] ?? 10);
let folds = 0;
for (let i = 0; i < N; i++) {
  const left = satPlayersLeft(stage, rand);
  const n = Math.min(cfg.tableSize, left);
  const hero = 2 + Math.floor(rand() * (n - 2));
  const k = Math.floor(rand() * hero);
  const hs = roundTo(A * (1 + 0.3 * rand()), 0.5);
  const sh = roundTo(Math.min(20, hs * (0.55 + 0.2 * rand())), 0.5);
  const st = drawFieldStacks(n, A, rand);
  st[hero] = hs; st[k] = sh;
  const free = st.map((_, j) => j).filter((j) => j !== hero && j !== k);
  let have = free.filter((j) => st[j] <= 0.35 * A).length;
  for (const j of free) { if (have >= 2) break; if (st[j] > 0.35 * A) { st[j] = Math.max(2, Math.floor((2 + rand() * (0.35 * A - 2)) * 2) / 2); have++; } }
  const bySeat = new Array<number>(n); seatOrder(n, 0).forEach((seat, p) => { bySeat[seat] = st[p]; });
  const settings = drillSettings(base, cfg, bySeat, undefined, left);
  const g = gameFromSettings(settings, { mode: drillMode(cfg), stackSource: 'settings', uniformBb: st[0], pko: false }).game;
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const r = studyReport(m, g, res, { action: 'call', hero, opener: k });
  if (r.freq[AA] < 0.5) folds++;
  const L = positionLabels(n);
  console.log(`left=${left} hero ${L[hero]} ${hs}bb vs ${L[k]} ${sh}bb stacks=${g.stacks.join(',')} call ${(100 * playShare(r)).toFixed(1)}% AA=${r.freq[AA].toFixed(2)} (Δ ${r.diffBb[AA].toFixed(2)} table-bb) KK=${r.freq[KK].toFixed(2)}`);
}
console.log(`AA folds ${folds}/${N}`);
