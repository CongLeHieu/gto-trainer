// Computed (non-shipped) Nash charts kept in localStorage across reloads (QA B-4 F-2): the encoded chart file
// (≈ 3–9 KB each), the most recently computed STORED_CHARTS setups. Files built with other method parameters (grid,
// indifference band, solver target) are dropped on read. Storage errors (private mode, quota) are ignored: the chart
// is then only kept for the session. Shipped setups are never stored or read back: the shipped file always wins (B-19).
import { ChartFile, chartKey, decodeChartFile, encodeChartFile, NashChart, SHIPPED_KEYS } from './nashChart';
import { browserStore, KeyValueStore } from './settingsStorage';

/** v3: ranges with few bb cut to real widths (B-136); the file header does not tell them from the older one-caller charts. */
export const CHART_STORAGE_KEY = 'gto.nashCharts.v3';
export const STORED_CHARTS = 6;

type Stored = { key: string; file: ChartFile }[];

/** The stored list without shipped setups (left by an older build), so they never shadow nor count against STORED_CHARTS. */
const read = (s: KeyValueStore): Stored => {
  try {
    const v = JSON.parse(s.getItem(CHART_STORAGE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.key === 'string' && !SHIPPED_KEYS.has(e.key)) : [];
  } catch {
    return [];
  }
};

/**
 * The stored charts: the list is read once (now), each chart is decoded on its first lookup by chartKey. Stale or
 * malformed entries and shipped setups give undefined.
 */
export function storedCharts(s: KeyValueStore = browserStore): (key: string) => NashChart | undefined {
  const files = new Map(read(s).map((e) => [e.key, e.file]));
  const decoded = new Map<string, NashChart | undefined>();
  return (key) => {
    if (!decoded.has(key)) {
      let c: NashChart | undefined;
      try {
        const f = files.get(key);
        c = f && decodeChartFile(f);
      } catch { /* stale or malformed: skipped */ }
      decoded.set(key, c && chartKey(c) === key ? c : undefined);
    }
    return decoded.get(key);
  };
}

/** Stores a computed chart (most recent last; the oldest beyond STORED_CHARTS are dropped). A shipped setup is a no-op. */
export function storeChart(c: NashChart, s: KeyValueStore = browserStore): void {
  try {
    const key = chartKey(c);
    if (SHIPPED_KEYS.has(key)) return; // defensive: callers only store computed (non-shipped) charts
    const list = [...read(s).filter((e) => e.key !== key), { key, file: encodeChartFile(c) }].slice(-STORED_CHARTS);
    s.setItem(CHART_STORAGE_KEY, JSON.stringify(list));
  } catch { /* quota / private mode: session only */ }
}
