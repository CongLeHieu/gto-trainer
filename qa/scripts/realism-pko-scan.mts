// Random tables of "Stack lệch" in a PKO: open ranges without and with bounties: npx vite-node qa/scripts/realism-pko-scan.mts <icm|chipEV> <players left> <avg> <tables> [openers]
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, type PreflopNode } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { rng } from '../../src/lib/cards';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { drawUneven } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [model, left, avg, N, ops = '5,6'] = process.argv.slice(2), icm = model === 'icm', rand = rng(7);
const base = { ...withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), playersLeft: +left, avgStackBb: +avg, tableSize: 8 };
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
for (const k of ops.split(',').map(Number)) { const sum: number[][] = [];
  for (let i = 0; i < +N; i++) {
    const t = drawUneven(base as never, rand), game = preflopGameFromSettings(t, 0, true), S = game.stacks!;
    const g = preflopIcmGame(t, 0, true, { icm, bounty: true }), c = preflopIcmGame({ ...withEventType(t, 'freezeout'), bounties: undefined } as typeof t, 0, true);
    if (S[k] < 10 || 'reason' in g || 'reason' in c) continue;
    const node = { kind: 'rfi', hero: k, opener: k } as PreflopNode;
    const f = (s: any) => { const r = preflopReport(s, node, s.equities), o: any = {}; for (const x of r.summary) o[x.action] = x.pct; return [o.raise ?? 0, o.limp ?? o.call ?? 0, o.allin ?? 0]; };
    const a = f(icm ? await svc.getIcm(game, k, c.game, undefined, true) : await svc.get(game, k)), b = f(await svc.getIcm(game, k, g.game, undefined, true));
    sum.push([...a, ...b]);
    console.log(`opener ${k} ${S[k]}bb, behind ${S.slice(k + 1).join('/')}: raise/limp/jam ${a.map((x) => x.toFixed(0)).join('/')} -> ${b.map((x) => x.toFixed(0)).join('/')}`);
  }
  console.log(`MEAN opener ${k} n=${sum.length}:`, [0, 1, 2, 3, 4, 5].map((j) => (sum.reduce((a, x) => a + x[j], 0) / sum.length).toFixed(1)).join(' '));
}
