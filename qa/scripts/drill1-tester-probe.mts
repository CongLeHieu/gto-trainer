// DRILL-1 tester probe: which levels can actually produce a spot that policyAllows keeps, per event type / table size.
// Usage: npx vite-node qa/scripts/drill1-tester-probe.mts
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings, generateSpot, satelliteScenario } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { satelliteSpot } from '../../src/lib/drillSatellite';
import { levelStages, levelConfigErrors, DrillLevel } from '../../src/lib/drillLevel';
import { levelSpotConfig, policyAllows } from '../../src/lib/drillPolicy';
import { sitePreset, withEventType, withFieldSize, TournamentSettings } from '../../src/lib/tournament';

const gg = sitePreset('gg');
const cases: [string, TournamentSettings][] = [
  ['gg', gg],
  ['sat100', withFieldSize(withEventType(gg, 'satellite'), 100)],
  ['sat1000', withEventType(gg, 'satellite')],
  ['sat30', withFieldSize(withEventType(gg, 'satellite'), 30)],
  ['gg field 20', withFieldSize(gg, 20)],
  ['gg field 9', withFieldSize(gg, 9)],
];
for (const [name, s] of cases) {
  for (const ts of [2, 6, 8, 9]) {
    const c = { ...defaultDrillConfig(s), tableSize: ts };
    for (const lv of [1, 2, 3, 4] as DrillLevel[]) {
      const rand = rng(lv * 31 + ts);
      const stages = levelStages(c, lv, s).map((x) => x.stage + (x.ftBubble ? '+ftb' : ''));
      const errs = levelConfigErrors(c, lv, s);
      let kept = 0, total = 0, thrown = '';
      for (let i = 0; i < 30; i++) {
        try {
          const cfg = levelSpotConfig(c, lv, s, rand);
          const st = drillStageSettings(s, cfg);
          const spot = satelliteScenario(st, cfg) ? satelliteSpot(s, cfg, st, rand) : cfg.stacks === 'field' ? fieldSpot(s, cfg, st, rand) : generateSpot(s, cfg, rand);
          for (const node of spot.candidates) {
            total++;
            if (policyAllows(lv, { spot, r: { node, stacks: spot.game.stacks } })) kept++;
          }
        } catch (e) { thrown = (e as Error).message; }
      }
      console.log(`${name.padEnd(12)} ts=${ts} L${lv} stages=[${stages}] errs=${JSON.stringify(errs)} kept ${kept}/${total} ${thrown && 'THROW ' + thrown}`);
    }
  }
}
