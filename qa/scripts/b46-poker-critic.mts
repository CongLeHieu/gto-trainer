// B-46 poker-critic: hand-written chip accounting + combo enumeration of the limp branch vs the solver's node EVs.
import { withTies } from '../../src/lib/chips';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import a from '../../src/lib/equity-matrix.json';
import b from '../../src/lib/equity-ties.json';
import { solvePreflopOpener, terminalStacks, PF_TERMINALS } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
const m: any = withTies(loadEquityMatrix(a as any), b as any);
const T = HAND_CLASSES;
const cnt = (h: number, x: number) => { let c = 0; for (const p of T[h].combos as any) for (const q of T[x].combos as any) if (p[0] !== q[0] && p[0] !== q[1] && p[1] !== q[0] && p[1] !== q[1]) c++; return c; };
const W = T.map((_, h) => T.map((_, x) => cnt(h, x)));
const G = 2.3, IP = 1.05, OOP = 0.88;
const share = (h: number, x: number, sbIp: boolean, behind: number, pot: number) => { // SB h's share
  const d = Math.max(0, Math.min(1, behind / pot / 3)), g = 1 + d * (G - 1), e = m.eq[h * 169 + x];
  const f = (c: number, ip: boolean) => 1 + d * ((ip ? IP : OOP) - 1 + (T[c].type === 'pair' ? 0.02 : T[c].type === 'suited' ? 0.04 : -0.03));
  const s = e <= 0 ? 0 : e >= 1 ? 1 : e ** g / (e ** g + (1 - e) ** g);
  return s * f(h, sbIp) / (s * f(h, sbIp) + (1 - s) * f(x, !sbIp));
};
const cases: any[] = [
  { n: 9, ante: { type: 'bb', amount: 1 }, openBb: 2 }, { n: 8, ante: { type: 'classic', amount: 0.125 }, openBb: 2 },
  { n: 2, ante: { type: 'bb', amount: 1 }, openBb: 2 }, { n: 2, ante: { type: 'classic', amount: 0.125 }, openBb: 2 }, { n: 6, ante: { type: 'none', amount: 0 }, openBb: 2 }];
for (const c of cases) for (const S of [15, 25, 60]) {
  const { n } = c, k = n - 2, j = n - 1, g: any = { ...c, stackBb: S, sbLimp: true };
  let cons = 0;
  for (const t of PF_TERMINALS.filter((t) => /limp|iso/i.test(t))) for (const o of (t === 'limpShowdown' ? ['k', 'j', 'tie'] : t.endsWith('Pot') ? [0, 0.37, 1] : ['k']) as any[]) cons = Math.max(cons, Math.abs(terminalStacks(g, k, j, t, o).reduce((s, v) => s + v, 0) - n * S));
  const aS = c.ante.type === 'classic' ? c.ante.amount : 0, aB = c.ante.type === 'bb' ? c.ante.amount : aS;
  const dead = c.ante.type === 'bb' ? aB : n * aS; // antes (no blinds folded: SB and BB both play)
  const LS = S - aS, LB = S - aB, E = Math.min(LS, LB), z = n === 2 ? 3.5 : 3;
  const r: any = solvePreflopOpener(m, g, k, { target: 0.001, maxIterations: 4000 });
  const L = r.vsLimp[j], I = r.vsIso[j], J = r.vsLimpJam[j], R = r.vsLimpRaise[j], at = (s: any, act: string, h: number) => { const i = s.actions.indexOf(act); return i < 0 ? 0 : s.freq[i][h]; };
  const sbIp = n === 2, pAI = 2 * E + dead;
  const potEv = (h: number, x: number, inv: number, sb: boolean) => { const p = 2 * inv + dead, s = share(h, x, sbIp, E - inv, p); return sb ? LS - inv + s * p : LB - inv + (1 - s) * p; };
  const ai = (h: number, x: number, sb: boolean) => { const e = m.eq[h * 169 + x]; return sb ? LS - E + e * pAI : LB - E + (1 - e) * pAI; };
  let wl = 0, wc = 0, wi = 0, wj = 0, wr = 0;
  const node = (s: any, act: string, h: number) => s.ev[s.actions.indexOf(act)][h];
  for (let h = 0; h < 169; h++) {
    let t = 0, v = 0; let tI = 0, cI = 0, jI = 0, tj = 0, cj = 0;
    for (let x = 0; x < 169; x++) { const w = W[h][x]; t += w;
      const q = at(L, 'raise', x), jm = at(L, 'allin', x), cl = R ? at(R, 'call', x) : 0;
      const vi = potEv(h, x, z, true), vj = cl * ai(h, x, true) + (1 - cl) * (LS + z + dead);
      tI += w * q; cI += w * q * vi; jI += w * q * vj; tj += w * jm; cj += w * jm * ai(h, x, true);
      v += w * (at(L, 'call', x) * potEv(h, x, 1, true)
        + (q ? q * (at(I, 'fold', h) * (LS - 1) + at(I, 'call', h) * vi + at(I, 'allin', h) * vj) : 0)
        + jm * (at(J, 'fold', h) * (LS - 1) + at(J, 'call', h) * ai(h, x, true))); }
    wl = Math.max(wl, Math.abs(v / t - node(r.open, 'call', h)));
    if (I && tI / t > .005) wi = Math.max(wi, Math.abs(cI / tI - node(I, 'call', h)), Math.abs(jI / tI - node(I, 'allin', h)));
    if (tj / t > .005) wj = Math.max(wj, Math.abs(cj / tj - node(J, 'call', h)));
  }
  for (let x = 0; x < 169; x++) { let t = 0, ck = 0, iso = 0, jam = 0;
    let tq = 0, cq = 0;
    for (let h = 0; h < 169; h++) { const w = W[h][x] * at(r.open, 'call', h); t += w; if (!w) continue;
      ck += w * potEv(h, x, 1, false); jam += w * (at(J, 'fold', h) * (LB + 1 + dead) + at(J, 'call', h) * ai(h, x, false));
      if (I) { const c4 = at(R, 'call', x), sh = ai(h, x, false), f4 = at(I, 'allin', h); tq += w * f4; cq += w * f4 * sh;
        iso += w * (at(I, 'fold', h) * (LB + 1 + dead) + at(I, 'call', h) * potEv(h, x, z, false) + f4 * (c4 * sh + (1 - c4) * (LB - z))); } }
    wc = Math.max(wc, Math.abs(ck / t - node(L, 'call', x)), Math.abs(jam / t - node(L, 'allin', x)), I ? Math.abs(iso / t - node(L, 'raise', x)) : 0);
    if (I && tq / t > .005) wr = Math.max(wr, Math.abs(cq / tq - node(R, 'call', x)));
  }
  const K = T.findIndex((x) => x.label === 'K9o');
  console.log(`n${n} ${c.ante.type} ${S}bb chipsum err ${cons.toExponential(1)} | max |EV diff| SB limp ${wl.toExponential(1)} BB vs limp ${wc.toExponential(1)} SB vs iso ${wi.toExponential(1)} SB vs jam ${wj.toExponential(1)} BB vs limp-jam ${wr.toExponential(1)} | K9o limp ${node(r.open, 'call', K).toFixed(4)}`);
}
