// T-9 tester: builder logic over events x stages x seats, link round trip. Also prints settings / links for the browser scripts.
// Usage: npx vite-node qa/scripts/t9/tester-matrix.mts [out.json]
import { writeFileSync } from 'node:fs';
import { defaultSettings, EVENT_TYPES, STAGES, serializeSettings, withEventType, withStage, withTableSize, validateSettings } from '../../../src/lib/tournament';
import { customDrillErrors, decodeLink, drillSummary, encodeLink, kindOf, newSpot, newSpotConfig, resizeSpot, spotConfig, spotOf, spotSettings, stageDefaults, readDrill, toPayload } from '../../../src/lib/customDrill';
import { defaultDrillConfig } from '../../../src/lib/drill';
const bad: Record<string, string[]> = {}; let n = 0;
const note = (k: string, v: string) => { (bad[k] ??= []).push(v); };
const out: any = { settings: {} };
for (const ev of EVENT_TYPES) {
  const base = withEventType(defaultSettings(), ev);
  out.settings[ev] = serializeSettings(base);
  if (validateSettings(base).length) note('base invalid ' + ev, validateSettings(base).join());
  for (const st of STAGES) for (let k = 2; k <= 9; k++) {
    let f = resizeSpot(base, newSpot(base), k);
    f = { ...f, ...stageDefaults(base, st, k) };
    for (let hero = 0; hero < k; hero++) for (const villain of [null, ...Array.from({ length: hero }, (_, i) => i)]) {
      if (hero === k - 1 && villain === null) continue;
      n++;
      const g = { ...f, hero, villain, stacks: f.stacks.map(() => 10) };
      const d = { name: 'x', note: '', settings: spotSettings(base, g), config: spotConfig(newSpotConfig(base), g) };
      const e = customDrillErrors(d);
      if (e.length) { note(`${ev}|${e.join(';')}`, `${st}/${k}`); continue; }
      const r = decodeLink(encodeLink(d)!);
      if (r.kind !== 'ok') { note('link ' + r.kind, `${ev}/${st}/${k}`); continue; }
      if (JSON.stringify(spotOf(r.drill.settings, r.drill.config)) !== JSON.stringify(spotOf(d.settings, d.config))) note('roundtrip differs', `${ev}/${st}/${k}/${hero}/${villain}`);
      const s = spotOf(d.settings, d.config);
      if (s.hero !== hero || s.villain !== villain || kindOf(d.config) !== 'spot') note('spotOf differs', `${ev}/${st}/${k}/${hero}/${villain}`);
      if (drillSummary(r.drill) !== drillSummary(d)) note('summary differs', `${drillSummary(d)} // ${drillSummary(r.drill)}`);
    }
  }
}
console.log('spots', n);
for (const [k, v] of Object.entries(bad)) console.log(k, v.length, [...new Set(v)].slice(0, 12).join(' '));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out));
