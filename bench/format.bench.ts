// CLR-1: main-thread cost of the shared number formats (src/lib/format.ts) and of the one list that calls them per row
// (CustomDrills: drillSummary per saved drill, DRILLS_MAX = 100). Not in npm run bench.
// Run: node node_modules/vite-node/dist/cli.mjs bench/format.bench.ts → bench/results/format.json
import { DRILLS_MAX, drillSummary, newSpot, newSpotConfig, spotConfig, spotSettings } from '../src/lib/customDrill';
import { fmtBuyIns, fmtInt } from '../src/lib/format';
import { sitePreset } from '../src/lib/tournament';
import { flush, record, timeMs } from './harness';

const CALLS = 100_000;
const xs = Array.from({ length: CALLS }, (_, i) => (i * 7919) % 1_000_000 + 0.137);
const perCallUs = (f: (x: number) => string) => (timeMs(() => { let n = 0; for (const x of xs) n += f(x).length; return n; }, 5, 1) * 1000) / CALLS;

// fmtInt / fmtBuyIns exist only on the CLR-1 branch; on origin/main the same text came from toLocaleString(locale) without options.
record({ id: 'format.fmtInt.us', value: perCallUs(fmtInt ?? ((x) => Math.round(x).toLocaleString('vi-VN'))), unit: 'ms', better: 'lower', note: 'µs per call' });
// Proposed fix (perf CLR-1 F-1): one Intl.NumberFormat per decimals count, same text (checked below).
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
if (xs.some((x) => nf0.format(x) !== x.toLocaleString('en-US', { maximumFractionDigits: 0 }))) throw new Error('cached Intl differs');
record({ id: 'format.fmtInt.cachedIntl.us', value: perCallUs((x) => nf0.format(x)), unit: 'ms', better: 'lower', note: 'µs per call, informational' });
if (fmtBuyIns) record({ id: 'format.fmtBuyIns.us', value: perCallUs(fmtBuyIns), unit: 'ms', better: 'lower', note: 'µs per call' });

const base = sitePreset('gg');
const f = newSpot(base);
const drill = { settings: spotSettings(base, f), config: spotConfig(newSpotConfig(base), f) };
const list = Array.from({ length: DRILLS_MAX }, () => drill);
record({ id: 'format.customDrills.list100', value: timeMs(() => list.map(drillSummary), 20, 3), unit: 'ms', better: 'lower', note: 'drillSummary of 100 saved table-spot drills (one CustomDrills list render)' });
flush('bench/results/format.json');
