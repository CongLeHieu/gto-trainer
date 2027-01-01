// U-4: K♠6♠ on 9♠6♦2♠ against an UTG open at 60bb: equity against his raising range.
import { HAND_CLASSES } from '../../src/lib/hands';
import { evaluate } from '../../src/lib/evaluator';
import { preflopOf } from '../../tests/playHelpers';
const c = (s: string) => ('23456789TJQKA'.indexOf(s[0]) << 2) | 'cdhs'.indexOf(s[1]);
import { cardToString, rng } from '../../src/lib/cards';
const id = (s: string) => { for (let i = 0; i < 52; i++) if (cardToString(i).replace(/[♠♥♦♣]/, (x) => ({ '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' })[x]!) === s) return i; throw new Error(s); }; void c;
const o = (await preflopOf({ n: 8, stackBb: 60, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true }, 0)).open, r = o.actions.indexOf('raise'), me = [id('Ks'), id('6s')], board = [id('9s'), id('6d'), id('2s')], rand = rng(1);
let eq = 0, all = 0;
HAND_CLASSES.forEach((x, h) => x.combos.forEach(([a, b]) => { const w = o.freq[r][h], dead = [...me, ...board, a, b]; if (w < 0.01 || new Set(dead).size < 7) return; for (let t = 0; t < 200; t++) { let p = 0, q = 0; do p = Math.floor(rand() * 52); while (dead.includes(p)); do q = Math.floor(rand() * 52); while (q === p || dead.includes(q)); const u = evaluate([...me, ...board, p, q]), v = evaluate([a, b, ...board, p, q]); eq += w * (u > v ? 1 : u === v ? 0.5 : 0); all += w; } }));
console.log('equity', (100 * eq / all).toFixed(1) + '%');
