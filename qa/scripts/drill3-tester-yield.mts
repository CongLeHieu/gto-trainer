// DRILL-3 tester probe: hands per solve of the real drill path (fieldSpot -> reportsFor -> level filter), with NO_SPOT risk.
// Usage: npx vite-node qa/scripts/drill3-tester-yield.mts <group: l1|l1hu|ft|misc> [samples]
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings, satelliteScenario, type DrillConfig } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { satelliteSpot } from '../../src/lib/drillSatellite';
import { clearSides, dealForLevel, level1Dealable, type DrillLevel } from '../../src/lib/drillLevel';
import { balancedNodes, levelSpotConfig } from '../../src/lib/drillPolicy';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { reportsFor, STUDY_SOLVE } from '../../src/lib/study';
import { sitePreset, withEventType, withFieldSize, type TournamentSettings } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';
const [group = 'l1', ns = '12'] = process.argv.slice(2);
const N = +ns, gg = sitePreset('gg'), ev = (e: 'freezeout' | 'pko' | 'satellite' | 'sng', f = 1000) => withFieldSize(withEventType(gg, e), f);
type Case = [string, TournamentSettings, DrillLevel | null, Partial<DrillConfig>];
const G: Record<string, Case[]> = {
  l1: [['freezeout', ev('freezeout')], ['pko', ev('pko')], ['sng9', ev('sng', 9)]].flatMap(([n, s]) => ([6, 9] as const).map((t) => [`L1 ${n} ts${t}`, s, 1, { tableSize: t }] as Case)),
  l1hu: [['freezeout', ev('freezeout')], ['pko', ev('pko')], ['sng4', ev('sng', 4)]].map(([n, s]) => [`L1 ${n} HU`, s, 1, { tableSize: 2 }] as Case),
  ft: [['freezeout', ev('freezeout')], ['pko', ev('pko')], ['sng9', ev('sng', 9)]].flatMap(([n, s]) => ([2, 6, 9] as const).map((t) => [`FT ${n} ts${t}`, s, null, { tableSize: t, stage: 'finalTable' }] as Case)),
  misc: [['sat45 mid', ev('satellite', 45), null, { stage: 'mid', tableSize: 6 }], ['sat45 bubble', ev('satellite', 45), null, { stage: 'bubble', tableSize: 9 }], ['sat45 FT', ev('satellite', 45), null, { stage: 'finalTable', tableSize: 9 }], ['fz18 itm', ev('freezeout', 18), null, { stage: 'itm', tableSize: 9 }], ['pko12 mid', ev('pko', 12), null, { stage: 'mid', tableSize: 6 }], ['L3 pko ts6', ev('pko'), 3, { tableSize: 6 }], ['L4 pko ts9', ev('pko'), 4, { tableSize: 9 }]],
};
for (const [name, s, lv, patch] of G[group]) {
  const rand = rng(77), given = { open: 0, call: 0 }; let done = 0, empty = 0, hands = 0, drawn = 0, wrong = 0; const t0 = Date.now(), folds: number[] = [];
  for (let i = 0; i < N; i++) {
    const d = { ...defaultDrillConfig(s), source: 'random' as const, ...patch };
    const b = lv ? levelSpotConfig(d, lv, s, rand) : d, c = { ...b, nodes: balancedNodes(b.nodes, given, rand) }, st = drillStageSettings(s, c);
    const sat = satelliteScenario(st, c), sp = sat ? satelliteSpot(s, c, st, rand) : fieldSpot(s, c, st, rand);
    const all = reportsFor(m, sp.game, sp.candidates, { count: 3, urgent: true, skipDegenerate: true } as never, async (fromSeat) => ({ res: solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, fromSeat }), ms: 0, cached: false }) as never) as any;
    const rs = (await all) as any[]; const ok = lv === 1 ? rs.filter((r) => level1Dealable(r)) : rs;
    drawn += rs.length; hands += ok.length; if (!ok.length) empty++;
    for (const r of ok) { given[r.node.action as 'open' | 'call']++; if (lv === 1) { folds.push(clearSides(r).fold.length); for (let k = 0; k < 20; k++) if (dealForLevel(r, 1, 0, rand).hard) wrong++; } }
    if (Date.now() - t0 > 10000 || i === N - 1) { done = i + 1; break; }
  }
  const e = empty / done;
  console.log(`${name.padEnd(20)} reports ${drawn} kept ${hands} empty solves ${empty}/${done} (P(4 empty) ~ ${(100 * e ** 4).toFixed(1)}%) open/call ${given.open}/${given.call} ${lv === 1 ? `fold classes ${folds.join(',')} hard deals ${wrong}` : ''} ${Date.now() - t0}ms`);
}
