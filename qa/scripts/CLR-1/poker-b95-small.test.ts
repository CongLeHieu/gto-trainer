import { it } from 'vitest';
import { DRILL_STAGES, playersLeftRange, drillStageSettings, defaultDrillConfig, drillSeatRange } from '../../../src/lib/drill';
import { paidCount, sitePreset, withFieldSize, withTableSize } from '../../../src/lib/tournament';
it('small', () => {
  for (const t of [2, 6, 7, 8, 9] as const) for (const field of [9, 10, 12, 18, 27]) {
    const base = withTableSize(withFieldSize(sitePreset('gg'), field), t);
    const out = DRILL_STAGES.map((stage) => { const c = { ...defaultDrillConfig(base), tableSize: t, stage } as any; const s = drillStageSettings(base, c); return `${stage}=${playersLeftRange(s, stage).join('-')} seats ${drillSeatRange(s, c).join('-')}`; });
    console.log(`${t}max field ${field} paid ${paidCount(base)}: ${out.join(' | ')}`);
  }
});
