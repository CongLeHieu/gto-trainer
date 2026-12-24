// T-9 poker-critic: helpers shared by the t9-critic-* probes (build a spot as the form does, solve it as the drill does).
import { customDrillErrors, spotConfig, SpotForm, spotSettings, stageDefaults, newSpotConfig, drillSummary } from '../../src/lib/customDrill';
import { DrillConfig, hardClasses, heroDiffBb } from '../../src/lib/drill';
import { withSpotUnits } from '../../src/lib/drillUnits';
import { generateTableSpot } from '../../src/lib/drillTableSpot';
import { premiumNode } from '../../src/lib/drillPremium';
import { rangePercent } from '../../src/lib/hands';
import { positionLabels, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { isDegenerate, reportsFor, STUDY_SOLVE } from '../../src/lib/study';
import { Stage, TournamentSettings } from '../../src/lib/tournament';
import { idx, shippedTieMatrix } from '../../tests/helpers';
export const m = shippedTieMatrix();
export const form = (b: TournamentSettings, stage: Stage, stacks: number[], hero: string, vil: string | null, p: Partial<SpotForm> = {}): SpotForm => {
  const l = positionLabels(stacks.length);
  return { ...stageDefaults(b, stage, stacks.length), stacks, hero: l.indexOf(hero), villain: vil === null ? null : l.indexOf(vil), ...p };
};
export const build = (b: TournamentSettings, f: SpotForm, c: Partial<DrillConfig> = {}) => ({ settings: spotSettings(b, f), config: spotConfig({ ...newSpotConfig(b), ...c }, f) });
export async function run(name: string, b: TournamentSettings, f: SpotForm, c: Partial<DrillConfig> = {}) {
  const d = build(b, f, c);
  const errs = customDrillErrors(d);
  if (errs.length) { console.log(`${name}\n   FORM REFUSED: ${errs.join(' | ')}`); return null; }
  const spot = generateTableSpot(d.settings, d.config, 0);
  const t = Date.now();
  const [raw] = await reportsFor(m, spot.game, spot.candidates, null, async () => ({ res: solveMultiPushFold(m, spot.game, STUDY_SOLVE), ms: 0, cached: false }) as never);
  const r = withSpotUnits(raw, spot);
  const deg = isDegenerate(r);
  const v = r.rare ? 'REFUSED rare' : r.forced ? 'REFUSED forced' : deg ? 'REFUSED degenerate' : 'deals';
  const hd = (l: string) => `${l} ${heroDiffBb(r, idx(l)).toFixed(2)}`;
  console.log(`${name}\n   ${drillSummary(d)} | left ${d.settings.playersLeft}/${d.settings.fieldSize} avg ${d.settings.avgStackBb.toFixed(1)}\n   ${v}: plays ${rangePercent(r.freq).toFixed(1)}%, nodeReach ${(100 * r.nodeReach).toFixed(2)}%, be ${(100 * r.breakEven).toFixed(1)}%, hard ${hardClasses(r).length}, premium ${premiumNode(r)}, ${hd('AA')} ${hd('AKo')} ${hd('A5o')} ${hd('72o')} (${Date.now() - t}ms, conv ${r.converged})`);
  return { r, spot, d };
}
