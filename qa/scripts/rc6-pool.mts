// Realism 5 checker: which openers and stacks the resteal exercise deals. npx vite-node qa/scripts/rc6-pool.mts
import { readFileSync } from 'node:fs';
import { pfdUnits, subgameCandidates, usableReport } from '../../src/lib/drillPreflop';
import { drawResteal, restealClasses, restealConfig } from '../../src/lib/resteal';
import { rng } from '../../src/lib/cards';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { shippedTieMatrix } from '../../tests/helpers';
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url), service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
const g = (s: number) => ({ n: 8, stackBb: s, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 }), units = pfdUnits(8, restealConfig('chipEV'), g) as any[], rand = rng(7), dead = new Set<string>(), live = new Set<string>();
for (const u of units) { const res = await service.get(g(u.stackBb), u.node.opener), x: any = usableReport(res, u.node, res.equities); if (x && restealClasses(x.r)) live.add(u.key); }
const P = ['UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'], O: any = {}, H: any = {}, S: any = {}, N = 20000;
for (let i = 0; i < N; i++) { const u: any = drawResteal(units, dead, 8, rand)!; for (const c of subgameCandidates(units, dead, u, false, rand) as any[]) { if (!live.has(c.key)) { dead.add(c.key); continue; } O[P[c.node.opener]] = (O[P[c.node.opener]] ?? 0) + 100 / N; H[P[c.node.hero]] = (H[P[c.node.hero]] ?? 0) + 100 / N; S[c.stackBb] = (S[c.stackBb] ?? 0) + 100 / N; break; } }
console.log('live nodes', live.size, 'opener', O, 'hero', H, 'stack', S);
