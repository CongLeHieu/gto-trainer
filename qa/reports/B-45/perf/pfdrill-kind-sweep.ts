import { readFileSync } from 'node:fs';
import { serialize } from 'node:v8';
import { candidateNodes, defaultPfdConfig, drawNode, drawStack, PFD_KINDS, usableReport } from '/home/user/gto-trainer/src/lib/drillPreflop';
import { rng } from '/home/user/gto-trainer/src/lib/cards';
import { PREFLOP_GRID_ID } from '/home/user/gto-trainer/src/lib/preflopGridId';
import { preflopService } from '/home/user/gto-trainer/src/lib/preflopService';
import { preflopGameFromSettings } from '/home/user/gto-trainer/src/lib/preflopStudy';
import { defaultSettings } from '/home/user/gto-trainer/src/lib/tournament';
import { shippedTieMatrix } from '/home/user/gto-trainer/tests/helpers';
const m = shippedTieMatrix();
const dir = new URL(`file:///home/user/gto-trainer/public/preflop/${PREFLOP_GRID_ID}/`);
const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')), saveData: () => true });
for (const n of [9, 6, 2]) {
  const base = { ...defaultSettings(), tableSize: n };
  const r0 = await svc.get(preflopGameFromSettings(base, 60), 0);
  const parts = Object.entries(r0).map(([k, v]) => [k, (serialize(v).length / 1024).toFixed(1)]).sort((a, b) => +b[1] - +a[1]).slice(0, 8);
  console.log(`n=${n} UTG 60bb total ${(serialize(r0).length/1024).toFixed(0)} KB:`, parts.map((p) => p.join('=')).join(' '));
  for (const [kind] of PFD_KINDS) {
    const config = { ...defaultPfdConfig(), kinds: [kind] };
    let req = 0, fails = 0; const H = 60;
    for (let s = 1; s <= H; s++) {
      const rand = rng(s * 31 + n);
      let ok = false;
      for (let a = 0; a < 8 && !ok; a++) {
        const st = drawStack(config, rand); const first = drawNode(n, config, rand);
        const res = await svc.get(preflopGameFromSettings(base, st), first.opener); req++;
        for (const node of candidateNodes(n, config, first, rand)) if (usableReport(res, node, res.equities)) { ok = true; break; }
      }
      if (!ok) fails++;
    }
    console.log(`  n=${n} ${kind}: requests/hand ${(req / H).toFixed(2)}, failed hands ${fails}/${H}`);
  }
}
