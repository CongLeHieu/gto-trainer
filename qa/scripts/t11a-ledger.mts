// T-11a: replays every hand of the bot game with an independent ledger (order, legality, pot, net). Few solver iterations.
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView } from '../../src/lib/play/playHand';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
import { evaluate } from '../../src/lib/evaluator';
import { rng } from '../../src/lib/cards';
const t0 = Date.now(), bad: string[] = [], ends: Record<string, number> = {}, minr: Record<string, number> = {};
let n = 0, streets = 0;
class NoFlop extends Error {}
for (let seed = 1; Date.now() - t0 < 50000; seed++) {
  const full = Date.now() - t0 > 15000, spot = PLAY_SPOTS[full ? 0 : seed % 4], r = rng(seed * 13 + 1), views: PlayView[] = [];
  const deps = nodeDeps((v) => { const o = v.ask!.options; const agg = r() < 0.45; const c = agg ? o.length - 1 - Math.floor(r() * Math.min(2, o.length - 1)) : Math.max(0, o.findIndex((x) => x.kind === 'call' || x.kind === 'check')); return c; }, { iterations: 10, views });
  if (!full) deps.flop = async () => { throw new NoFlop(); };
  let v: PlayView;
  try { v = await playHand(spot, seed % 2 === 0, seed, deps); } catch (e) { if (e instanceof NoFlop) { n++; const w = views[views.length - 1]; const s = w.pot + w.stack.hero + w.stack.bot; const tot = spot.stackBb * 2 + (spot.opener === 7 ? 0 : 0.5); if (Math.abs(s - tot) > 1e-6) bad.push(`#${seed} ${spot.id} chips ${s} != ${tot}`); continue; } bad.push(`#${seed} ${spot.id} ${(e as Error).stack}`); continue; }
  n++;
  const bbWho = v.hero.seat === 8 ? 'hero' : 'bot', op = bbWho === 'hero' ? 'bot' : 'hero';
  const sb = spot.opener === 7, st: any = { [bbWho]: spot.stackBb - 2, [op]: spot.stackBb - (sb ? 0.5 : 0) };
  let bet: any = { [bbWho]: 1, [op]: sb ? 0.5 : 0 }, pot = 2 + 0.5, street = 'preflop', turn = op, inc = 1, folded: string | null = null;
  for (const d of v.log) {
    if (d.street !== street) { if (Math.abs(bet.hero - bet.bot) > 1e-6) bad.push(`#${seed} street change unmatched`); street = d.street; bet = { hero: 0, bot: 0 }; turn = sb ? op : bbWho; inc = 1; streets++; }
    if (d.who !== turn) bad.push(`#${seed} ${street} order`);
    if (Math.abs(d.pot - pot) > 1e-3) bad.push(`#${seed} ${street} pot ${d.pot} vs ${pot}`);
    const opp = d.who === 'hero' ? 'bot' : 'hero', to = bet[opp] - bet[d.who];
    for (const o of d.options) {
      if (o.adds > st[d.who] + 1e-3) bad.push(`#${seed} ${street} ${o.label} over stack ${st[d.who]}`);
      if (o.kind === 'raise' && o.adds - to < inc - 1e-3) minr[`${spot.id} ${street} ${o.label} inc ${inc.toFixed(2)}`] = 1;
      if (o.kind === 'call' && Math.abs(Math.min(to, st[d.who]) - o.adds) > 1e-3) bad.push(`#${seed} ${street} call ${o.adds} vs ${to}`);
      if (o.kind === 'fold' && to <= 1e-9) bad.push('fold for free');
    }
    const o = d.options[d.chosen]; if (o.adds > to) inc = Math.max(inc, o.adds - to);
    bet[d.who] += o.adds; st[d.who] -= o.adds; pot += o.adds; if (o.kind === 'fold') folded = d.who; turn = opp;
  }
  const ex = Math.abs(bet.hero - bet.bot), big = bet.hero > bet.bot ? 'hero' : 'bot'; st[big] += ex; pot -= ex;
  let win = folded ? (folded === 'hero' ? 0 : 1) : (() => { const a = evaluate([...v.hero.cards, ...v.board]), b = evaluate([...v.bot.cards, ...v.board]); return a > b ? 1 : a < b ? 0 : 0.5; })();
  const net = st.hero + win * pot - spot.stackBb;
  if (Math.abs(net - v.result!.net) > 1e-3) bad.push(`#${seed} net ${v.result!.net} vs ${net}`);
  if (Math.abs(pot - v.pot) > 1e-3) bad.push(`#${seed} final pot ${v.pot} vs ${pot}`);
  if (new Set([...v.hero.cards, ...v.bot.cards, ...v.board]).size !== 4 + v.board.length) bad.push('dup card');
  const k = `${spot.id} ${v.log[v.log.length - 1].street} ${v.result!.end}`; ends[k] = (ends[k] ?? 0) + 1;
}
console.log(n, 'hands', streets, 'street changes', ends, 'below min-raise:', Object.keys(minr).slice(0, 12), 'BAD', bad.length, bad.slice(0, 15));
