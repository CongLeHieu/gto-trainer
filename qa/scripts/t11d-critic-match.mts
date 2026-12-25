// QA T-11d poker-critic: chip settlement, match length, winning chance vs chips. Called pots are NOT played: they are checked down
// (tight bound) or got all-in with probability `stackoff` (loose bound). Both players follow the solver before the flop.
import { preflopOf, nodeDeps } from '../../tests/playHelpers';
import { huSpot, playGame, HU_RAISE_BB } from '../../src/lib/play/spots';
import { addMiniHand, blindOf, FORCED_BB, forcedHand, miniHand, MiniState, startMini, MINI_SPEEDS } from '../../src/lib/play/miniTourney';
import { playHand } from '../../src/lib/play/playHand';
import { GTO_BOT } from '../../src/lib/play/bots';
import { evaluate } from '../../src/lib/evaluator';
import { classOf } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
// 1. settlement: own accounting vs addMiniHand
let checked = 0, bad = 0, folds = 0, shows = 0;
const own = (sb: number, big: number, bb: number, how: 'sbfold' | 'bbfold' | 'show', win: number) => { // chips; win: +1 SB, 0 tie, -1 BB
  const post = Math.min(big, bb), ante = Math.min(big - post, bb), live = big - ante, s = Math.min(sb, bb / 2);
  if (how === 'sbfold') return -Math.min(s, live);
  if (how === 'bbfold') return Math.min(post, sb) + ante;
  const e = Math.min(sb, live); return win > 0 ? e + ante : win < 0 ? -e : ante / 2;
};
const r0 = rng(7);
for (let i = 0; i < 260; i++) {
  const base = startMini({ size: 2, speed: 'regular' }, i), level = 5 + (i % 9), bb = blindOf(level);
  const short = 20 * Math.max(1, Math.round((r0() * 11 * bb) / 20)), heroShort = r0() < 0.5;
  if (short >= 4000) continue;
  const hero = heroShort ? short : 4000 - short, button = r0() < 0.5 ? 'hero' : 'bot';
  const s: MiniState = { ...base, chips: { hero, bot: 4000 - hero }, button, matches: base.matches.map((m) => ({ ...m, hands: level * 10, bot: 'gto' })) };
  const h = miniHand(s); if (h.stackBb >= HU_RAISE_BB) continue;
  const v = h.stackBb <= FORCED_BB ? forcedHand(h) : await playHand(h.spot, h.heroOpens, h.seed, nodeDeps((x) => x.ask!.options.length - 1), GTO_BOT);
  const next = addMiniHand(s, h, v), sbHero = button === 'hero', d = next.chips.hero - hero, dSb = sbHero ? d : -d;
  const sbc = sbHero ? hero : 4000 - hero, w = v.result!.winner, sbWho = sbHero ? 'hero' : 'bot';
  const how = v.result!.end === 'showdown' ? 'show' : w === sbWho ? 'bbfold' : 'sbfold';
  const exp = own(sbc, 4000 - sbc, bb, how, w === null ? 0 : w === sbWho ? 1 : -1);
  checked++; how === 'show' ? shows++ : folds++;
  if (Math.abs(exp - dSb) > 1) { bad++; if (bad < 6) console.log('MISMATCH', { sbc, bb, how, w, exp, dSb, stackBb: h.stackBb }); }
}
console.log(`settlement: ${checked} hands (${shows} showdowns, ${folds} folds), mismatches ${bad}`);
// 2. matches
const cache = new Map<number, any>();
const sol = async (S: number) => { const key = S >= HU_RAISE_BB ? Math.min(40, Math.max(12.5, Math.round(S / 1.25) * 1.25)) : Math.max(2.05, Math.round(S * 2) / 2 || 2.05); const k = key < HU_RAISE_BB && key <= 2 ? 2.05 : S < HU_RAISE_BB && key >= HU_RAISE_BB ? 12.4 : key; if (!cache.has(k)) cache.set(k, await preflopOf(playGame(huSpot(k)), 0)); return cache.get(k); };
const pick = (n: any, c: number, r: number) => { for (let i = 0; i < n.actions.length; i++) { r -= n.freq[i][c]; if (r <= 0) return n.actions[i]; } return n.actions[n.actions.length - 1]; };
async function match(rand: () => number, per: number, stackoff: number, a0 = 2000, level0 = 0, btn0 = rand() < 0.5) {
  let a = a0, btn = btn0, hands = 0, deep28 = 0, flopLevels = 0;
  while (a > 0 && a < 4000) {
    const bb = blindOf(level0 + Math.floor(hands / per)), sb = (btn ? a : 4000 - a) / bb, big = 4000 / bb - sb, S = Math.min(sb + 1, big);
    const d = Array.from({ length: 52 }, (_, i) => i); for (let i = 0; i < 9; i++) { const j = i + Math.floor(rand() * (52 - i)); [d[i], d[j]] = [d[j], d[i]]; }
    const x = evaluate([d[0], d[1], ...d.slice(4, 9)]) - evaluate([d[2], d[3], ...d.slice(4, 9)]);
    const all = () => own(sb * bb, big * bb, bb, 'show', x);
    let g: number;
    if (S <= 2) g = all(); else {
      const s = await sol(S), c1 = classOf(d[0], d[1]), c2 = classOf(d[2], d[3]), pot = (inv: number) => (rand() < stackoff ? all() : (x > 0 ? inv + 1 : x < 0 ? -inv : 0.5) * bb);
      const o = pick(s.open, c1, rand());
      if (o === 'fold') g = -0.5 * bb;
      else if (o === 'allin') g = pick(s.vsJam[1], c2, rand()) === 'fold' ? 2 * bb : all();
      else { const y = pick(s.vsRaise[1], c2, rand());
        if (y === 'fold') g = 2 * bb; else if (y === 'call') g = pot(2.2);
        else if (y === 'allin') g = pick(s.vsResponderJam[1], c1, rand()) === 'fold' ? -2.2 * bb : all();
        else { const z = pick(s.vs3bet[1], c1, rand()); g = z === 'fold' ? -2.2 * bb : z === 'allin' ? (pick(s.vs4bet[1], c2, rand()) === 'fold' ? 9 * bb + bb : all()) : pot(9); } }
    }
    hands++; if (S >= 28) deep28++; if (S >= HU_RAISE_BB) flopLevels++;
    a = Math.min(4000, Math.max(0, a + (btn ? g : -g))); btn = !btn;
  }
  return { won: a > 0, hands, deep28, flopLevels };
}
const q = (l: number[], p: number) => l.slice().sort((a, b) => a - b)[Math.floor(p * (l.length - 1))];
for (const speed of ['regular', 'turbo'] as const) for (const so of [0, 0.25]) {
  const rand = rng(11), N = 3000, l = []; for (let i = 0; i < N; i++) l.push(await match(rand, MINI_SPEEDS[speed], so));
  const h = l.map((x) => x.hands), av = (f: (x: (typeof l)[0]) => number) => l.reduce((s, x) => s + f(x), 0) / N;
  console.log(speed, 'stack-off', so, `hands median ${q(h, 0.5)} p10 ${q(h, 0.1)} p90 ${q(h, 0.9)} max ${Math.max(...h)} | <=5 hands ${(100 * h.filter((x) => x <= 5).length / N).toFixed(0)}% | mean hands >=28bb ${av((x) => x.deep28).toFixed(1)}, >=12.5bb ${av((x) => x.flopLevels).toFixed(1)}, push/fold ${av((x) => x.hands - x.flopLevels).toFixed(1)}`);
}
for (const [lvl, name] of [[0, '50'], [5, '160'], [8, '300'], [10, '500']] as const) for (const share of [0.1, 0.25]) {
  const rand = rng(5), N = 6000; let w = 0, wb = 0; for (let i = 0; i < N; i++) { const b = i % 2 === 0, x = await match(rand, 10, 0.1, 4000 * share, lvl, b); if (x.won) { w++; if (b) wb++; } }
  console.log(`equal skill, share ${share}, BB ${name}: P(win) ${(100 * w / N).toFixed(1)}% ±${(100 * Math.sqrt(share * (1 - share) / N)).toFixed(1)} (on button ${(200 * wb / N).toFixed(1)}%, in BB ${(200 * (w - wb) / N).toFixed(1)}%)`);
}
