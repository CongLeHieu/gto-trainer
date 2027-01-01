// Final check of realism-6: how the rule of thumb (postRule with inRange) defends a flop bet and how often players bet, over dealt boards, with the solution's own preflop ranges.
// npx vite-node qa/scripts/realism6-defend.mts [boards]
import { rng } from '../../src/lib/cards';
import { classesToCombos, comboIndex, NUM_COMBOS } from '../../src/lib/postflop/postflop';
import { boardStrength, inRange, postRule } from '../../src/lib/play/tableRules';
import { preflopOf } from '../../tests/playHelpers';
const N = +(process.argv[2] ?? 120), r = rng(7), n = 8, g = { n, stackBb: 30, stacks: Array(8).fill(30) as number[], ante: { type: 'bb' as const, amount: 1 }, openBb: 2, sbLimp: true };
const boards = Array.from({ length: N }, () => { const b: number[] = []; while (b.length < 3) { const c = Math.floor(r() * 52); if (!b.includes(c)) b.push(c); } return b; });
const pc = (x: number) => `${(100 * x).toFixed(0)}%`;
for (const [name, k] of [['UTG', 0], ['CO', 4], ['BTN', 5]] as const) {
  const s = await preflopOf(g, k), raise = classesToCombos(Float64Array.from(s.open.freq[s.open.actions.indexOf('raise')])), b = s.vsRaise[7]!, call = classesToCombos(Float64Array.from(b.freq[b.actions.indexOf('call')]));
  for (const [who, w, cbet] of [[`${name} (raiser)`, raise, true], [`BB (caller v ${name})`, call, false]] as const) for (const others of [1, 2]) {
    const out: string[] = []; const acc = new Map<string, number[]>();
    const add = (key: string, i: number, x: number, m: number) => { const a = acc.get(key) ?? acc.set(key, [0, 0, 0, 0]).get(key)!; a[i] += x * m; if (i === 0) a[3] += m; };
    const perBoard: number[] = [];
    for (const bd of boards) {
      const { rank, draw } = boardStrength(bd), place = inRange(rank, w); let bet = 0, all = 0;
      for (let a = 0; a < 52; a++) for (let c = a + 1; c < 52; c++) { const i = comboIndex(a, c); if (rank[i] < 0 || w[i] <= 0) continue;
        for (const size of [0, 0.33, 0.66, 1, 2]) { const f = postRule({ rank: rank[i], place: place[i], draw: !!draw[i], others, price: size / (1 + 2 * size), canRaise: true, cbet }); (['passive', 'call', 'aggressive'] as const).forEach((q, j) => add(`${size}`, j, f[q], w[i])); if (!size) { bet += f.aggressive * w[i]; all += w[i]; } } }
      perBoard.push(bet / all);
    }
    perBoard.sort((x, y) => x - y);
    for (const [key, a] of acc) { const t = a[3]; out.push(key === '0' ? `bets ${pc(a[2] / t)} (boards ${pc(perBoard[Math.floor(N * 0.1)])}-${pc(perBoard[Math.floor(N * 0.9)])})` : `v ${+key * 100}%: fold ${pc(a[0] / t)} call ${pc(a[1] / t)} raise ${pc(a[2] / t)}${others > 1 ? `, both fold ${pc((a[0] / t) ** 2)}` : ''} (break-even ${pc(+key / (1 + +key))})`); }
    console.log(`${who}, ${others + 1} players: ${out.join(' | ')}`);
  }
}
