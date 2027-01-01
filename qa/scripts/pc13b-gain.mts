// What is left to gain against settledRows (bb per decision, other seeds), widths against a 6x longer run, and the one-caller / node used.
import { bountyBb, bountyPayoff, gameFromSettings, gameUtility } from '../../src/lib/pushfoldMulti';
import { defaultSettings, withEventType, withStage } from '../../src/lib/tournament';
import { manyCallers, settledRows, shortStrategy } from '../../src/lib/manyCallers';
import { A, f, HAND_CLASSES, lab, real, solve, w } from './pc13-lib.mts';
const E = (s: number[]) => ({ stacks: s, ante: A.bb, mode: 'chipEV' }) as any, U = (n: number, s: number) => Array(n).fill(s), I = { mode: 'icm' };
const pk = (stage: any, mode: any, stacks: number[], bounties?: number[]) => { const s = withStage(withEventType(defaultSettings(), 'pko'), stage) as any; s.tableSize = stacks.length; s.stacks = stacks; if (bounties) s.bounties = bounties; const q = gameFromSettings(s, { mode, stackSource: 'settings', uniformBb: 4, pko: true, fgs: 0 } as never); if (q.errors.length) console.log(q.errors); return q.game as any; };
const far = { ...I, payouts: Array.from({ length: 30 }, (_, i) => (30 - i) / 465), field: [{ count: 30, stack: 20 }] }, ft = [.3,.2,.14,.1,.08,.065,.05,.04,.025];
const sets: Record<string, [string, any, number[]][]> = {
  a: [['P-2', E([5,12,3,25,6,9]), [1]], ['P-3', E([20,20,20,3,20,20]), [1,2]], ['P-3b', E([12,12,12,12,2.5,3]), [0,2]], ['9x3bb', E(U(9,3)), [0]], ['9x7bb', E(U(9,7)), [0]]],
  b: [['P-4', { ...E(U(6,3)), ...far }, [0,3]], ['sat', { ...E([12,3,5,2,8]), ...I, payouts: [1/3,1/3,1/3] }, [1]], ['FT9 3bb', { ...E(U(9,3)), ...I, payouts: ft }, [0,6]], ['FT6 uneven', { ...E([15,3,3,10,3,3]), ...I, payouts: [.35,.24,.16,.11,.08,.06] }, [0]]],
  c: [['PKO mid chip 5bb', pk('mid','chipEV',U(8,5)), [0,5]], ['PKO mid icm 5bb', pk('mid','icm',U(8,5)), [0]], ['PKO mid uneq', pk('mid','chipEV',[6,12,5,20,8,4,7,9],[1,1,6,1,1,4,1,1]), [0,1]], ['PKO FT icm', pk('finalTable','icm',[4,9,5,20,6,4,30,5]), [0,2]]],
};
for (const [nm, g, ks] of sets[process.argv[2]]) { const r = solve(g), c = real(g, r), n = g.stacks.length, cv = gameUtility(g).chipValue;
  for (const k of ks) { const t = Date.now(), ss = shortStrategy(g, r, k), ms = Date.now() - t; if (!ss) { console.log(nm, lab(n)[k], 'solution stands'); continue; }
    const long = settledRows(g, c, k, 100, 600), out = [];
    for (let j = k; j < n; j++) { const row = j === k ? ss.push[k] : ss.call[k][j]; if (j > k && r.forced[k][j]) continue; const e = manyCallers(g, ss, { action: j === k ? 'open' : 'call', hero: j, opener: k } as any, 8000, 77); if (!e) { out.push(`${lab(n)[j]} null`); continue; }
      const gain = HAND_CLASSES.reduce((a, h, i) => { const d = (e.ev[i] - e.fold) / cv; return a + h.combos.length * (Math.max(0, d) - row[i] * d); }, 0) / 1326;
      out.push(`${lab(n)[j]} ${f(w(j === k ? r.push[k] : r.call[k][j]))}/${f(w(row))}/${f(w(j === k ? long.push : long.call[j]))}/br${f(w(e.ev.map((x) => x > e.fold ? 1 : 0)))} gain ${f(gain, 3)}`); }
    console.log(`${nm} ${lab(n)[k]} (${ms}ms) one/settled/long/best resp: ${out.join(' | ')}`); } }
