import { P, engine, R, parseCards, name } from './p42-poker-common.mts';
const st = { betSizes: [[0.5], [0.5]], raiseSizes: [[0.5], [0.5]], maxRaises: 2 } as any;
for (const donk of [false, true]) {
  const s = engine.create({ pot: 6, stack: 100, board: parseCards('Ks 8h 5d'), allinThreshold: 0.1, addAllin: false, donk, betSizes: [[0.5], [0.5]], raiseSizes: [[1], [1]], maxRaises: 1, streets: { flop: st }, ranges: [R('88'), R('AA')] });
  let sol = s.result(); const N = (i: number) => sol.nodes[i] as any;
  const go = (line: string) => { let id = 0; const seen = []; for (const k of line.split(' ')) { const n = N(id); if (n.type === 'chance') throw 1; const a = n.actions.find((x: any) => x.kind === k); if (!a) return `${line}: no "${k}" at P${n.player}`; seen.push(name(a)); id = a.child; if (N(id)?.type === 'chance') { const c = N(id).children[0]; sol = P.withStreet(sol, s.street(c)); id = c; } } return `${seen.join(' ')} => P${N(id).player}: ${N(id).actions?.map(name).join(' | ')}`; };
  console.log('donk', donk); for (const l of ['check check', 'check bet call', 'check bet raise', 'check bet raise call', 'check bet raise raise call', 'bet call', 'bet raise call', 'check check bet call', 'check check check bet call', 'check bet call check check', 'check bet call check bet raise call']) console.log('  ', go(l)); s.dispose();
}
