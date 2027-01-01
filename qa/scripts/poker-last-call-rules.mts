// QA realism-9. (1) ICM river toy game: nuts-or-bluff bettor against a bluff-catcher. (2) Estimated ranges (tableRules): what calling each river hand is graded.
import { callPrice, shareAgainst } from '../../src/lib/play/callPrice';
import { gameUtility } from '../../src/lib/pushfoldMulti';
import { potGrade } from '../../src/lib/play/playHand';
import { boardStrength, inRange, postRule, PRE_RANK } from '../../src/lib/play/tableRules';
import { classesToCombos, comboIndex, NUM_COMBOS } from '../../src/lib/postflop/postflop';
import { rng } from '../../src/lib/cards';
const toy = (name: string, behind: number[], paid: number[], call: number) => { // hero 0, bettor 1; paid without the river bet
  const g: any = { stacks: behind.map((x, i) => x + paid[i]), ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: [0.5, 0.3, 0.2] }, { util } = gameUtility(g);
  const P = 1 + paid.reduce((a, x) => a + x, 0), b = [...behind], p = [...paid]; b[1] -= call; p[1] += call;
  const spot = { hero: 0, rivals: [1], behind: b, paid: p, antes: 1, call }, { need, swing } = callPrice(spot, (f) => util(f)[0]), chip = call / (P + 2 * call);
  const at = (d0: number, d1: number) => util(behind.map((x, i) => x + (i === 0 ? d0 : i === 1 ? d1 : 0)))[1];
  const steal = at(0, P), give = at(P, 0), caught = at(P + call, -call), callFreq = (steal - give) / (steal - caught);
  const loss = (need - chip) * swing;
  console.log(name, `chip price ${(100 * chip).toFixed(0)}% ICM ${(100 * need).toFixed(0)}% | bluff-catcher against chipEV bets: call loses ${loss.toFixed(2)}bb = ${(100 * loss / (P + call)).toFixed(0)}% pot => ${potGrade(loss, P + call, 0)} | ICM equilibrium: he calls ${(100 * callFreq).toFixed(0)}% (chips ${(100 * P / (P + call)).toFixed(0)}%), bluffs ${(100 * need).toFixed(0)}% of bets`);
};
toy('even 20bb, jam 10 into 21     ', [10, 10, 20, 20], [10, 10, 0, 0], 10);
toy('even 30bb, bet 8 into 13      ', [24, 24, 30, 30], [6, 6, 0, 0], 8);
toy('hero covers 50 v 20, jam 10   ', [40, 10, 20, 20], [10, 10, 0, 0], 10);
toy('bettor covers 50 v 20, jam 10 ', [10, 40, 20, 20], [10, 10, 0, 0], 10);
const r = rng(7), t: Record<string, number> = {};
for (const [name, start, riverOthers] of [['3-way from the flop, 2 left on the river', 2, 1], ['3-way, 3 left, the other folded to the bet', 2, 2]] as const) {
  const n: Record<string, number> = { hands: 0, mdf: 0, mdfMarked: 0, foldMarked: 0, close: 0, callMarked: 0 }; let eq = 0, bets = 0;
  for (let k = 0; k < 60; k++) {
    const deck = Array.from({ length: 52 }, (_, i) => i); for (let i = 51; i > 46; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const board = deck.slice(47), mk = () => classesToCombos(Float64Array.from(PRE_RANK, (x) => +(x < 0.3)) as any) as Float64Array; let w = mk(), mine = mk();
    for (const len of [3, 4, 5]) { // he checks or bets flop (c-bet), turn checked, river bet 60 % pot; the hero calls the flop
      const b = board.slice(0, len), { rank, draw } = boardStrength(b), bet = len !== 4, others = len === 5 ? riverOthers : start, pl = inRange(rank, w), pm = inRange(rank, mine);
      if (len === 5) { // the hero faces the bet
        const next = w.map((x, c) => (rank[c] < 0 ? 0 : x * postRule({ rank: rank[c], place: pl[c], draw: false, others, price: 0, canRaise: true, cbet: false }).aggressive));
        const need = 0.6 / 2.2, top = Math.max(...mine), idx = Array.from({ length: NUM_COMBOS }, (_, i) => i).filter((i) => rank[i] >= 0 && mine[i] > 0.01 * top);
        for (let q = 0; q < 12; q++) { const i = idx[Math.floor(r() * idx.length)]; let h: [number, number] | null = null; for (let x = 0; x < 52 && !h; x++) for (let y = x + 1; y < 52; y++) if (comboIndex(x, y) === i) { h = [x, y]; break; }
          const have = shareAgainst(h!, b, [next], r); if (!Number.isFinite(have)) continue; const keeps = pm[i] > 0.375 ** (1 / riverOthers); n.hands++; eq += have; bets++;
          if (have < need - 0.12) n.callMarked++; else if (have > need + 0.12) n.foldMarked++; else n.close++;
          if (keeps) { n.mdf++; if (have < need - 0.12) n.mdfMarked++; } }
      } else { w = w.map((x, c) => { if (rank[c] < 0) return 0; const f = postRule({ rank: rank[c], place: pl[c], draw: !!draw[c], others, price: 0, canRaise: true, cbet: len === 3 }); return x * (bet ? f.aggressive : f.passive); }) as Float64Array;
        mine = mine.map((x, c) => (rank[c] < 0 ? 0 : len === 3 ? x * postRule({ rank: rank[c], place: pm[c], draw: !!draw[c], others, price: 0.25, canRaise: true, cbet: false }).call : x)) as Float64Array; }
    }
  }
  console.log(name, n, `of the hands a 60 % bet must be called with (the rule of the villains itself calls), call is marked wrong: ${(100 * n.mdfMarked / n.mdf).toFixed(0)}%`);
}
