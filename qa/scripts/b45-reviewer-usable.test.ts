// B-45 reviewer probe: per (stack, kind), how many nodes of the 6-max default game the drill can use, and for single-kind
// configs the chance that prepare() exhausts its 8 attempts (each attempt = one worker 'preflop' request).
import { it } from 'vitest';
import { nodesOfKind, PFD_KINDS, PFD_STACKS, usableReport } from '../../src/lib/drillPreflop';
import { PreflopGame, solvePreflopOpener } from '../../src/lib/preflop';
import { preflopEquities } from '../../src/lib/preflopStudy';
import { m } from '../../tests/helpers';

it('usable nodes per stack / kind (6-max, bb ante 1, open 2)', () => {
  const n = 6;
  const ok: Record<string, Record<number, boolean[]>> = {}; // kind -> stack -> usable per opener (any node of that opener)
  for (const stackBb of PFD_STACKS) {
    const g: PreflopGame = { n, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2 };
    const subs = Array.from({ length: n - 1 }, (_, k) => { const res = solvePreflopOpener(m, g, k); return { res, eqs: preflopEquities(m, res) }; });
    const row: string[] = [];
    for (const [kind] of PFD_KINDS) {
      const nodes = nodesOfKind(n, kind);
      const u = nodes.map((node) => !!usableReport(subs[node.opener].res, node, subs[node.opener].eqs));
      row.push(`${kind}:${u.filter(Boolean).length}/${nodes.length}`);
      ((ok[kind] ??= {})[stackBb] = Array.from({ length: n - 1 }, (_, k) => nodes.some((x, i) => x.opener === k && u[i])));
    }
    console.log(`${stackBb}bb  ${row.join('  ')}`);
  }
  for (const [kind] of PFD_KINDS) {
    const nodes = nodesOfKind(n, kind);
    let p = 0;
    for (const s of PFD_STACKS) for (const x of nodes) if (ok[kind][s][x.opener]) p += 1 / PFD_STACKS.length / nodes.length;
    console.log(`kinds=[${kind}] all stacks: P(attempt ok)=${p.toFixed(3)}  P(8 attempts fail)=${((1 - p) ** 8).toFixed(4)}  E[requests until ok]=${(1 / p).toFixed(1)}`);
  }
}, 600_000);
