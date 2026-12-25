// T-11a: BB vs BTN EVs per hand; what a slow device's 12 s cap leaves of a wide turn solve.
import { nodeDeps, preflopOf, newEngine } from '../../tests/playHelpers';
import { playGame, PLAY_BB, PLAY_SPOTS } from '../../src/lib/play/spots';
import { playHand } from '../../src/lib/play/playHand';
import { runSolve } from '../../src/lib/postflop/postflop';
import { preflopReport } from '../../src/lib/preflopStudy';
import { HAND_BY_LABEL, HAND_CLASSES } from '../../src/lib/hands';
const s = PLAY_SPOTS[0], res = await preflopOf(playGame(s), 6);
const show = (kind: string, hands: string) => { const r = preflopReport(res, (kind === 'vs3bet' ? { kind, hero: 6, opener: 6, responder: PLAY_BB } : { kind, hero: PLAY_BB, opener: 6 }) as never);
  console.log(kind, r.actions.join('/')); for (const h of hands.split(' ')) { const c = HAND_CLASSES.indexOf(HAND_BY_LABEL.get(h)!); console.log(' ', h, 'freq', r.freq.map((f) => (100 * f[c]).toFixed(0)).join('/'), 'ev', r.evVsFold.map((e) => e[c].toFixed(2)).join('/')); }
  if (kind === 'vsRaise') r.actions.forEach((a, i) => console.log('  ', a, HAND_CLASSES.filter((_, c) => r.freq[i][c] > 0.5).map((h) => h.label).join(' '))); };
show('vsRaise', 'AA KK QQ JJ TT 99 88 77 22 AKs AQo AJs KQs JTs 76s A5s K9o Q9o J8o T8o 97o 87o 76o 65o K5o Q6s J5s T4s 72o');
show('vs3bet', 'AA QQ 99 55 22 AQs AJo KQs JTs 76s A5s KJo');
let done = false;
for (let seed = 2; !done; seed += 2) {
  const deps = nodeDeps((v) => { const o = v.ask!.options; const c = o.findIndex((x) => x.kind === 'call' || x.kind === 'check'); return v.street === 'preflop' ? 1 : Math.max(0, c); });
  deps.solve = async (c) => { console.log('turn, combos', c.ranges.map((r) => r.filter((x: number) => x > 0).length), 'pot', c.pot, 'stack', c.stack);
    for (const maxMs of [500, 1000, 2000, 4000, 12000]) { const q = newEngine().create(c); const t = Date.now(); runSolve(q, { targetExploitability: 0.3, maxIterations: 400, maxMs }); const x = q.result(); console.log(`  cap ${maxMs} ms (= 12 s on a ${(12000 / maxMs).toFixed(0)}x slower device): ${x.iterations} it, ${x.exploitability.toFixed(2)}% pot, ${Date.now() - t} ms`); }
    done = true; throw new Error('stop'); };
  try { await playHand(s, true, seed, deps); } catch (e) { if ((e as Error).message !== 'stop') throw e; }
}
