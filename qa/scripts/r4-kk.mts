// Realism 4, P-1: strong hands of the BB in the 3-bet pot against the light 3-bet caller: what is best on the solved flops, and how often he bets when checked to.
import { nodeDeps, flopFile } from '../../tests/playHelpers';
import { PLAY_SPOTS, playGame, flopsOf } from '../../src/lib/play/spots';
import { botOf, botSpot } from '../../src/lib/play/bots';
import { preflopSpot } from '../../src/lib/postflop/preflopSpot';
import { decodeFlop, flopCards, flopFileName, SUIT_MAPS } from '../../src/lib/play/flopSet';
import { classOf } from '../../src/lib/hands';
import { cardToString } from '../../src/lib/cards';
const spot = PLAY_SPOTS[0], bot = botOf('light3bet'), d = nodeDeps(() => 0), game = playGame(spot);
const res = await d.preflop(game, spot.opener), real = await d.exploit(game, spot.opener, bot, true);
const g = preflopSpot(game, res, 8, 'threeBetPot')!, r = botSpot(game, res, real, 'threeBetPot', true)!;
for (let i = 0; i < flopsOf('threeBetPot'); i++) {
  const s = decodeFlop(flopFile(flopFileName(spot, 'threeBetPot', i)), SUIT_MAPS[0], 'light3bet'), sol = s.sol, n = sol.nodes[0] as any;
  const w = (x: any, p: number) => sol.hands[p].map((h: any) => x.ranges[p][classOf(...(h.cards as [number, number]))]);
  const out: string[] = [];
  for (const [name, R] of [['KK', 11], ['AA', 12], ['QQ', 10]] as const) {
    const h = sol.hands[0].findIndex(({ cards: [a, b] }: any) => a >> 2 === R && b >> 2 === R); if (h < 0) continue;
    const nh = sol.hands[0].length, x = s.exploit.get(0)!, l = s.loss.get(0)!;
    out.push(`${name} eq ${(100 * sol.hands[0][h].equity).toFixed(0)}: ` + n.actions.map((a: any, k: number) => `${a.kind} f${(100 * n.strategy[k * nh + h]).toFixed(0)} g-${l[k * nh + h].toFixed(1)} x-${x[k * nh + h].toFixed(1)}`).join(' | '));
  }
  const c = n.actions.findIndex((a: any) => a.kind === 'check'), m = sol.nodes[n.actions[c].child] as any, q = sol.hands[1].length;
  const bets = (ws: number[], only?: (h: number) => boolean) => { let t = 0, b = 0; ws.forEach((v, h) => { if (only && !only(h)) return; t += v; b += v * (1 - m.strategy[m.actions.findIndex((a: any) => a.kind === 'check') * q + h]); }); return (100 * b / t).toFixed(0); };
  const wg = w(g, 1), wr = w(r, 1);
  console.log(s.flop.map(cardToString).join(' '), 'pot', sol.nodes[0] && g.pot, 'IP bets after check: solver', bets(wg), 'light', bets(wr), 'junk only', bets(wr, (h) => wg[h] === 0), '\n   ' + out.join('\n   '));
}
