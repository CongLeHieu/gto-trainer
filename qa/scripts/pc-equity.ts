// poker-critic: equity spot checks vs exact enumeration and published numbers.
import { calcEquity } from '../../src/lib/equity';
import { evaluate } from '../../src/lib/evaluator';
import { parseCards } from '../../src/lib/cards';
import { parseRange } from '../../src/lib/hands';

function exactHU(h1: number[], h2: number[], board: number[] = []): number {
  const used = new Set([...h1, ...h2, ...board]);
  const deck = [...Array(52).keys()].filter((c) => !used.has(c));
  const need = 5 - board.length;
  let tot = 0, eq = 0;
  const a = new Int32Array(7), b = new Int32Array(7);
  a[0] = h1[0]; a[1] = h1[1]; b[0] = h2[0]; b[1] = h2[1];
  board.forEach((c, i) => { a[2 + i] = c; b[2 + i] = c; });
  const rec = (start: number, k: number) => {
    if (k === need) {
      const x = evaluate(a, 7), y = evaluate(b, 7);
      tot++; eq += x > y ? 1 : x === y ? 0.5 : 0; return;
    }
    for (let i = start; i < deck.length; i++) { a[2 + board.length + k] = b[2 + board.length + k] = deck[i]; rec(i + 1, k + 1); }
  };
  rec(0, 0);
  return eq / tot;
}
const C = (s: string) => parseCards(s) as [number, number];
const pct = (x: number) => (x * 100).toFixed(2) + '%';
const mc = (p: any[], n = 200000, board: number[] = []) => calcEquity(p, board, [], n, 7).equity;

const t0 = performance.now();
console.log('AhAd vs KsKc exact', pct(exactHU(C('AhAd'), C('KsKc'))), 'MC', pct(mc([{ cards: C('AhAd') }, { cards: C('KsKc') }])[0]), 'ref 81.9%');
console.log('AsKs vs QhQd exact', pct(exactHU(C('AsKs'), C('QhQd'))), 'ref ~46%');
console.log('7h2c vs AsAd exact', pct(exactHU(C('7h2c'), C('AsAd'))), 'ref ~12%');
console.log('exact enumeration ms', (performance.now() - t0).toFixed(0));

const anyTwo = parseRange('22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K2o+, Q2o+, J2o+, T2o+, 92o+, 82o+, 72o+, 62o+, 52o+, 42o+, 32o');
console.log('AA vs random MC', pct(mc([{ range: parseRange('AA') }, { range: anyTwo }])[0]), 'ref 85.2%');
console.log('AKs vs QQ (ranges) MC', pct(mc([{ range: parseRange('AKs') }, { range: parseRange('QQ') }])[0]), 'ref ~46%');
console.log('72o vs AA (ranges) MC', pct(mc([{ range: parseRange('72o') }, { range: parseRange('AA') }])[0]), 'ref ~12.0%');

// Card-removal weighting: AsAh vs {AA, AKs}: valid combos AdAc (1) + AdKd, AcKc (2) => weights 1:2
const vsAA = exactHU(C('AsAh'), C('AdAc'));
const vsAKs = (exactHU(C('AsAh'), C('AdKd')) + exactHU(C('AsAh'), C('AcKc'))) / 2;
const correct = (vsAA + 2 * vsAKs) / 3;
const naiveClass = (vsAA + vsAKs) / 2;
const r = mc([{ cards: C('AsAh') }, { range: parseRange('AA, AKs') }], 300000)[0];
console.log('AsAh vs {AA,AKs}: MC', pct(r), 'combo-correct', pct(correct), 'class-weighted (wrong)', pct(naiveClass));

// Flop: AsKs vs QhQd on Qs7s2d (set vs nut flush draw + overcard) exact
console.log('AsKs vs QhQd on Qs7s2d exact', pct(exactHU(C('AsKs'), C('QhQd'), parseCards('Qs7s2d'))), 'MC', pct(mc([{ cards: C('AsKs') }, { cards: C('QhQd') }], 200000, parseCards('Qs7s2d'))[0]));
// 3-way
const three = calcEquity([{ cards: C('AsAh') }, { cards: C('KsKh') }, { cards: C('QsQh') }], [], [], 200000, 3);
console.log('AsAh/KsKh/QsQh 3-way MC', three.equity.map(pct), 'ref ~ 64.4/17.0/18.6 (suited-overlap dependent)');
// Range with weights
const w = mc([{ cards: C('KhKd') }, { range: parseRange('AA:0.5, QQ') }], 200000)[0];
const kAA = exactHU(C('KhKd'), C('AsAc')), kQQ = exactHU(C('KhKd'), C('QsQc'));
console.log('KhKd vs {AA:0.5,QQ}: MC', pct(w), 'expected', pct((3 * kAA + 6 * kQQ) / 9));
// Proper average over all combos of each class
import { HAND_BY_LABEL } from '../../src/lib/hands';
const avg = (hero: number[], lbl: string) => { const cs = HAND_BY_LABEL.get(lbl)!.combos.filter((c) => !c.some((x) => hero.includes(x))); return cs.reduce((s, c) => s + exactHU(hero, c), 0) / cs.length; };
const hero = C('KhKd');
const eAA = avg(hero, 'AA'), eQQ = avg(hero, 'QQ');
console.log('KhKd vs {AA:0.5,QQ}: expected (all-combo avg)', pct((3 * eAA + 6 * eQQ) / 9), 'vs AA', pct(eAA), 'vs QQ', pct(eQQ));
