// Does the bot game follow real poker? Plays random hands through the real engine (playHand.ts, miniTourney.ts) and replays each
// one with an independent set of rules: turn order, blinds and ante, legal and missing actions, sizes, chips, showdown, automatic actions.
// npx vite-node qa/scripts/realism-play.mts [seconds=150] [seed=1] [-v: print every decision with a gap]
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView, Who } from '../../src/lib/play/playHand';
import { BOTS, botPlays, isFlawed } from '../../src/lib/play/bots';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
import { addMiniHand, chipsBehind, FORCED_BB, forcedHand, miniHand, MiniHand, MINI_CHIPS, nextRound, roundWon, startMini } from '../../src/lib/play/miniTourney';
import { handText } from '../../src/lib/play/review';
import { rng } from '../../src/lib/cards';

const seconds = +(process.argv[2] ?? 150), seed0 = +(process.argv[3] ?? 1), verbose = process.argv.includes('-v');
const EPS = 0.011; // flop files round chips to 1e-4 bb
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
const x2 = (x: number) => x.toFixed(2);

// ---- own evaluator (best of the 21 five-card hands), not the one of src/lib
function five(c: number[]): number[] {
  const r = c.map((x) => (x >> 2) + 2).sort((a, b) => b - a), flush = c.every((x) => (x & 3) === (c[0] & 3));
  const n = new Map<number, number>();
  for (const x of r) n.set(x, (n.get(x) ?? 0) + 1);
  const g = [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0]), k = g.map((x) => x[0]), m = g.map((x) => x[1]).join('');
  const wheel = r.join() === '14,5,4,3,2', st = n.size === 5 && (r[0] - r[4] === 4 || wheel) ? (wheel ? 5 : r[0]) : 0;
  if (st && flush) return [8, st];
  if (m === '41') return [7, ...k];
  if (m === '32') return [6, ...k];
  if (flush) return [5, ...r];
  if (st) return [4, st];
  return [m === '311' ? 3 : m === '221' ? 2 : m === '2111' ? 1 : 0, ...k];
}
const cmp = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0); return 0; };
function best7(c: number[]): number[] {
  let b = [-1];
  for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) { const x = five(c.filter((_, k) => k !== i && k !== j)); if (cmp(x, b) > 0) b = x; }
  return b;
}
const NAMES = ['High card', 'Pair', 'Two pair', 'Trips', 'Straight', 'Flush', 'Full house', 'Quads', 'Straight flush'];

// ---- tallies
type Tally = Map<string, { n: number; first: string }>;
const botGaps: Tally = new Map(); // a street where the bot faces a raise: what it can never do to the player
let widest = { d: 0, text: '' };
const errors: Tally = new Map(), gaps: Tally = new Map(), autos: Tally = new Map(), odd: Tally = new Map();
const note = (t: Tally, k: string, w: string) => { const e = t.get(k); if (e) e.n++; else t.set(k, { n: 1, first: w }); };
let decisions = 0, gapDecisions = 0, hands = 0, showdowns = 0, ties = 0, runouts = 0, maxSolve = 0;
const sizeCount = new Map<string, Map<number, number>>();

interface Real { opener: Who; bbWho: Who; full: Record<Who, number>; folded: number; ref: string }

/** Replays a finished hand with the rules of a real table. */
function check(v: PlayView, views: PlayView[], real: Real) {
  const { ref, bbWho, opener } = real, oth = (w: Who): Who => (w === 'hero' ? 'bot' : 'hero');
  const bad = (k: string, d = '') => note(errors, k, `${ref} ${d}`);
  const hu = v.spot.players === 2, sbIsOpener = v.spot.opener === (hu ? 0 : 7);
  const ante = Math.max(0, Math.min(real.full[bbWho] - 1, 1));
  const left: Record<Who, number> = { ...real.full }, bet: Record<Who, number> = { hero: 0, bot: 0 }, put: Record<Who, number> = { hero: 0, bot: 0 };
  let pot = real.folded + ante;
  left[bbWho] -= ante;
  const pay = (w: Who, x: number) => { left[w] -= x; bet[w] += x; put[w] += x; pot += x; };
  pay(bbWho, 1);
  if (sbIsOpener) pay(opener, 0.5);
  const first = views[0];
  if (!near(first.pot, pot)) bad('pot at the start', `${x2(first.pot)} vs ${x2(pot)}`);
  if (!near(first.bet[bbWho], 1) || !near(first.bet[opener], sbIsOpener ? 0.5 : 0)) bad('blinds');
  // heads-up the button (SB) is last after the flop; at the full table the blinds act before BTN / CO, the SB before the BB
  const oop: Who = hu ? bbWho : sbIsOpener ? opener : bbWho;
  if (v.heroOop !== (oop === 'hero')) bad('heroOop flag');
  let street = 'preflop', turn: Who = opener, lastRaise = 1, acted = 0, raises = 0, aggressor: Who | null = null, over: 'fold' | 'allin' | null = null, folder: Who | null = null;
  const STREETS = ['preflop', 'flop', 'turn', 'river'];
  for (const [i, d] of v.log.entries()) {
    const at = `${d.street} ${d.who}`;
    if (over) bad('action after the end of the hand', at);
    if (d.street !== street) {
      if (!near(bet.hero, bet.bot)) bad('street ends with unequal bets', at);
      if (STREETS.indexOf(d.street) !== STREETS.indexOf(street) + 1) bad('street skipped', at);
      street = d.street; bet.hero = bet.bot = 0; turn = oop; lastRaise = 1; acted = 0; raises = 0;
    }
    if (d.who !== turn) bad('out of turn', at);
    const o = oth(d.who), call = Math.min(left[d.who], Math.max(0, bet[o] - bet[d.who])), kinds = d.options.map((x) => x.kind);
    if (!near(d.pot, pot)) bad('pot shown', `${at} ${x2(d.pot)} vs ${x2(pot)}`);
    /** The most that matters: the rest of the shorter stack. */
    const most = Math.min(left[d.who], left[o] + bet[o] - bet[d.who]);
    // legality of what is offered
    const firstIn = street === 'preflop' && i === 0;
    if (call > EPS && !firstIn && !(kinds.includes('fold') && kinds.includes('call'))) bad('fold or call missing facing a bet', at);
    if (call <= EPS && (kinds.includes('fold') && !(street === 'preflop'))) bad('fold offered with nothing to call', at);
    if (call <= EPS && street !== 'preflop' && !kinds.includes('check')) bad('check missing', at);
    if (new Set(d.options.map((x) => x.label)).size < kinds.length) bad('two options with the same label', `${at}: ${d.options.map((x) => x.label).join(' | ')}`);
    for (const x of d.options) {
      const to = bet[d.who] + x.adds;
      if (x.adds > left[d.who] + EPS) bad('bet over the stack', `${at} ${x.label}, has ${x2(left[d.who])}`);
      if (x.kind === 'call' && !near(x.adds, call)) bad('size of the call', `${at} ${x.label} adds ${x2(x.adds)}, to call ${x2(call)}`);
      if (x.kind === 'bet' && (x.adds < 1 - EPS || call > EPS)) bad('illegal bet', `${at} ${x.label}`);
      if (x.kind === 'raise' && to < bet[o] + lastRaise - EPS) bad('raise under the minimum', `${at} ${x.label}, minimum ${x2(bet[o] + lastRaise)}`);
      if (x.kind === 'allin' && !near(x.adds, most) && !near(x.adds, left[d.who])) bad('all-in is neither the stack nor the effective stack', `${at} ${x.label}, stack ${x2(left[d.who])}, effective ${x2(most)}`);
      if (x.kind === 'allin' && !near(x.adds, left[d.who])) note(odd, 'all-in shows the effective stack, not the player\'s own', `${ref} ${at} ${x.label}, has ${x2(left[d.who] + bet[d.who])}`);
      if ((x.kind === 'bet' || x.kind === 'raise') && x.adds > 0.85 * most && x.adds < most - EPS) note(odd, 'bet or raise that leaves under 15% of the stack', `${ref} ${at} ${x.label} of ${x2(most)}`);
    }
    // what a real player could do too
    const room = most > call + EPS, sizes = kinds.filter((k) => k === 'bet' || k === 'raise').length, jam = kinds.includes('allin') || d.options.some((x) => near(x.adds, most) && x.adds > call + EPS);
    const minRaise = Math.min(most, bet[o] + lastRaise - bet[d.who]);
    const found: string[] = [];
    if (room) {
      const facing = call > EPS ? (street === 'preflop' ? (firstIn ? 'first in' : raises > 1 ? 'facing a 3-bet or later' : 'facing the open') : raises > 1 ? 'facing a raise' : 'facing a bet') : aggressor === o ? 'into the last aggressor' : 'nothing to call';
      if (!sizes && !jam) found.push(`no bet or raise at all, ${facing}`);
      else {
        if (!jam) found.push(`no all-in, ${facing}`);
        if (!sizes && most > minRaise + 1) found.push(`only all-in, no smaller size, ${facing}`);
        if (sizes === 1) found.push(`one size only, ${facing}`);
      }
    }
    if (firstIn && !kinds.includes('call')) found.push(sbIsOpener ? 'no limp in the SB' : 'no limp from BTN / CO');
    if (d.who === 'hero') {
      decisions++;
      const s = sizeCount.get(street) ?? new Map<number, number>();
      sizeCount.set(street, s.set(d.options.length, (s.get(d.options.length) ?? 0) + 1));
      if (found.length) gapDecisions++;
      for (const f of found) note(gaps, `${street}: ${f}`, `${ref} pot ${x2(pot)}, to call ${x2(call)}, stack ${x2(most)}: ${d.options.map((x) => x.label).join(' | ')}`);
      if (verbose && found.length) console.log(`${ref} ${street} pot ${x2(pot)} call ${x2(call)} eff ${x2(most)} [${d.options.map((x) => x.label).join(' | ')}] ${found.join('; ')}`);
    }
    if (d.who === 'bot' && raises > 1 && street !== 'preflop' && room) note(botGaps, `${street}: bot facing a raise ${sizes || jam ? 'can raise again' : 'can only fold or call'}`, ref);
    for (const x of d.options) if (d.who === 'hero' && x.kind === 'allin' && left.hero - x.adds > widest.d) widest = { d: left.hero - x.adds, text: `${ref} ${at} "${x.label}", the player has ${x2(left.hero + bet.hero)}bb` };
    if (d.options.length === 1) note(autos, `${street}: ${d.who} "${d.options[0].label}" without a choice${aggressor === o ? ' (into the last aggressor)' : ''}`, ref);
    const c = d.options[d.chosen];
    if (d.who === 'bot' && c.kind === 'fold' && call / (pot + call) < 0.12) note(odd, 'bot folds needing under 12% equity', `${ref} ${at} call ${x2(call)} into ${x2(pot)}, equity ${d.equity?.toFixed(2)}`);
    if (d.who === 'bot' && street === 'river' && c.kind === 'fold' && (d.equity ?? 0) > 0.8) note(odd, 'bot folds a river hand that beats 80% of the range', `${ref} ${v.opponent.id} ${handText([...v.bot.cards, ...v.board])}`);
    if (d.who === 'bot' && street === 'river' && c.kind === 'call' && (d.equity ?? 1) < 0.1) note(odd, 'bot calls a river bet with a hand that beats under 10% of the range', `${ref} ${v.opponent.id} ${handText([...v.bot.cards, ...v.board])}`);
    // apply
    acted++;
    if (c.kind === 'fold') { over = 'fold'; folder = d.who; continue; }
    const before = bet[o];
    pay(d.who, c.adds);
    if (bet[d.who] > before + EPS) { lastRaise = Math.max(lastRaise, bet[d.who] - before); aggressor = d.who; raises++; } else if (c.kind === 'call' && (left.hero < EPS || left.bot < EPS || Math.min(left.hero, left.bot) < EPS)) over = 'allin';
    // an aggressor counts for the next street only: a street checked through frees the lead
    if (acted >= 2 && c.kind === 'check') aggressor = null;
    turn = o;
  }
  // the end
  const r = v.result!;
  if (over !== 'fold' && over !== 'allin' && !(street === 'river' && near(bet.hero, bet.bot))) bad('hand stops early', street);
  if ((r.end === 'fold') !== (over === 'fold')) bad('kind of end');
  const matched = Math.min(put.hero, put.bot), prize = 2 * matched + real.folded + ante;
  let winner: Who | null = folder ? oth(folder) : null;
  const known = [...v.hero.cards, ...v.bot.cards, ...v.board];
  if (new Set(known).size !== known.length) bad('duplicate card');
  if (r.end === 'showdown') {
    showdowns++;
    if (over === 'allin' && street !== 'river') runouts++;
    if (v.board.length !== 5) bad('showdown without five cards');
    const h = best7([...v.hero.cards, ...v.board]), b = best7([...v.bot.cards, ...v.board]), c = cmp(h, b);
    winner = c > 0 ? 'hero' : c < 0 ? 'bot' : null;
    if (!winner) ties++;
    for (const [w, s] of [['hero', h], ['bot', b]] as const) if (!handText([...v[w].cards, ...v.board]).startsWith(NAMES[s[0]])) bad('name of the hand', handText([...v[w].cards, ...v.board]));
  } else if (v.board.length !== { preflop: 0, flop: 3, turn: 4, river: 5 }[street as 'flop']) bad('board does not fit the street');
  if (r.winner !== winner) bad('winner', `${r.winner} vs ${winner}`);
  const net = (winner === 'hero' ? prize : winner ? 0 : prize / 2) - matched - (bbWho === 'hero' ? ante : 0);
  if (!near(r.net, net)) bad('net result', `${x2(r.net)} vs ${x2(net)}`);
  if (!near(v.pot, prize)) bad('pot at the end (uncalled bet back)', `${x2(v.pot)} vs ${x2(prize)}`);
  for (const x of views) {
    const all = x.pot + x.stack.hero + x.stack.bot, want = first.pot + first.stack.hero + first.stack.bot;
    if (!near(all, want)) bad('chips not conserved between views', `${x2(all)} vs ${x2(want)}`);
    if (Math.min(x.stack.hero, x.stack.bot) < -EPS) bad('negative stack');
  }
}

/** Random, but folds rarely so that hands reach the later streets. */
const chooser = (r: () => number) => (v: PlayView) => {
  const o = v.ask!.options, w = o.map((x) => (x.kind === 'fold' ? 0.25 : x.kind === 'allin' && v.street !== 'river' ? 0.4 : 1));
  let x = r() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) if ((x -= w[i]) < 0) return i;
  return o.length - 1;
};
const deps = (r: () => number, views: PlayView[]) => nodeDeps(chooser(r), { iterations: 60, views, onSolve: (ms) => { maxSolve = Math.max(maxSolve, ms); } });

// ---- Đấu bot
const t0 = Date.now();
const settings = PLAY_SPOTS.flatMap((spot) => BOTS.filter((b) => botPlays(b, spot)).flatMap((bot) => (bot.opensOnly ? [false] : [true, false]).map((opens) => ({ spot, bot, opens }))));
const byMode = { 'Đấu bot': 0, 'Giải tay đôi': 0 };
for (let i = 0; Date.now() - t0 < seconds * 500; i++) {
  const { spot, bot, opens } = settings[(i * 7) % settings.length], seed = seed0 * 100000 + i, views: PlayView[] = [];
  const ref = `[${spot.id} ${bot.id} ${opens ? 'hero opens' : 'hero BB'} #${seed}]`;
  try {
    const v = await playHand(spot, opens, seed, deps(rng(seed * 77), views), bot);
    const sb = spot.opener === 7;
    check(v, views, { opener: opens ? 'hero' : 'bot', bbWho: opens ? 'bot' : 'hero', full: { hero: spot.stackBb, bot: spot.stackBb }, folded: sb ? 0 : 0.5, ref });
    hands++; byMode['Đấu bot']++;
  } catch (e) { note(errors, `crash: ${(e as Error).message}`, ref); }
}
// ---- Giải tay đôi
let tournaments = 0, forced = 0;
for (let t = 0; Date.now() - t0 < seconds * 1000; t++) {
  let s = startMini({ size: 8, speed: 'turbo' }, seed0 * 1000 + t), button: Who | null = null;
  tournaments++;
  for (let n = 0; !s.done && n < 400 && Date.now() - t0 < seconds * 1000; n++) {
    if (roundWon(s)) s = nextRound(s);
    const h: MiniHand = miniHand(s), views: PlayView[] = [], ref = `[mini ${seed0 * 1000 + t} round ${s.round} hand ${s.matches[s.round].hands + 1} ${h.bot.id} ${x2(h.stackBb)}bb ${h.heroOpens ? 'hero SB' : 'hero BB'}]`;
    if (button === s.button) note(errors, 'button does not move', ref);
    button = s.button;
    try {
      let v: PlayView;
      if (h.stackBb <= FORCED_BB) {
        v = forcedHand(h); forced++;
        note(autos, 'preflop: both all-in without a choice (2bb or less)', ref);
        const hc = best7([...v.hero.cards, ...v.board]), bc = best7([...v.bot.cards, ...v.board]), c = cmp(hc, bc), sb: Who = h.heroOpens ? 'hero' : 'bot', big: Who = h.heroOpens ? 'bot' : 'hero';
        const ante = Math.max(0, Math.min(1, h.stacks[big] - 1)), e = Math.min(h.stacks[sb], h.stacks[big] - ante), mine = e + (big === 'hero' ? ante : 0), pot = 2 * e + ante;
        const net = (c > 0 ? pot : c < 0 ? 0 : pot / 2) - mine;
        if (!near(v.result!.net, net)) note(errors, 'forced hand: net', `${ref} ${x2(v.result!.net)} vs ${x2(net)}`);
        // the small blind with chips behind may fold: is any two really right?
        if (h.stacks[sb] > 0.5) note(odd, `forced all-in where the SB could fold (needs ${Math.round((100 * (e - 0.5)) / pot)}% or less)`, ref);
      } else {
        v = await playHand(h.spot, h.heroOpens, h.seed, deps(rng(h.seed ^ 77), views), h.bot);
        const total = views[0].pot + views[0].stack.hero + views[0].stack.bot + chipsBehind(h, 'hero') + chipsBehind(h, 'bot');
        if (!near(total, (2 * MINI_CHIPS) / h.bb)) note(errors, 'mini: chips on screen are not all chips', `${ref} ${x2(total)} vs ${x2((2 * MINI_CHIPS) / h.bb)}`);
        check(v, views, { opener: h.heroOpens ? 'hero' : 'bot', bbWho: h.heroOpens ? 'bot' : 'hero', full: h.stacks, folded: 0, ref });
      }
      const was = s.chips.hero;
      s = addMiniHand(s, h, v);
      if (s.chips.hero + s.chips.bot !== 2 * MINI_CHIPS) note(errors, 'mini: chips', ref);
      if (Math.abs(s.chips.hero - was - v.result!.net * h.bb) > 1) note(errors, 'mini: chips after the hand', ref);
      hands++; byMode['Giải tay đôi']++;
    } catch (e) { note(errors, `crash: ${(e as Error).message}`, ref); break; }
  }
}
const print = (title: string, t: Tally) => { console.log(`\n== ${title}`); if (!t.size) console.log('none'); for (const [k, { n, first }] of [...t].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(n).padStart(5)}  ${k}\n         e.g. ${first}`); };
console.log(`${hands} hands (${JSON.stringify(byMode)}, ${tournaments} tournaments, ${forced} forced all-ins), ${showdowns} showdowns (${ties} ties, ${runouts} run out), ${Math.round((Date.now() - t0) / 1000)}s, slowest solve ${maxSolve}ms`);
console.log(`${decisions} player decisions, ${gapDecisions} with fewer options than a real table (free sizes not counted)`);
for (const [s, m] of sizeCount) console.log(`  ${s}: options offered ${[...m].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}: ${n}x`).join(', ')}`);
print('Rule errors', errors); print('Missing options (player)', gaps); print('Bot facing a raise after the flop', botGaps); print('Automatic actions', autos); print('Odd, to look at', odd);
console.log(`\nWidest gap between the all-in shown and the player's stack: ${widest.text}`);
