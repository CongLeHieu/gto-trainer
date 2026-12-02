// QA B-3 fixer: prints the settings fixtures for b3-fixer-ui.cjs (npx vite-node qa/scripts/b3-fixer-fixtures.mts > fx.json).
import { serializeSettings, sitePreset, withEventType, withStage, withTableSize } from '../../src/lib/tournament';
const bub = withTableSize(withStage(withEventType(sitePreset('stars'), 'freezeout'), 'bubble'), 9);
const pko = { ...sitePreset('gg'), stacks: [0.8, 10, 12, 9, 15, 20, 1, 11] };
const few = { ...withTableSize(sitePreset('stars'), 9), playersLeft: 5 };
console.log(JSON.stringify({ bub: JSON.stringify(serializeSettings(bub)), pko: JSON.stringify(serializeSettings(pko)), few: JSON.stringify(serializeSettings(few)) }));
