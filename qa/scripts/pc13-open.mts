// open widths: solver, cut (chart/table), played-out EV (drill)
import { A, evw, f, lab, real, rep, solve, w } from './pc13-lib.mts';
for (const [n, at] of [[8,'bb'],[8,'none'],[8,'classic'],[4,'bb'],[3,'bb']] as const) for (const s of [2,3,4,5,6,7,8]) {
  const g = { stacks: Array(n).fill(s), ante: A[at], mode: 'chipEV' } as never, r = solve(g), c = real(g, r);
  const ks = n === 8 ? [0,3,5,6] : [...Array(n-1).keys()];
  console.log(n, at, s+'bb', ks.map((k) => { const x = rep(g, r, k); return `${lab(n)[k]} one${f(w(r.push[k]))} cut${f(w(c.push[k]))} ev${f(evw(x))}${x.many ? '*' : ''}${c.off[k]?'o':''}${c.crowd[k]?'c':''}`; }).join(' | '));
}
