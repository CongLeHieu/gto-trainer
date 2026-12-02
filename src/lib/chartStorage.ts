// Computed (non-shipped) Nash charts kept in localStorage across reloads (QA B-4 F-2): the encoded chart file
// (≈ 3–9 KB each), the most recently computed STORED_CHARTS setups. Files built with other method parameters (grid,
// indifference band, solver target) are dropped on read. Storage errors (private mode, quota) are ignored: the chart
// is then only kept for the session.
import { ChartFile, chartKey, decodeChartFile, encodeChartFile, NashChart } from './nashChart';

export const CHART_STORAGE_KEY = 'gto.nashCharts.v2';
export const STORED_CHARTS = 6;

type Stored = { key: string; file: ChartFile }[];

/** window.localStorage, or undefined where reading it throws (sandboxed iframes, disabled storage) or it is missing. */
const local = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

const read = (s: Storage): Stored => {
  try {
    const v = JSON.parse(s.getItem(CHART_STORAGE_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** Every valid stored chart by chartKey. */
export function loadStoredCharts(s: Storage | undefined = local()): Record<string, NashChart> {
  const out: Record<string, NashChart> = {};
  if (!s) return out;
  for (const e of read(s)) {
    try {
      const c = decodeChartFile(e.file);
      if (chartKey(c) === e.key) out[e.key] = c;
    } catch { /* stale or malformed: skipped */ }
  }
  return out;
}

/** Stores a computed chart (most recent last; the oldest beyond STORED_CHARTS are dropped). */
export function storeChart(c: NashChart, s: Storage | undefined = local()): void {
  if (!s) return;
  try {
    const key = chartKey(c);
    const list = [...read(s).filter((e) => e?.key !== key), { key, file: encodeChartFile(c) }].slice(-STORED_CHARTS);
    s.setItem(CHART_STORAGE_KEY, JSON.stringify(list));
  } catch { /* quota / private mode: session only */ }
}
