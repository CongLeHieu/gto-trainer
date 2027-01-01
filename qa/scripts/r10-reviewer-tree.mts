// Reviewer R10: the chips tree next to the ICM tree of the same flop (PostflopTab Decision "chip")
import { readFileSync } from 'node:fs';
import { decodeFlop, flopFileName } from '../../src/lib/play/flopSet';
import { realHands, ownFlopConfig } from '../../src/lib/play/flopLookup';
import { PostflopEngine, solvePostflop, SAME_SUITS, reachAlong } from '../../src/lib/postflop/postflop';
const root = new URL('../../', import.meta.url), eng = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('src/lib/postflop/solver.wasm', root))));
for (const [id, pot] of [['sb25','limpPot'],['sb25','isoPot'],['sb25','srp'],['btn40','srp'],['btn40','threeBetPot']] as const) {
  const f = decodeFlop(JSON.parse(readFileSync(new URL(`public/flops/8c697b02a7d7a20b/${flopFileName({ id }, pot, 0)}.json`, root),'utf8')), SAME_SUITS), chips = realHands(f.sol);
  const r = [0,1].map(() => Array.from({length:169},(_, i) => (i < 6 ? 1 : 0)));
  const oopRaised = pot === 'isoPot' ? false : pot === 'srp' && id === 'sb25' ;
  const cfg = ownFlopConfig({ pot: f.pot, stack: f.stack, ranges: r, oopRaised, seats: [0,1] } as never, pot, f.flop);
  const own = solvePostflop(eng, cfg, { maxIterations: 1, targetExploitability: 100, step: 1 });
  let same = 0, differ = 0, thrown = 0, wrong: string[] = [];
  const walk = (path: number[], line: string) => {
    const k = path[path.length-1], n = own.nodes[k]; if (n?.type !== 'decision') return;
    const c = chips.nodes[k], kinds = (x: any) => x.actions.map((a: any) => a.kind).join();
    if (c?.type === 'decision' && kinds(c) === kinds(n)) {
      try { reachAlong(chips, path); if (c.player !== n.player || c.actions.some((a, i) => Math.abs(a.to - n.actions[i].to) > .02)) wrong.push(`${line}: ICM ${n.player} ${n.actions.map(a=>a.kind+a.to.toFixed(2))} | chip ${c.player} ${c.actions.map(a=>a.kind+a.to.toFixed(2))}`); else same++; } catch (e) { thrown++; wrong.push(`${line} THROWS ${(e as Error).message}`); }
    } else differ++;
    n.actions.forEach((a) => walk([...path, a.child], `${line}/${a.kind}${a.to.toFixed(1)}`));
  };
  walk([0], ''); console.log(id, pot, { same, differ, thrown }, wrong);
}
for (const pot of ['srp','threeBetPot'] as const) {
  const f = decodeFlop(JSON.parse(readFileSync(new URL(`public/flops/8c697b02a7d7a20b/${flopFileName({ id:'btn40' }, pot, 0)}.json`, root),'utf8')), SAME_SUITS);
  const r = [0,1].map(() => Array.from({length:169},() => 1));
  const own = solvePostflop(eng, ownFlopConfig({ pot: f.pot, stack: f.stack, ranges: r, oopRaised: pot==='threeBetPot', seats:[0,1] } as never, pot, f.flop), { maxIterations: 1, targetExploitability: 100, step: 1 });
  const d = (s: any) => s.nodes.flatMap((n: any, i: number) => n?.type === 'decision' ? [`${i}:${n.player}:${n.actions.map((a: any) => a.kind+a.to.toFixed(1)+'>'+a.child).join(',')}`] : []);
  console.log(pot, 'CHIPS', d(f.sol), '\nOWN', d(own));
}
