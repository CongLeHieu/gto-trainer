// R-10: what the station calls big bets with on turn and river: high-card hands are listed with equity and price.
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView } from '../../src/lib/play/playHand';
import { botOf } from '../../src/lib/play/bots';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
import { evaluate } from '../../src/lib/evaluator';
import { cardToString, rng } from '../../src/lib/cards';
const until = Date.now() + 1000 * +(process.argv[2] ?? 100), bot = botOf(process.argv[3] ?? 'station'), spot = PLAY_SPOTS[+(process.argv[4] ?? 0)];
const calm = (v: PlayView) => v.ask!.options.findIndex((o) => o.kind === 'call' || o.kind === 'check');
let faced = 0, calls = 0, hands = 0; const air: string[] = [];
for (let seed = 1; Date.now() < until; seed++) {
  const r = rng(seed * 131);
  const v = await playHand(spot, seed % 2 === 0, seed, nodeDeps((x) => (x.street === 'preflop' || x.street === 'flop' ? Math.max(calm(x), x.street === 'preflop' ? 1 : 0) : r() < 0.8 ? x.ask!.options.length - 1 : calm(x))), bot);
  hands++;
  const all = v.board as number[], mine = v.cards?.bot ?? (v as any).bot?.cards;
  for (const d of v.log) {
    if (d.who !== 'bot' || !['turn', 'river'].includes(d.street) || d.options[0].kind !== 'fold') continue;
    const c = d.options.find((o) => o.kind === 'call'); if (!c) continue;
    faced++; if (d.options[d.chosen].kind !== 'call') continue;
    calls++;
    const b = all.slice(0, d.street === 'turn' ? 4 : 5);
    if (mine && evaluate([...mine, ...b]) >> 20 === evaluate(b) >> 20) air.push(`${d.street} ${mine.map(cardToString).join('')} on ${b.map(cardToString).join(' ')}: pays ${c.adds.toFixed(1)} into ${d.pot.toFixed(1)}, equity ${(d.equity! * 100).toFixed(0)} price ${(100 * c.adds / (c.adds + d.pot)).toFixed(0)}`);
  }
}
console.log(`${hands} hands, faced ${faced}, called ${calls}, without improving the board ${air.length}\n` + air.join('\n'));
