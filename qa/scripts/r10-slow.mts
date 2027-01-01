// R-10: against the light 3-bet caller, how often is checking a strong hand (equity 0.75+) the best exploit at the BB's first decision? Old and new flops.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { decodeFlop, SUIT_MAPS } from '../../src/lib/play/flopSet';
const sets = ['public/flops/' + readdirSync('public/flops')[0], 'bench/results/flops'];
const key = process.argv[2] ?? 'btn40-3bp', bot = (process.argv[3] ?? 'light3bet') as 'light3bet';
for (let i = 0; i < 30; i++) {
  const name = `${key}-${String(i).padStart(2, '0')}.json`;
  if (!existsSync(`${sets[1]}/${name}`)) continue;
  console.log(name, sets.map((dir) => {
    const s = decodeFlop(JSON.parse(readFileSync(`${dir}/${name}`, 'utf8')), SUIT_MAPS[0], bot), n = s.sol.nodes[0] as any, nh = s.sol.hands[0].length, x = s.exploit.get(0)!;
    const c = n.actions.findIndex((a: any) => a.kind === 'check');
    let all = 0, slow = 0, gain = 0, gto = 0;
    s.sol.hands[0].forEach((h: any, k: number) => { if (h.equity < 0.75) return; all++; const bet = Math.min(...n.actions.map((_: any, a: number) => (a === c ? Infinity : x[a * nh + k]))); gto += n.strategy[c * nh + k]; if (bet > 0.02 * s.pot) { slow++; gain += bet; } });
    return `strong ${all}, GTO checks ${(100 * gto / all).toFixed(0)}%, exploit says check ${(100 * slow / all).toFixed(0)}% gaining ${(gain / Math.max(1, slow)).toFixed(2)}bb`;
  }).join('  ||  '));
}
