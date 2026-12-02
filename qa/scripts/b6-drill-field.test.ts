// QA B-6 reviewer: generateSpot on small fields (defaults per stage) -> deterministic config errors not caught by drillConfigErrors.
import { test } from 'vitest';
import { defaultDrillConfig, DRILL_STAGES, drillConfigErrors, generateSpot } from '../../src/lib/drill';
import { defaultSettings, FIELD_SIZES, withFieldSize } from '../../src/lib/tournament';
test('small fields', () => {
  for (const f of FIELD_SIZES) for (const stage of DRILL_STAGES) {
    const base = withFieldSize(defaultSettings(), f);
    const c = { ...defaultDrillConfig(base), stage };
    try { generateSpot(base, c); } catch (e) { console.log(`field ${f} ${stage} 8-max (configErrors=${drillConfigErrors(c).length}): ${(e as Error).message}`); }
  }
});
