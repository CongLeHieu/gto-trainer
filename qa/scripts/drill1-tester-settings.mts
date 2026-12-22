// Prints localStorage settings envelopes for the DRILL-1 tester browser run. Usage: npx vite-node qa/scripts/drill1-tester-settings.mts > /tmp/x.json
import { serializeSettings, sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
const gg = sitePreset('gg');
const out = {
  sat1000: serializeSettings(withEventType(gg, 'satellite'), 1),
  sat30: serializeSettings(withFieldSize(withEventType(gg, 'satellite'), 30), 1),
  table: serializeSettings({ ...withStage(gg, 'mid'), stacks: [12, 45, 30, 8, 60, 25, 15, 40] }, 1),
  tableBubble: serializeSettings({ ...withStage(gg, 'bubble'), stacks: [12, 45, 30, 8, 60, 25, 15, 40] }, 1),
};
console.log(JSON.stringify(out));
