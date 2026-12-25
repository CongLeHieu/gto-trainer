// How well the bot plays against several kinds of player: EV its own choices lose (bb per hand and % of the pot), by street.
// node node_modules/vite-node/dist/cli.mjs qa/scripts/play-bot-quality.mts [seconds] [spot index, or hu38.5 for a heads-up stack] [bot id]
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView } from '../../src/lib/play/playHand';
import { botOf } from '../../src/lib/play/bots';
import { huSpot, PLAY_SPOTS } from '../../src/lib/play/spots';
import { rng } from '../../src/lib/cards';

const seconds = +(process.argv[2] ?? 50), at = process.argv[3] ?? '0', spot = at.startsWith('hu') ? huSpot(+at.slice(2)) : PLAY_SPOTS[+at], bot = botOf(process.argv[4]);
const calm = (v: PlayView) => v.ask!.options.findIndex((o) => o.kind === 'call' || o.kind === 'check');
const policies: Record<string, (v: PlayView, r: () => number) => number> = {
  station: (v) => Math.max(calm(v), 0),
  maniac: (v, r) => (v.street === 'preflop' ? Math.max(calm(v), 1) : r() < 0.7 ? v.ask!.options.length - 1 : calm(v)),
  // leads into the raiser and shoves over raises: the lines added with donk bets
  donker: (v, r) => { const o = v.ask!.options, bet = o.findIndex((x) => x.kind === 'bet'); return v.street === 'preflop' ? Math.max(calm(v), 1) : bet >= 0 && r() < 0.8 ? bet : r() < 0.4 ? o.length - 1 : calm(v); },
  random: (v, r) => (v.street === 'preflop' ? Math.max(calm(v), 1) : Math.floor(r() * v.ask!.options.length)),
};
for (const [name, choose] of Object.entries(policies)) {
  const t0 = Date.now(), by: Record<string, { n: number; bb: number; pot: number; big: string[] }> = {};
  let hands = 0, net = 0;
  for (let seed = 1; Date.now() - t0 < (seconds * 1000) / 4; seed++) {
    const r = rng(seed * 77);
    const v = await playHand(spot, seed % 2 === 0, seed, nodeDeps((x) => choose(x, r)), bot);
    hands++;
    net += v.result!.net;
    for (const d of v.log) {
      if (d.who !== 'bot' || !d.loss) continue;
      const s = (by[d.street] ??= { n: 0, bb: 0, pot: 0, big: [] }), l = d.loss[d.chosen];
      s.n++; s.bb += l; s.pot += l / d.pot;
      if (l > 0.1 * d.pot) s.big.push(`#${seed} ${d.options[d.chosen].label} -${l.toFixed(1)} in ${d.pot.toFixed(0)}`);
    }
  }
  console.log(`${name}: ${hands} hands, player ${(net / hands).toFixed(2)} bb/hand`);
  for (const [s, x] of Object.entries(by)) console.log(`  bot ${s}: ${x.n} decisions, loses ${(x.bb / x.n).toFixed(3)} bb = ${((100 * x.pot) / x.n).toFixed(2)}% pot each; over 10%: ${x.big.join('; ') || 'none'}`);
}
