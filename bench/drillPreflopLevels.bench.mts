// B-45b main-thread cost per hand of the preflop drill (levels, RNG, history, report, localStorage JSON) on the shipped grid.
// Run (~10 s): node node_modules/vite-node/vite-node.mjs bench/drillPreflopLevels.bench.mts   (writes bench/results/drillPreflopLevels.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { rng } from '../src/lib/cards';
import { actionLabels, defaultPfdConfig, drawUnit, pfdUnits, spotName, subgameCandidates, usableReport } from '../src/lib/drillPreflop';
import { drillStats } from '../src/lib/drill';
import { parsePfdHistory, pfdDecision, PfdDecision, pfdHistory, pfdReport } from '../src/lib/drillPreflopHistory';
import { clearDealable, dealPfd, drawRoll, mixedClassesPf, pfdLevelConfig, PFD_LEVELS, scorePfd } from '../src/lib/drillPreflopLevel';
import type { DrillLevel } from '../src/lib/drillLevel';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { preflopGameFromSettings } from '../src/lib/preflopStudy';
import { defaultSettings } from '../src/lib/tournament';
import { shippedTieMatrix } from '../tests/helpers';

const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined });
const settings = { ...defaultSettings(), tableSize: 9 as never };
const gameAt = (b: number) => preflopGameFromSettings(settings, b);
const out: { id: string; value: number; unit: string; better: 'lower'; note?: string }[] = [];
const rec = (id: string, value: number, unit = 'ms', note?: string) => { out.push({ id, value, unit, better: 'lower', note }); console.log(id.padEnd(40), value.toFixed(4), unit, note ?? ''); };
const q = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];
const time = (f: () => unknown) => { const t = performance.now(); f(); return performance.now() - t; };
const rand = rng(1);

const hands: PfdDecision[] = [];
const T: Record<string, number[]> = { clear: [], mixed: [], deal: [], score: [], prep: [] };
for (const level of [1, 2, 3, 4] as DrillLevel[]) {
  const p = PFD_LEVELS[level], cfg = pfdLevelConfig(defaultPfdConfig(), level), units = pfdUnits(9, cfg, gameAt), dead = new Set<string>(), requests: number[] = [];
  T[`units${level}`] = Array.from({ length: 20 }, () => time(() => pfdUnits(9, cfg, gameAt)));
  let req = 0;
  for (let i = 0; i < 400 && requests.length < 150; i++) {
    const u = drawUnit(units, dead, rand)!;
    const res = await svc.get(gameAt(u.stackBb), u.node.opener);
    req++;
    let x: ReturnType<typeof usableReport> = null;
    // The main-thread loop of preflopDrillRun prepare() after the worker's answer.
    T.prep.push(time(() => {
      for (const c of subgameCandidates(units, dead, u, req > 2, rand)) {
        x = usableReport(res, c.node, res.equities);
        if (x && (level !== 1 || clearDealable(x.r))) break;
        dead.add(c.key);
        x = null;
      }
    }));
    if (!x) continue;
    requests.push(req); req = 0;
    const { r, hard } = x as NonNullable<ReturnType<typeof usableReport>>;
    T.clear.push(time(() => clearDealable(r)));
    T.mixed.push(time(() => mixedClassesPf(r)));
    let d!: ReturnType<typeof dealPfd>;
    T.deal.push(time(() => { d = dealPfd(r, level, cfg.hardShare, p.modes.rng, hard, rand); }));
    const roll = p.modes.rng ? drawRoll(rand) : undefined, a = Math.floor(rand() * r.actions.length);
    T.score.push(time(() => {
      const { score, rng: tag } = scorePfd(r, d.cls, a, roll);
      hands.push(pfdDecision({
        sessionId: `00000000-0000-4000-8000-${String(Math.floor(hands.length / 40)).padStart(12, '0')}`, node: r.node, stackBb: u.stackBb, model: hands.length % 3 ? 'chipEV' : 'icm', settings, cls: d.cls,
        hard: d.hard, actions: r.actions, labels: actionLabels(r), title: spotName(r), score, level, rng: tag, tb: p.modes.timebank, ms: 4321,
      }, new Date(1.79e12 + hands.length * 7000)));
    }));
  }
  rec(`pfd.requestsPerHand.L${level}`, requests.reduce((a, b) => a + b, 0) / requests.length, 'requests', `max ${Math.max(...requests)}, ${requests.length} hands`);
}
for (const [k, xs] of Object.entries(T)) { rec(`pfd.${k}.p50`, q(xs, .5)); rec(`pfd.${k}.max`, q(xs, 1), 'ms', `n=${xs.length}, includes JIT warm-up`); }

const rows = Array.from({ length: 500 }, (_, i) => hands[i % hands.length]), one = rows.map((r) => ({ ...r, session_id: rows[0].session_id }));
const med = (id: string, f: () => unknown) => { const xs = Array.from({ length: 40 }, () => time(f)); rec(id, q(xs, .5), 'ms', `first ${xs[0].toFixed(2)}, max ${q(xs, 1).toFixed(2)}`); };
med('pfd.history.500', () => pfdHistory(rows));
med('pfd.report.500', () => pfdReport(one));
med('pfd.stats.500', () => drillStats(rows));
const json = JSON.stringify(rows);
med('pfd.stringify.500', () => JSON.stringify(rows));
med('pfd.parse.500', () => parsePfdHistory(json));
rec('pfd.json.500', json.length / 1024, 'KB', `gzip ${(gzipSync(json).length / 1024).toFixed(1)} KB; parsed ${parsePfdHistory(json).length}/500; spot jsonb text avg ${Math.round(rows.reduce((a, r) => a + JSON.stringify(r.spot).length, 0) / 500)} B, max ${Math.max(...rows.map((r) => JSON.stringify(r.spot).length))} B`);
if (process.env.PFD_ROWS) writeFileSync(process.env.PFD_ROWS, json); // 500 records for a browser check
writeFileSync(new URL('./results/drillPreflopLevels.json', import.meta.url), JSON.stringify(out, null, 1));
