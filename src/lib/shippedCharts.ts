// Loader of the shipped Nash charts (src/lib/nash-charts/*.json): one lazy chunk per setup (≈ 1–3 KB gz), fetched and
// decoded the first time the chart view shows that setup. A failed fetch (offline, or a redeploy replaced the hashed
// chunk) is not cached: the next call (e.g. "Tải lại chart") fetches again.
import { chartFileName, ChartFile, ChartSetup, decodeChartFile, NashChart } from './nashChart';
import { lazy } from './lru';

const files = import.meta.glob<ChartFile>('./nash-charts/*.json', { import: 'default' });
const charts = new Map(Object.entries(files).map(([path, load]) => [path, lazy(() => load().then(decodeChartFile))]));

/** The shipped chart of a setup (rejects for a setup that is not shipped). */
export async function loadShippedChart(setup: ChartSetup): Promise<NashChart> {
  const load = charts.get(`./nash-charts/${chartFileName(setup)}.json`);
  if (!load) throw new Error(`no shipped chart for ${chartFileName(setup)}`);
  return load();
}
