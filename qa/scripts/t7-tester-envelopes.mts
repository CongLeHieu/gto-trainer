// QA T-7 tester: settings envelopes for the browser run checks. Usage: npx vite-node qa/scripts/t7-tester-envelopes.mts > /tmp/t7-env.json
import { serializeSettings, sitePreset, withEventType, withFieldSize, withTableSize } from '../../src/lib/tournament';
const gg = withEventType(sitePreset('gg'), 'freezeout');
const out = {
  default: serializeSettings(gg, 1),
  hu: serializeSettings(withTableSize(withFieldSize(gg, 20), 2), 1),
  six: serializeSettings(withTableSize(withFieldSize(gg, 60), 6), 1),
  sat: serializeSettings(withEventType(withFieldSize(gg, 60), 'satellite'), 1),
  pko: serializeSettings(sitePreset('gg'), 1),
};
console.log(JSON.stringify(out));
