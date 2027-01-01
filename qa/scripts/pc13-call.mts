import { A, evw, f, lab, real, rep, solve, w } from './pc13-lib.mts';
for (const at of ['bb','none'] as const) for (const s of [2,3,4,5,6,7]) { const n=8;
  const g = { stacks: Array(n).fill(s), ante: A[at], mode: 'chipEV' } as never, r = solve(g), c = real(g, r);
  console.log(at, s+'bb', [[0,1],[0,5],[0,6],[0,7],[5,6],[5,7],[6,7]].map(([k,j]) => { const x = rep(g, r, j, k); return `${lab(n)[j]}v${lab(n)[k]} one${f(w(r.call[k][j]))} cut${f(w(c.call[k][j]))} ev${f(evw(x))}${x.many?'*':''}`; }).join(' | '));
}
