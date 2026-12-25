// T-11a poker audit without live solves: flop dealing vs card removal, preflop ranges, tags, flop files.
import { flopFile, flopNames, preflopOf } from '../../tests/playHelpers';
import { PLAY_SPOTS, playGame, PLAY_BB, FLOPS_PER_POT } from '../../src/lib/play/spots';
import { decodeFlop, flopClasses, sampleFlops, SUIT_MAPS } from '../../src/lib/play/flopSet';
import { mapCard } from '../../src/lib/postflop/postflop';
import { preflopSpot } from '../../src/lib/postflop/preflopSpot';
import { preflopReport } from '../../src/lib/preflopStudy';
import { botPlay } from '../../src/lib/play/review';
import { rng, cardToString } from '../../src/lib/cards';
import { classCombos, handName } from './t11a-util.mts';
const r = rng(5), N = 200000;
const classes = flopClasses();
for (const mode of ['sample30', 'allflops', 'sample30+reject']) {
  let pp = 0, set = 0, un = 0, hit = 0, two = 0, su = 0, fl = 0, fd = 0;
  const S = sampleFlops(30, 0.2, classes);
  const draw = (d: number[]) => { for (;;) {
    const f = mode === 'allflops' ? [0, 0, 0] : S[Math.floor(r() * 30)];
    if (mode === 'allflops') { const t = new Set<number>(); while (t.size < 3) { const c = Math.floor(r() * 52); if (!d.includes(c)) t.add(c); } return [...t]; }
    const fits = SUIT_MAPS.filter((m) => !f.some((c) => d.includes(mapCard(m, c))));
    if (fits.length && (mode === 'sample30' || r() < fits.length / 24)) { const m = fits[Math.floor(r() * fits.length)]; return f.map((c) => mapCard(m, c)); } } };
  for (let i = 0; i < N; i++) {
    const t = new Set<number>(); while (t.size < 4) t.add(Math.floor(r() * 52));
    const d = [...t], f = draw(d), a = d[0], b = d[1];
    const m = f.filter((c) => c >> 2 === a >> 2 || c >> 2 === b >> 2).length;
    if (a >> 2 === b >> 2) { pp++; if (m) set++; } else { un++; if (m) hit++; if (m > 1) two++; }
    if ((a & 3) === (b & 3)) { su++; const k = f.filter((c) => (c & 3) === (a & 3)).length; if (k === 3) fl++; if (k === 2) fd++; }
  }
  console.log(mode, 'pair flops set+', (100 * set / pp).toFixed(1), '% | unpaired hits', (100 * hit / un).toFixed(1), '% two+ cards', (100 * two / un).toFixed(1), '% | suited: flush', (100 * fl / su).toFixed(2), 'fd', (100 * fd / su).toFixed(1));
}
const combos = classCombos;
for (const s of PLAY_SPOTS) {
  const g = playGame(s), res = await preflopOf(g, s.opener), k = s.opener;
  for (const kind of ['rfi', 'vsRaise', 'vs3bet', 'vs3betJam', 'vsJam', 'vs4betJam'] as const) {
    const op = kind === 'rfi' || kind === 'vs3bet' || kind === 'vs3betJam';
    try {
      const rep = preflopReport(res, op ? { kind, hero: k, opener: k, responder: PLAY_BB } as never : { kind, hero: PLAY_BB, opener: k } as never);
      const w = Array.from({ length: 169 }, (_, c) => combos(c) * (rep.reach ? rep.reach[c] : 1)), T = w.reduce((a, b) => a + b, 0);
      console.log(s.id, kind, 'reach', (100 * T / 1326).toFixed(2) + '%', rep.actions.map((a, i) => `${a} ${rep.sizes[i]} ${(100 * w.reduce((x, y, c) => x + y * rep.freq[i][c], 0) / T).toFixed(1)}%`).join(' | '));
      if (kind === 'vs4betJam' || kind === 'vs3bet') {
        const F = rep.actions.indexOf('fold'), C = rep.actions.indexOf('call'); let tag = 0, all = 0; const L: string[] = [];
        for (let c = 0; c < 169; c++) { const p = w[c] * rep.freq[C][c]; if (p < 1e-6) continue; all += p;
          const ev = rep.actions.map((_, i) => rep.evVsFold[i][c]), top = Math.max(...ev);
          const O = (kinds: string[]) => kinds.map((x) => ({ label: x, kind: x, adds: 0 }));
          const log = [{ options: O(['raise']), chosen: 0, street: 'preflop' }, { options: O(['raise']), chosen: 0, street: 'preflop' }, ...(kind === 'vs4betJam' ? [{ options: O(['allin']), chosen: 0, street: 'preflop' }] : []), { options: O(rep.actions), chosen: C, street: 'preflop', loss: ev.map((e) => top - e) }];
          const t = botPlay(log as never, log.length - 1); if (t) { tag += p; L.push(`${handName(c)}:${(ev[C] - ev[F]).toFixed(2)}`); } }
        console.log('   tagged "call 3-bet nhe":', (100 * tag / all).toFixed(1) + '% of calls', L.join(' '));
      }
    } catch (e) { console.log(s.id, kind, (e as Error).message); }
  }
  for (const p of ['srp', 'threeBetPot'] as const) { const q = preflopSpot(g, res, PLAY_BB, p); console.log(s.id, p, q && { seats: q.seats, pot: q.pot, stack: q.stack, shares: q.shares, oopRaised: q.oopRaised }); }
}
for (const n of flopNames().filter((x) => x.startsWith('btn40'))) {
  const f = decodeFlop(flopFile(n), [0, 1, 2, 3]), so = f.sol; let reach = so.hands.map((h) => h.map((x) => x.weight));
  const out: string[] = []; let id = 0;
  const freqs = (id: number) => { const x = so.nodes[id] as any, w = reach[x.player], T = w.reduce((a, b) => a + b, 0); return x.actions.map((a: any, i: number) => ({ a, f: w.reduce((s, y, h) => s + y * x.strategy[i * w.length + h], 0) / T })); };
  const walk = (id: number, want: string) => { const x = so.nodes[id] as any, i = x.actions.findIndex((a: any) => a.kind === want), nh = reach[x.player].length; reach[x.player] = reach[x.player].map((y, h) => y * x.strategy[i * nh + h]); return x.actions[i]?.child; };
  const p = (id: number) => { const x = so.nodes[id] as any; return `P${x.player}[` + freqs(id).map((y: any) => `${y.a.kind}${y.a.to.toFixed(1)} ${(100 * y.f).toFixed(0)}`).join(' ') + ']'; };
  if (n.includes('srp')) { out.push(p(0)); id = walk(0, 'check'); out.push(p(id)); id = walk(id, 'bet'); out.push(p(id)); id = walk(id, 'raise'); out.push(p(id)); }
  else { out.push(p(0)); id = walk(0, 'bet'); out.push(p(id)); id = walk(id, 'raise'); out.push(p(id)); }
  console.log(n, f.flop.map(cardToString).join(''), 'expl', so.exploitability, 'it', so.iterations, out.join(' '));
}
