// Round 5 (with besideShort): every missing-spot text over tables with short seats; does its link lead to a spot that exists? npx vite-node qa/scripts/rc4-missing.mts
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import * as S from '../../src/lib/preflopStudy';
import { positionLabels } from '../../src/lib/pushfoldMulti';
import { shippedTieMatrix } from '../../tests/helpers';
const s: any = S, m = shippedTieMatrix(), KINDS = s.PF_NODE_GROUPS.flatMap(([, l]: any) => l.map((x: any) => x[0]));
const seen = new Map<string, number>(), dead = new Map<string, number>(), rare = new Map<string, number>(); let tot = 0;
for (const st of [[30, 30, 2], [40, 4, 25], [18, 30, 3, 30], [3, 30, 30, 30], [30, 30, 30, 4, 30, 30], [30, 30, 30, 30, 30, 2]]) {
  const n = st.length, g: any = { n, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true }, L = positionLabels(n), sol = new Map<number, any>();
  const get = (k: number) => { if (!sol.has(k)) sol.set(k, s.besideShort(solvePreflopOpener(m, g, k, { maxIterations: 60 } as never))); return sol.get(k); };
  const done = new Set<string>();
  for (const kind of KINDS) for (let h = 0; h < n; h++) for (let o = 0; o < n; o++) for (let v = 0; v < n; v++) for (const c of n > 3 ? [1, 2] : [1]) {
    const ch: any = { stackBb: 30, kind, heroFromBb: h, openerFromBb: o, villainFromBb: v, callerFromBb: c };
    let nd: any; try { nd = s.preflopNode(n, ch, 0); } catch { continue; }
    const id = JSON.stringify(nd); if (done.has(id)) continue; done.add(id);
    const r = get(nd.opener); if (s.nodeSolution(r, nd)) continue; tot++;
    const line = (x: any) => s.missingNodeText({ kind: x.kind, stackBb: s.nodeDepth ? s.nodeDepth(g, x) : 0, hero: L[x.hero], villain: L[s.villainOf(x)], threeBet: !!r.vs3bet[s.responderOf(x)], players: n, line: s.shortSeats(r, x) });
    const t = line(nd), to = s.preflopNode(n, { ...ch, kind: t.target, heroFromBb: n - 1 - nd.hero, openerFromBb: n - 1 - nd.opener }, 0), ok = !!s.nodeSolution(get(to.opener), to);
    const say = `[${st}] ${kind} hero ${L[nd.hero]} opener ${L[nd.opener]} vil ${L[s.villainOf(nd)]}${nd.caller !== undefined ? ` caller ${L[nd.caller]}` : ''}: ${t.text} -> ${t.target}`;
    const k = `${kind}: ${t.text.replace(/\b(UTG|HJ|CO|BTN|SB|BB)\b/g, 'X')} -> ${t.target}`; if (!seen.has(k)) console.log(ok ? 'ok  ' : 'DEAD', say); seen.set(k, 1);
    if (!ok) dead.set(say, 1);
  }
}
console.log(tot, 'missing nodes,', dead.size, 'dead links'); const by = new Map<string, number>(); for (const x of dead.keys()) { const k = x.replace(/^(\[.*?\]) (\S+) .*-> (.*)$/, '$1 $2 -> $3'); by.set(k, (by.get(k) ?? 0) + 1); } by.forEach((v, k) => console.log(v, k));
