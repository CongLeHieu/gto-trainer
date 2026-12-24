import { readFileSync } from 'node:fs';
import { candidateNodes, defaultPfdConfig, drawNode, drawStack, usableReport } from '/home/user/gto-trainer/src/lib/drillPreflop';
import { rng } from '/home/user/gto-trainer/src/lib/cards';
import { PREFLOP_GRID_ID } from '/home/user/gto-trainer/src/lib/preflopGridId';
import { preflopService } from '/home/user/gto-trainer/src/lib/preflopService';
import { preflopIcmGame } from '/home/user/gto-trainer/src/lib/preflopIcm';
import { preflopGameFromSettings } from '/home/user/gto-trainer/src/lib/preflopStudy';
import { defaultPlayersLeft, defaultSettings } from '/home/user/gto-trainer/src/lib/tournament';
import { shippedTieMatrix } from '/home/user/gto-trainer/tests/helpers';
const m = shippedTieMatrix();
const dir = new URL(`file:///home/user/gto-trainer/public/preflop/${PREFLOP_GRID_ID}/`);
const svcOf = () => preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')), saveData: () => true });
const gc = (globalThis as any).gc; const mem = () => { gc(); gc(); const u = process.memoryUsage(); return (u.heapUsed + u.arrayBuffers) / 2 ** 20; };
const base = { ...defaultSettings(), tableSize: 9 };
{
  const m0 = mem(); const svc = svcOf();
  for (const st of [15, 20, 25, 30, 40, 50, 60]) for (let k = 0; k < 8; k++) await svc.get(preflopGameFromSettings(base, st), k);
  console.log(`worker service after all 56 9-max chipEV sub-games: +${(mem() - m0).toFixed(1)} MB retained (LRU 32 entries + 32 files)`);
}
if (process.env.ICM) {
  const svc = svcOf();
  const s0: any = { ...base, stage: 'bubble', eventType: 'freezeout', bounty: undefined };
  const s = { ...s0, playersLeft: defaultPlayersLeft(s0) };
  const config = { ...defaultPfdConfig(), model: 'icm' as const, kinds: ['vs5bet' as const] };
  const rand = rng(5);
  for (let h = 0; h < 5; h++) {
    const t0 = performance.now(); let req = 0, ok = false;
    for (let a = 0; a < 8 && !ok; a++) {
      const st = drawStack(config, rand); const ig = preflopIcmGame(s, st) as any; const first = drawNode(9, config, rand);
      const res = await svc.getIcm(preflopGameFromSettings(s, st), first.opener, ig.game); req++;
      for (const node of candidateNodes(9, config, first, rand)) if (usableReport(res, node, res.equities)) { ok = true; break; }
    }
    console.log(`ICM vs5bet-only hand ${h}: ${req} requests, ${ok ? 'dealt' : 'ERROR'} after ${(performance.now() - t0).toFixed(0)} ms`);
  }
}
