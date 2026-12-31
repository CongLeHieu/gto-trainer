// Imported hands graded at the uniform stack and again at the real ones: node -> npx vite-node qa/scripts/rc3-hh.mts <file of hands>
import { readFileSync } from 'node:fs';
import { parseHand, heroPreflopSpots } from '../../src/lib/handHistory';
import { planSpot, ownStacksPlan, scorePreflop } from '../../src/lib/hhAnalysis';
import { preflopReport } from '../../src/lib/preflopStudy';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
for (const t of readFileSync(process.argv[2], 'utf8').split(/\n\n\n?(?=PokerStars Hand)/)) {
  const h = parseHand(t.trim()); 
  for (const s of heroPreflopSpots(h)) {
    const p: any = planSpot(h, s), cards = t.match(/\[(.+?)\]/)![1];
    if (p.model !== 'preflop') { console.log(cards, p.model, p.reason ?? JSON.stringify(p.node)); continue; }
    const g = async (q: any) => { const r: any = await svc.get(q.game, q.node.opener); const s: any = scorePreflop(q, preflopReport(r, q.node, r.equities)); return s.reason ?? `${s.chosen} ${s.grade} -${s.lossBb.toFixed(2)} best ${s.best}`; };
    const own: any = ownStacksPlan(p, s);
    console.log(cards, p.node.kind, '| uniform', p.game.stackBb, await g(p), '| real', own ? await g(own).catch((e: any) => `ERR ${e.message}`) : 'same');
  }
}
