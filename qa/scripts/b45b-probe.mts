// B-45b probe: what the preflop drill's levels deal on the shipped grid (GG defaults): usable units, clear hands per
// action (Cấp 1), mixed hands per node (RNG). Run: node node_modules/vite-node/vite-node.mjs qa/scripts/b45b-probe.mts [tableSize]
import { readFileSync } from 'node:fs';
import { pfdUnits, defaultPfdConfig, usableReport, nodesOfKind } from '../../src/lib/drillPreflop';
import { clearByAction, clearDealable, mixedClassesPf, pfdLevelConfig, dealClearPf } from '../../src/lib/drillPreflopLevel';
import { HAND_CLASSES } from '../../src/lib/hands';
import { positionLabels } from '../../src/lib/chips';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopGameFromSettings } from '../../src/lib/preflopStudy';
import { defaultSettings } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
import { rng } from '../../src/lib/cards';
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined });
const n = +(process.argv[2] ?? 8);
const s = { ...defaultSettings(), tableSize: n as never };
const gameAt = (b: number) => preflopGameFromSettings(s, b);
const L = positionLabels(n);
for (const level of [1, 3] as const) {
  const units = pfdUnits(n, pfdLevelConfig(defaultPfdConfig(), level), gameAt);
  const by: Record<string, { n: number; ok: number; mixed: number[] }> = {};
  for (const u of units) {
    const res = await svc.get(gameAt(u.stackBb), u.node.opener);
    const x = usableReport(res, u.node, res.equities);
    const k = by[u.node.kind] ??= { n: 0, ok: 0, mixed: [] };
    k.n++;
    if (!x) continue;
    if (level === 1) {
      const c = clearByAction(x.r);
      if (clearDealable(x.r)) k.ok++;
      if (u.stackBb === 30) {
        const r = rng(1); const d = Array.from({ length: 12 }, () => HAND_CLASSES[dealClearPf(x.r, r).cls].label).join(' ');
        console.log(L[u.node.hero], 'vs', L[u.node.opener], x.r.actions.map((a, i) => `${a}:${c[i].length}`).join(' '), '|', d);
      }
    } else { k.ok++; k.mixed.push(mixedClassesPf(x.r).length); }
  }
  for (const [k, v] of Object.entries(by)) { const m = v.mixed.sort((a, b) => a - b); console.log(`L${level}`, k, `${v.ok}/${v.n}`, m.length ? `mixed p10/50/90 ${[.1, .5, .9].map((q) => m[Math.floor(q * (m.length - 1))])}` : ''); }
}
void nodesOfKind;
