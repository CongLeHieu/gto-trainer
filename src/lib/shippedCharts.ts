// Loader of the shipped Nash charts (src/lib/nash-charts/*.json): one lazy chunk per setup (≈ 1–3 KB gz), fetched the
// first time the chart view shows that setup. A failed fetch (offline, or a redeploy replaced the hashed chunk) is
// retried once after a short pause; the caller can retry again later (nothing is cached on failure).
import { chartFileName, ChartFile, ChartSetup, decodeChartFile, isShipped, NashChart } from './nashChart';

const files = import.meta.glob<ChartFile>('./nash-charts/*.json', { import: 'default' });

const RETRY_MS = 600;

export async function loadShippedChart(setup: ChartSetup, retries = 1): Promise<NashChart> {
  const load = isShipped(setup) ? files[`./nash-charts/${chartFileName(setup)}.json`] : undefined;
  if (!load) throw new Error(`no shipped chart for ${chartFileName(setup)}`);
  for (let attempt = 0; ; attempt++) {
    try {
      return decodeChartFile(await load());
    } catch (e) {
      if (attempt >= retries) throw e;
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
  }
}
