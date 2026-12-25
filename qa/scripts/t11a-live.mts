// T-11a: tags and grades on the live solves. For every river/turn/flop node reached: how the solver's own bets and calls are tagged.
import { nodeDeps } from '../../tests/playHelpers';
import { playHand, PlayView, potGrade, POT_LIMITS } from '../../src/lib/play/playHand';
import { PLAY_SPOTS } from '../../src/lib/play/spots';
import { evaluate } from '../../src/lib/evaluator';
import { rng, cardToString } from '../../src/lib/cards';
import { botPlay } from '../../src/lib/play/review';
const t0 = Date.now(); let n = 0;
const ex: Record<string, number[]> = { 4: [], 5: [] }, ms: Record<string, number[]> = { 4: [], 5: [] };
// river: weight of aggressive actions by [tag bluff?][equity vs the range that calls < 50%?]
const R: Record<string, number[]> = {}; const samples: string[] = [], tags: Record<string, number> = {}, mixed: string[] = []; let mixN = 0, dec = 0, heroMixed = 0;
const allinFloat = { n: 0, list: [] as string[] };
for (let seed = 1; Date.now() - t0 < 55000; seed++) {
  const r = rng(seed * 31);
  const deps = nodeDeps((v) => { const o = v.ask!.options, c = Math.max(0, o.findIndex((x) => x.kind === 'call' || x.kind === 'check')); return v.street === 'preflop' ? Math.max(c, o.length > 1 && o[c].kind === 'fold' ? 1 : c) : r() < 0.4 && o.length > c + 1 ? c + 1 : c; }, { onSolve: (m, b, e) => { ex[b].push(e); ms[b].push(m); } });
  const solve = deps.solve;
  deps.solve = async (c, l) => { const s = await solve(c, l);
    if (c.board.length === 5) { const so = s.sol, hs = so.hands, sc = hs.map((h) => h.map((x) => evaluate([...x.cards, ...c.board])));
      const go = (id: number, reach: number[][], depth: number) => { const x = so.nodes[id] as any; if (!x || x.type !== 'decision') return; const p = x.player, nh = hs[p].length;
        x.actions.forEach((a: any, i: number) => { const nr = reach.slice(); nr[p] = reach[p].map((w, h) => w * x.strategy[i * nh + h]);
          const sum = (q: number[]) => q.reduce((u, v) => u + v, 0);
          if (sum(nr[p]) < 0.02 * sum(hs[p].map((h) => h.weight))) return;
          const agg = a.kind === 'bet' || a.kind === 'raise' || (a.kind === 'allin' && a.to > x.x[1 - p] + 1e-9);
          if (agg) { const y = so.nodes[a.child] as any; if (y?.type === 'decision') { const o = 1 - p, no = hs[o].length, fi = y.actions.findIndex((z: any) => z.kind === 'fold');
            const cont = reach[o].map((w, h) => w * (fi >= 0 ? 1 - y.strategy[fi * no + h] : 1));
            const T = sum(nr[p]); const k = depth === 0 ? 'bet' : x.x[1 - p] > 0 ? 'raise' : 'bet';
            hs[p].forEach((h, q) => { const w = nr[p][q] / T; if (w < 1e-5) return; let win = 0, tot = 0;
              hs[o].forEach((g, z) => { if (!cont[z] || g.cards.some((cc: number) => h.cards.includes(cc))) return; tot += cont[z]; win += cont[z] * (sc[p][q] > sc[o][z] ? 1 : sc[p][q] === sc[o][z] ? 0.5 : 0); });
              const ec = tot ? win / tot : 0; const cell = (h.equity < 0.5 ? 0 : 2) + (ec < 0.5 ? 0 : 1); (R[k] ??= [0, 0, 0, 0, 0, 0])[cell] += w; if (cell === 2 && ec < 0.25) R[k][5] += w; });
            R[k][4]++; } }
          go(a.child, nr, depth + 1); }); };
      go(0, hs.map((h) => h.map((x) => x.weight)), 0); }
    return s; };
  const v: PlayView = await playHand(PLAY_SPOTS[0], seed % 2 === 0, seed, deps); n++;
  v.log.forEach((d, i) => { if (d.street !== 'preflop' && d.freq && d.loss) { dec++; d.freq.forEach((f, a) => { if (f >= 0.25 && d.loss![a] > POT_LIMITS.noise * d.pot) { mixN++; if (mixed.length < 12) mixed.push(`#${seed} ${d.who} ${d.street} ${d.options[a].label} f${f.toFixed(2)} loss ${(100 * d.loss![a] / d.pot).toFixed(1)}% -> ${potGrade(d.loss![a], d.pot, f)}`); } }); }
    if (d.who === 'bot') { const t = botPlay(v.log, i); if (t) { tags[`${d.street} ${t}`] = (tags[`${d.street} ${t}`] ?? 0) + 1;
      const prev = v.log[i - 1]; if (t.startsWith('float') && (v.stack.bot < 0.01 || v.stack.hero < 0.01) && prev.options[prev.chosen].kind === 'allin') { allinFloat.n++; allinFloat.list.push(`#${seed}`); } } } });
  if (samples.length < 9 && v.board.length > 3) samples.push(`#${seed} hero ${v.hero.cards.map(cardToString).join('')} bot ${v.bot.cards.map(cardToString).join('')} [${v.board.map(cardToString).join(' ')}] ` + v.log.map((d, i) => `${d.street[0]}:${d.who === 'hero' ? 'H' : 'B'} ${d.options[d.chosen].label}${d.equity !== undefined ? ` eq${(100 * d.equity).toFixed(0)}` : ''}${d.who === 'bot' && botPlay(v.log, i) ? ` <${botPlay(v.log, i)}>` : ''}${d.grade ? ` (${d.grade} ${d.loss![d.chosen].toFixed(2)})` : d.noGrade ? ` (${d.noGrade})` : ''}`).join('; ') + ` net ${v.result!.net.toFixed(1)}`);
}
const st = (x: number[]) => x.length ? `n${x.length} median ${x.slice().sort((a, b) => a - b)[x.length >> 1].toFixed(2)} max ${Math.max(...x).toFixed(2)}` : '-';
console.log(n, 'hands; turn expl%', st(ex[4]), 'ms', st(ms[4]), '| river expl%', st(ex[5]), 'ms', st(ms[5]));
for (const [k, c] of Object.entries(R)) console.log('river', k, c[4], 'nodes: tagged & behind callers', (100 * c[0] / c[4]).toFixed(1), '| tagged & ahead of callers', (100 * c[1] / c[4]).toFixed(1), '| untagged & behind callers', (100 * c[2] / c[4]).toFixed(1), '(eq vs callers <25%:', (100 * c[5] / c[4]).toFixed(1) + ') | untagged & ahead', (100 * c[3] / c[4]).toFixed(1));
console.log('tags', tags, 'float when calling all-in', allinFloat, 'decisions', dec, 'f>=.25 with loss>3%:', mixN, mixed);
console.log(samples.join('\n'));
// flop files: what the float tag catches facing the c-bet, BB seat
import { flopFile } from '../../tests/playHelpers'; import { decodeFlop } from '../../src/lib/play/flopSet'; import { categoryOf } from '../../src/lib/evaluator';
let fl = 0, call = 0, pairF = 0, bet = 0, blu = 0;
for (let i = 0; i < 27; i++) { const f = decodeFlop(flopFile(`btn40-srp-${String(i).padStart(2, '0')}`), [0, 1, 2, 3]), so = f.sol; const a = so.nodes[0] as any, b = so.nodes[a.actions[0].child] as any, bi = b.actions.findIndex((x: any) => x.kind === 'bet'), c = so.nodes[b.actions[bi].child] as any, ci = c.actions.findIndex((x: any) => x.kind === 'call');
  const H = so.hands[0], I = so.hands[1]; let T = 0, F = 0, P = 0; H.forEach((h, q) => { const w = h.weight * c.strategy[ci * H.length + q]; T += w; if (h.equity < 0.33) { F += w; if (evaluate([...h.cards, ...f.flop]) >> 20 > evaluate([...f.flop, ...[]] as never) >> 20) P += w; } });
  let B = 0, U = 0; I.forEach((h, q) => { const w = h.weight * b.strategy[bi * I.length + q]; B += w; if (h.equity < 0.4) U += w; }); fl += F / T; blu += U / B; }
console.log('flop: share of BB calls vs c-bet tagged float', (100 * fl / 27).toFixed(1) + '%', '| share of BTN c-bets tagged bluff', (100 * blu / 27).toFixed(1) + '%');
