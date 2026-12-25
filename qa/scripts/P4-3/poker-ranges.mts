import { readFileSync } from 'node:fs';
import { HAND_CLASSES, HAND_BY_LABEL, rangeToString, parseRange } from '../../../src/lib/hands';
import { calledPotChips, preflopSizes, PreflopGame } from '../../../src/lib/preflop';
import { preflopGridUrl, preflopService } from '../../../src/lib/preflopService';
import { preflopSpot, CALLED_POTS } from '../../../src/lib/postflop/preflopSpot';
import { withTies, } from '../../../src/lib/pushfoldMulti';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const svc = preflopService({ m, saveData: () => true, fetchFile: async (name: string) => JSON.parse(readFileSync(new URL(`../../../public${preflopGridUrl('/', name)}`, import.meta.url), 'utf8')) } as any);
const G = (n: number, s: number, a: any = { type: 'bb', amount: 1 }, o = 2.2): PreflopGame => ({ n, stackBb: s, ante: a, openBb: o });
const L9 = ['UTG', 'UTG1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const combos = (r: number[]) => r.reduce((x, w, h) => x + w * HAND_CLASSES[h].combos.length, 0);
const show = async (g: PreflopGame, k: number, j: number, pot: any, full = true) => {
  const res = await svc.get(g, k), s = preflopSpot(g, res as any, j, pot);
  const lab = (p: number) => g.n === 9 ? L9[p] : `s${p}`;
  if (!s) return console.log(`\n# ${g.n}max ${g.stackBb}bb ${lab(k)} v ${lab(j)} ${pot}: null`);
  console.log(`\n# ${g.n}max ${g.stackBb}bb ${lab(k)} v ${lab(j)} ${pot} pot ${s.pot} behind ${s.stack} spr ${(s.stack / s.pot).toFixed(2)} oopRaised ${s.oopRaised}`);
  s.ranges.forEach((r, i) => {
    const rt = parseRange(rangeToString(r)); const err = Math.max(...rt.map((x, h) => Math.abs(x - r[h])));
    console.log(` ${i ? 'IP' : 'OOP'} ${lab(s.seats[i])} scaledCombos ${combos(r).toFixed(0)} (${(combos(r) / 13.26).toFixed(1)}%) roundtripErr ${err.toFixed(4)}`);
    if (full) console.log('   ' + rangeToString(r));
  });
};
const BTN = 6, SB = 7, BB = 8;
await show(G(9, 30), BTN, BB, 'srp'); await show(G(9, 30), 0, BB, 'srp'); await show(G(9, 60), SB, BB, 'srp');
await show(G(9, 60), BTN, BB, 'threeBetPot'); await show(G(9, 60), 5, BTN, 'threeBetPot'); await show(G(9, 60), 0, BB, 'threeBetPot');
await show(G(9, 60), BTN, BB, 'fourBetPot'); await show(G(9, 60), SB, BB, 'threeBetPot'); await show(G(9, 60), 5, BTN, 'fourBetPot'); await show(G(2, 30), 0, 1, 'srp');
await show(G(9, 30), BTN, BB, 'threeBetPot');
console.log('\n# availability');
for (const S of [15, 20, 25, 30, 40, 50, 60]) for (const [k, j] of [[BTN, BB], [SB, BB], [5, BTN]]) {
  const z = preflopSizes(G(9, S), k);
  console.log(S, L9[k], L9[j], 'open', z.open, '3b', z.threeBet[j], '4b', z.fourBet[j], CALLED_POTS.map(([p]) => { const c = calledPotChips(G(9, S), k, j, p); return c ? `${p}:${c.pot.toFixed(2)}/${c.behind.toFixed(2)}` : `${p}:-`; }).join(' '));
}
// trimmed mass and largest suspicious gaps
console.log('\n# trimmed');
const f = (s: any, a: string) => s.freq[s.actions.indexOf(a)];
for (const S of [30, 60]) { const r: any = await svc.get(G(9, S), BTN); for (const [n, w] of [['bbcall', [...f(r.vsRaise[BB], 'call')]], ['btn', r.raiseReach[BB]]] as any) { const top = Math.max(...w); const all = combos(w), cut = combos(w.map((x: number) => x / top < .02 ? x : 0)); console.log(S, n, 'top', top.toFixed(3), 'cut share', (100 * cut / all).toFixed(3) + '%'); } }
