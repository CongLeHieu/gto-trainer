// How much bluff the rule of thumb puts in a river bet, and the equity the grade of the last call then reads (callPrice.ts shareAgainst).
import { parseCards, rng, cardToString } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shareAgainst } from '../../src/lib/play/callPrice';
import { boardStrength, inRange, postRule, PRE_RANK } from '../../src/lib/play/tableRules';
import { comboIndex, NUM_COMBOS } from '../../src/lib/postflop/postflop';
const open = new Float64Array(NUM_COMBOS);
HAND_CLASSES.forEach((c, h) => { if (PRE_RANK[h] < 0.3) for (const [a, b] of c.combos) open[comboIndex(a, b)] = 1; });
for (const [b, hands] of [['As Kd 7s 3h Jh', ['6dAc', 'AcTd', 'KcQd', 'QcQd', 'AcJd']], ['Qd 8c 4s 2h 5c', ['AcAd', 'QcJd', 'AcQc', 'KcKd']], ['Td 9c 4s 4h 2c', ['AcAd', 'TcJd', 'KcTc']]] as const) {
  const board = parseCards(b), { rank, draw } = boardStrength(board), place = inRange(rank, open);
  for (const others of [1, 2, 3]) {
    const bet = open.map((w, i) => (rank[i] < 0 ? 0 : w * postRule({ rank: rank[i], place: place[i], draw: !!draw[i], others, price: 0, canRaise: true, cbet: false }).aggressive));
    const all = bet.reduce((a, x) => a + x, 0), weak = bet.reduce((a, x, i) => a + (rank[i] < 0.5 ? x : 0), 0), worst = Math.min(...[...bet].map((x, i) => (x > 0 ? rank[i] : 1)));
    console.log(`${b} | bet into ${others}: bluffs ${(100 * weak / all).toFixed(0)}%, weakest hand beats ${(100 * worst).toFixed(0)}% of all hands | equity of ${hands.map((h) => `${h} ${(100 * shareAgainst(parseCards(h) as [number, number], board, [bet], rng(1))).toFixed(0)}%`).join(', ')}`);
  }
}
