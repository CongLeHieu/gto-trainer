// per seat: one-caller, cut (chart/table, villains), played-out (drill). PC13 selects the block.
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { A, evw, f, lab, real, rep, solve, w } from './pc13-lib.mts';
const show = (name: string, g: any) => { const n = g.stacks.length, r = solve(g), c = real(g, r);
  console.log(`\n${name} [${g.stacks}]`);
  for (let k = 0; k < n - 1; k++) { const x = rep(g, r, k); if (r.forced[k].every((y: boolean, j: number) => j <= k || y)) continue;
    const calls = []; for (let j = k + 1; j < n; j++) { const y = rep(g, r, j, k); calls.push(`${lab(n)[j]} ${f(w(r.call[k][j]))}/${f(w(c.call[k][j]))}/${y.forced ? 'forced' : f(evw(y))}${y.many ? '*' : ''}`); }
    console.log(` ${lab(n)[k]} ${g.stacks[k]}bb shove ${f(w(r.push[k]))}/${f(w(c.push[k]))}/${f(evw(x))}${x.many ? '*' : ''}${c.off[k] ? 'o' : ''}${c.crowd[k] ? 'c' : ''}  calls: ${calls.join(' | ')}`); } };
const C = { ante: A.bb, mode: 'chipEV' };
if (process.argv[2] === 'chip') {
  show('big UTG', { ...C, stacks: [20, 3, 3, 3, 3, 3] }); show('short UTG', { ...C, stacks: [3, 20, 20, 20, 20, 20] });
  show('short BTN', { ...C, stacks: [20, 20, 20, 3, 20, 20] }); show('short blinds', { ...C, stacks: [12, 12, 12, 12, 2.5, 3] });
  show('mixed', { ...C, stacks: [5, 12, 3, 25, 6, 9] }); show('tiny BB', { ...C, stacks: [10, 10, 10, 10, 10, 1.5] });
} else if (process.argv[2] === 'icm') {
  const I = { ante: A.bb, mode: 'icm' }, ft = [.3,.2,.14,.1,.08,.065,.05,.04,.025];
  show('FT 6 left even', { ...I, stacks: Array(6).fill(4), payouts: [.35,.24,.16,.11,.08,.06] });
  show('bubble 4 paid 5', { ...I, stacks: Array(5).fill(4), payouts: [.4,.3,.2,.1] });
  show('satellite 3 seats 5 left', { ...I, stacks: [4,4,4,4,4], payouts: [1/3,1/3,1/3] });
  show('sat uneven', { ...I, stacks: [12,3,5,2,8], payouts: [1/3,1/3,1/3] });
  show('FT9 uneven', { ...I, stacks: [4,15,3,6,20,5,3,8,6], payouts: ft });
} else {
  for (const bb of [0, 2, 5]) { const b = { units: Array(6).fill(1), share: .5, progressive: .5, buyIn: 1 } as any; const one = bountyPayoff({ bounty: b }, 1); b.buyIn = bb / one;
    for (const s of [3, 5, 8]) show(`PKO bounty ${bb}bb`, { ...C, stacks: Array(6).fill(s), ...(bb ? { bounty: b } : {}) }); }
}
