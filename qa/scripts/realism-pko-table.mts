// One uneven PKO table, solved as the exercise "Stack lệch" does, without and with bounties: npx vite-node qa/scripts/realism-pko-table.mts <icm|chipEV> <players left> <avg> <stacks,…> <bounties,…> <opener> <kind:hero[:hand,hand]>…
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, summaryText, type PreflopNode } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { HAND_CLASSES } from '../../src/lib/hands';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [model, left, avg, st, bo, op, ...nodes] = process.argv.slice(2), icm = model === 'icm', opener = +op;
const S = st.split(',').map(Number), B = bo.split(',').map(Number);
const t = unevenSettings({ ...withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), playersLeft: +left, avgStackBb: +avg, tableSize: S.length }, S, B);
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
const game = preflopGameFromSettings(t, 0, true), g = preflopIcmGame(t, 0, true, { icm, bounty: true }), c = preflopIcmGame({ ...withEventType(t, 'freezeout'), bounties: undefined } as typeof t, 0, true);
if ('reason' in g || 'reason' in c) throw new Error('game');
const t0 = performance.now(), a = icm ? await svc.getIcm(game, opener, c.game, undefined, true) : await svc.get(game, opener), t1 = performance.now(), b = await svc.getIcm(game, opener, g.game, undefined, true);
console.log(`no bounty ${((t1 - t0) / 1000).toFixed(1)}s, bounty ${((performance.now() - t1) / 1000).toFixed(1)}s`);
for (const x of nodes) {
  const [kind, hero, hands] = x.split(':'), node = { kind, hero: +hero, opener, ...(kind.startsWith('vs3bet') ? {} : {}) } as PreflopNode;
  for (const [name, sol] of [['plain ', a], ['bounty', b]] as const) {
    const r = preflopReport(sol, node, sol.equities);
    console.log(x, name, summaryText(r));
    for (const h of (hands ?? '').split(',').filter(Boolean)) { const i = HAND_CLASSES.findIndex((y: any) => (y.label ?? y.name ?? y) === h); console.log('   ', h, r.actions.map((z, k) => `${z} ${r.evVsFold[k][i].toFixed(2)}`).join(' · ')); }
  }
}
