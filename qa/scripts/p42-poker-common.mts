import { readFileSync } from 'node:fs';
import { evaluate } from '../../src/lib/evaluator';
import { parseCards } from '../../src/lib/cards';
import { parseRange, HAND_CLASSES } from '../../src/lib/hands';
import * as P from '../../src/lib/postflop/postflop';
export { P, parseCards, evaluate, HAND_CLASSES };
export const engine = new P.PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url))));
export const R = (s: string) => P.classesToCombos(parseRange(s));
const pc = (x: number) => (100 * x).toFixed(1);
export const name = (a: any) => a.kind + ':' + a.to.toFixed(2);
export const freq = (sol: any, path: number[]) => {
  const n = sol.nodes[path.at(-1)!]; const r = P.reachAlong(sol, path)[n.player as 0 | 1];
  const f = P.actionFrequencies(sol, path.at(-1)!, r);
  return `P${n.player} ` + n.actions.map((a: any, i: number) => `${name(a)} ${pc(f[i])}%`).join(' | ');
};
export const mix = (sol: any, path: number[], pick?: string[]) => {
  const n = sol.nodes[path.at(-1)!]; const r = P.reachAlong(sol, path)[n.player as 0 | 1];
  const m = P.classMix(sol, path.at(-1)!, r);
  return HAND_CLASSES.filter((h) => m[h.index].weight > 0.02 && (!pick || pick.includes(h.label))).map((h) => `${h.label}(${m[h.index].weight.toFixed(1)}) ${m[h.index].freqs.map((x) => Math.round(100 * x)).join('/')} ev${m[h.index].ev.toFixed(2)}`).join('; ');
};
/** strategy frequency by made-hand category on the flop */
export function cats(sol: any, path: number[], board: number[]) {
  const n = sol.nodes[path.at(-1)!]; const r = P.reachAlong(sol, path)[n.player as 0 | 1]; const nh = r.length;
  const br = [...new Set(board.map((c) => c >> 2))].sort((a, b) => b - a);
  const out: Record<string, number[]> = {};
  sol.hands[n.player].forEach((h: any, i: number) => {
    const [a, b] = h.cards.map((c: number) => c >> 2); const cat = evaluate([...board, ...h.cards]) >> 20; const bc = board.length - br.length;
    let k: string;
    const pair = a === b, top = br[0];
    if (cat >= 3) k = 'trips/straight+'; else if (cat === 2 && !bc) k = 'two pair';
    else if (pair) k = a > top ? 'overpair' : 'underpair';
    else if (a === top || b === top) k = 'top pair'; else if (br.includes(a) || br.includes(b)) k = 'mid/low pair'; else k = Math.max(a, b) === 12 ? 'A-high' : 'air/draw';
    const o = (out[k] ??= new Array(n.actions.length + 1).fill(0));
    o[0] += r[i]; n.actions.forEach((_: any, x: number) => { o[x + 1] += r[i] * n.strategy[x * nh + i]; });
  });
  return Object.entries(out).map(([k, v]) => `   ${k} (${v[0].toFixed(1)}): ` + v.slice(1).map((x) => pc(x / v[0])).join(' / ')).join('\n');
}
