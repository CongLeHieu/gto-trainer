// Believability of the solution the bot plays: preflop shares per node (combo-weighted, reach-weighted) and flop shares over all shipped flops.
// node node_modules/vite-node/dist/cli.mjs qa/scripts/cc-bots-stats.mts
import { preflopOf, flopFile } from '../../tests/playHelpers';
import { preflopReport } from '../../src/lib/preflopStudy';
import { PLAY_SPOTS, playGame, hasFlops, flopsOf } from '../../src/lib/play/spots';
import { decodeFlop, flopFileName, SUIT_MAPS } from '../../src/lib/play/flopSet';
import { reachAlong } from '../../src/lib/postflop/postflop';
import { cardToString } from '../../src/lib/cards';
const pc = (x: number) => (100 * x).toFixed(1);
for (const s of PLAY_SPOTS) {
  const res = await preflopOf(playGame(s), s.opener);
  console.log(`\n== ${s.id}`);
  const kinds: any[] = ['rfi', 'vsRaise', 'vsJam', 'vs3bet', 'vs3betJam', 'vs4betJam', ...(s.pots.includes('limpPot') ? ['vsLimp', 'vsIso', 'vsLimpJam', 'vsLimpRaise'] : [])];
  for (const kind of kinds) {
    const openerHero = ['rfi', 'vs3bet', 'vs3betJam', 'vsIso', 'vsLimpJam'].includes(kind);
    const node: any = kind === 'rfi' ? { kind, hero: s.opener, opener: s.opener } : openerHero ? { kind, hero: s.opener, opener: s.opener, responder: 8 } : { kind, hero: 8, opener: s.opener };
    try { const r = preflopReport(res, node); console.log(kind.padEnd(12), r.actions.map((a, i) => `${a}${r.sizes[i] ? ' ' + r.sizes[i] : ''} ${pc(r.summary[i].pct / 100)}`).join(' | ')); } catch (e: any) { console.log(kind, 'ERR', e.message); }
  }
  for (const pot of s.pots) {
    const agg: Record<string, Record<string, number>> = {}; const donks: string[] = []; let maxExp = 0;
    const N = flopsOf(pot);
    for (let i = 0; i < N; i++) {
      const f = decodeFlop(flopFile(flopFileName(s, pot, i)), SUIT_MAPS[0]); const sol = f.sol;
      maxExp = Math.max(maxExp, sol.exploitability);
      const mix = (id: number, path: number[], name: string) => {
        const n = sol.nodes[id]; if (n.type !== 'decision') return null;
        const w = reachAlong(sol, path)[n.player], W = w.reduce((a, b) => a + b, 0), nh = w.length;
        const out: Record<string, number> = {};
        n.actions.forEach((a, k) => { const key = a.kind === 'bet' || a.kind === 'raise' ? `${a.kind} ${(a.to / f.pot * 100).toFixed(0)}%` : a.kind; const x = w.reduce((t, y, h) => t + y * n.strategy[k * nh + h], 0) / W; out[key] = x; (agg[name] ??= {})[key] = (agg[name][key] ?? 0) + x / N; });
        return { n, out };
      };
      const root = mix(0, [0], 'OOP first')!;
      const c = root.n.actions.find((a) => a.kind === 'check')!.child;
      donks.push(`${f.flop.map(cardToString).join('')} ${(100 * (1 - root.out.check)).toFixed(0)}`);
      const ip = mix(c, [0, c], 'IP after check')!;
      for (const a of ip.n.actions) if (a.kind !== 'check') mix(a.child, [0, c, a.child], `OOP vs ${a.kind} ${(a.to / f.pot * 100).toFixed(0)}`);
      const db = root.n.actions.find((a) => a.kind === 'bet'); if (db) mix(db.child, [0, db.child], 'IP vs OOP bet');
    }
    const f0 = decodeFlop(flopFile(flopFileName(s, pot, 0)), SUIT_MAPS[0]);
    console.log(`-- ${pot} pot ${f0.pot} stack ${f0.stack} maxExp ${maxExp.toFixed(2)}`);
    for (const [k, v] of Object.entries(agg)) console.log('  ', k.padEnd(18), Object.entries(v).map(([a, x]) => `${a} ${pc(x)}`).join(' | '));
    console.log('   OOP bet by flop:', donks.join(', '));
  }
}
