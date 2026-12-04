// reviewer P3-1a: timing / convergence sweep of solvePreflopOpener over UI-reachable settings + output sanity.
import { shippedTieMatrix } from '../../tests/helpers';
import { solvePreflopOpener, PreflopGame, terminalStacks, PF_TERMINALS } from '../../src/lib/preflop';
const m = shippedTieMatrix();
const cases: [string, PreflopGame, number][] = [];
const antes = [{ type: 'bb', amount: 1 }, { type: 'classic', amount: 0.125 }, { type: 'none', amount: 0 }, { type: 'bb', amount: 2 }, { type: 'classic', amount: 0.5 }] as const;
const only = process.argv[2];
for (const a of antes) for (const S of [15, 20, 30, 45, 60]) for (const o of [2, 2.5]) cases.push([`9max UTG ${a.type}${a.amount} S${S} o${o}`, { n: 9, stackBb: S, ante: { ...a }, openBb: o }, 0]);
for (const S of [15, 25, 60]) cases.push([`HU S${S}`, { n: 2, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0]);
cases.push([`9max UTG S100 o5 classic0.5`, { n: 9, stackBb: 100, ante: { type: 'classic', amount: 0.5 }, openBb: 5 }, 0]);
cases.push([`9max UTG S10 o5 classic0.5`, { n: 9, stackBb: 10, ante: { type: 'classic', amount: 0.5 }, openBb: 5 }, 0]);
for (const [name, g, k] of cases) {
  if (only && !name.includes(only)) continue;
  const t0 = performance.now();
  const r = solvePreflopOpener(m, g, k);
  const ms = performance.now() - t0;
  let bad = 0;
  const check = (s: any) => { if (!s) return; for (const e of s.ev) for (const v of e) if (!Number.isFinite(v)) bad++; for (let h = 0; h < 169; h++) { let t = 0; for (const f of s.freq) { t += f[h]; if (f[h] < -1e-12) bad++; } if (Math.abs(t - 1) > 1e-9) bad++; } };
  check(r.open); [r.vsRaise, r.vsJam, r.vs3bet, r.vs4bet, r.vsResponderJam].forEach((arr) => arr.forEach(check));
  let cons = 0;
  for (let j = k + 1; j < g.n; j++) for (const t of PF_TERMINALS) for (const oc of ['k', 'j', 'tie', 0.3] as const) {
    const s = terminalStacks(g, k, j, t, oc); const tot = s.reduce((a, b) => a + b, 0);
    if (Math.abs(tot - g.n * g.stackBb) > 1e-9) cons++;
  }
  console.log(`${name.padEnd(36)} it=${String(r.iterations).padStart(4)} expl=${r.exploitability.toExponential(2)} conv=${r.converged} ${ms.toFixed(0)}ms badVals=${bad} consErr=${cons}`);
}
