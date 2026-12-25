// QA T-11d poker-critic: heads-up preflop ranges per stack, push/fold vs the real unequal-stack game.
import { preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
import { huSpot, playGame } from '../../src/lib/play/spots';
import { rangePercent, rangeToString, HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { solvePushFold } from '../../src/lib/pushfold';
import { solvePreflopOpener } from '../../src/lib/preflop';
const m = shippedTieMatrix();
const p = (f: ArrayLike<number>) => rangePercent([...(f as number[])]).toFixed(1);
const mix = (n: any) => n ? n.actions.map((a: string, i: number) => `${a}${n.sizes[i] ? '@' + n.sizes[i].toFixed(1) : ''} ${p(n.freq[i])}`).join(' | ') : '-';
const pure = (f: ArrayLike<number>) => rangeToString([...(f as number[])].map((x) => (x >= 0.5 ? 1 : 0)));
const evOf = (n: any) => { let s = 0, w = 0; HAND_CLASSES.forEach((h, i) => { const c = h.combos.length; w += c; n.actions.forEach((_: string, a: number) => { s += c * n.freq[a][i] * n.ev[a][i]; }); }); return s / w; };
const ranges = async () => { for (const S of [40, 33.3, 25, 20, 16.7, 15, 12.5, 12.49, 10, 8, 5, 3, 2.1]) {
  const r = await preflopOf(playGame(huSpot(S)), 0);
  console.log(`== ${S}bb conv ${r.converged} expl ${r.exploitability.toFixed(4)} | SB net EV ${(evOf(r.open) - S).toFixed(3)}`);
  console.log('  SB open  ', mix(r.open)); console.log('  BB vsRaise', mix(r.vsRaise?.[1])); console.log('  BB vsJam ', mix(r.vsJam?.[1]));
  console.log('  SB vs3bet', mix(r.vs3bet?.[1])); console.log('  SB vsBBjam', mix(r.vsResponderJam?.[1]));
  if ([40, 25, 15, 12.5].includes(S)) { console.log('  SB folds:', pure(r.open.freq[0])); console.log('  BB folds:', pure(r.vsRaise[1]!.freq[0])); console.log('  BB jams:', pure(r.vsRaise[1]!.freq[r.vsRaise[1]!.actions.indexOf('allin')])); console.log('  SB jams:', pure(r.open.freq[r.open.actions.indexOf('allin')])); }
} };
if (!process.argv.includes('--short')) await ranges();
console.log('--- no ante, vs published HU Nash (10bb: SB 58%, BB 37%)');
for (const S of [20, 15, 10, 5]) {
  const r = solvePreflopOpener(m, { ...playGame(huSpot(8)), stackBb: S, ante: { type: 'none', amount: 0 } }, 0) as any, q = solvePushFold(m, S);
  console.log(S, 'preflop.ts', p(r.open.freq[r.open.actions.indexOf('allin')]), p(r.vsJam[1].freq[1]), '| pushfold.ts', p((q as any).push ?? (q as any).sbPush), p((q as any).call ?? (q as any).bbCall));
}

console.log('--- real unequal stacks (pushfoldMulti, BB ante 1) vs the equal game at min(SB+1, BB)');
for (const [sb, bb] of [[5, 75], [75, 5], [8, 40], [40, 8], [11, 12], [12, 11], [2.4, 60], [60, 2.4], [1.2, 60], [0.4, 60], [60, 1.4], [60, 0.8]]) {
  const S = Math.min(sb + 1, bb);
  const u = solveMultiPushFold(m, { stacks: [sb, bb], ante: { type: 'bb', amount: 1 }, mode: 'chipEV' }, { evs: true });
  const r = S > 2 ? await preflopOf(playGame(huSpot(S)), 0) : null;
  const e = r && r.open.ev[1].map((x, i) => Math.abs((x - r.open.ev[0][i]) - (u.evs!.push[0][i] - u.evs!.pushFold[0])));
  console.log(`SB ${sb} BB ${bb} -> ${S}: real push ${p(u.push[0])} call ${p(u.call[0][1])} forcedBB ${u.forced[0][1]} minPushMargin ${Math.min(...u.evs!.push[0].map((x) => x - u.evs!.pushFold[0])).toFixed(3)}` + (r ? ` | game push ${p(r.open.freq[1])} call ${p(r.vsJam[1]!.freq[1])} max |dEV(push-fold)| ${Math.max(...e!).toFixed(4)}` : ' | dealt all-in'));
}
console.log('--- hands the SB folds: equity vs a random hand');
for (const S of [40, 25, 15, 12.5]) {
  const r = await preflopOf(playGame(huSpot(S)), 0);
  const l = HAND_CLASSES.map((h, i) => { let a = 0, b = 0; for (let j = 0; j < 169; j++) { a += m.w[i * 169 + j] * m.eq[i * 169 + j]; b += m.w[i * 169 + j]; } return { h, eq: a / b, f: r.open.freq[0][i] }; }).filter((x) => x.f > 0.5).sort((a, b) => b.eq - a.eq);
  const c = (k: typeof l) => k.reduce((s, x) => s + x.h.combos.length, 0) / 13.26;
  console.log(S, 'folded', c(l).toFixed(1) + '%', '>=35% equity:', c(l.filter((x) => x.eq >= 0.35)).toFixed(1) + '%', 'top', l.slice(0, 6).map((x) => `${x.h.label} ${(100 * x.eq).toFixed(1)}`).join(', '), 'bottom', l.slice(-2).map((x) => `${x.h.label} ${(100 * x.eq).toFixed(1)}`).join(', '));
}
