// DRILL-3 tester: writes the settings for drill3-tester-note.cjs and prints the table sizes per stage. Usage: npx vite-node qa/scripts/drill3-tester-note-settings.mts
import { writeFileSync } from 'node:fs';
import { serializeSettings, sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { drillSeats, drillStageSettings, playersLeftRange } from '../../src/lib/drill';
const o: any = {};
for (const [e, f] of [['freezeout', 100], ['freezeout', 18], ['pko', 1000]] as const) { const s = withFieldSize(withEventType(sitePreset('gg'), e), f); o[`${e}${f}`] = serializeSettings(s);
 for (const ts of [6, 8, 9] as const) for (const stage of ['mid', 'bubble', 'itm'] as const) { const [a, b] = playersLeftRange(drillStageSettings(s, { tableSize: ts, stage, pko: false, stacks: 'field' }), stage); const h: any = {}; for (let l = a; l <= b; l++) { const n = drillSeats(l, { tableSize: ts }); h[n] = (h[n] ?? 0) + 1; } console.log(e, f, 'ts' + ts, stage, a, b, 'first', drillSeats(a, { tableSize: ts }), JSON.stringify(h)); } }
writeFileSync('/tmp/drill3-note-settings.json', JSON.stringify(o));
