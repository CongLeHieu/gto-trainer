// Round 4: CO opens, BTN moves in, BB is very short: who calls 60bb? npx vite-node qa/scripts/rc4-jamcall.mts
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const w = (nd: any, i: number, op?: any) => { let a = 0, b = 0; HAND_CLASSES.forEach((c, h) => { const q = c.combos.length * (op ? op.freq[op.actions.indexOf('raise')][h] : 1); a += q * nd.freq[i][h]; b += q; }); return (100 * a / b).toFixed(1); };
const top = (nd: any, a: string) => HAND_CLASSES.map((c, h) => [c.label, nd.freq[nd.actions.indexOf(a)][h]] as const).filter((x) => x[1] > 0.5).map((x) => x[0]).join(' ');
for (const x of [60, 2, 4]) {
  const st = [60, 60, 60, 60, 60, x];
  const r: any = solvePreflopOpener(m, { n: 6, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, 2);
  console.log(`\nBB ${x}: BTN jams`, top(r.vsRaise[3], 'allin'));
  const d = r.vsResponderJam[3]; if (d) console.log(' CO vs BTN jam (share of his opens)', d.actions.map((a: string, i: number) => `${a} ${w(d, i, r.open)}`).join(', '), '| calls', top(d, 'call'), '| unreached', JSON.stringify(d.unreached ? 'some' : null));
  for (const [k, v] of Object.entries(r.extra ?? {})) if (/3/.test(k)) { const nd: any = v; if (nd?.freq) console.log(' extra', k, nd.actions?.join('/'), nd.actions?.map((_: any, i: number) => w(nd, i, r.open)).join('/')); else if (Array.isArray(nd)) console.log(' extra', k, nd.length, nd.map((f: any) => f && f.length === 169 ? w({ freq: [f] }, 0, r.open) : '?').join('/')); }
}
