// Reviewer DRILL-2 R-1 repro: after a cancel during the ICM table phase, the helper / own loops that did not throw keep
// running once the queue clears its `cancelled` flag, finishing the cancelled table and breaking the next solve's helpers.
// Usage: node node_modules/vite-node/vite-node.mjs qa/scripts/drill2-review-orphan.mts
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { icmPartEquity } from '../../src/lib/icm';
import { icmOutcomes } from '../../src/lib/pushfoldMulti';
import { sitePreset } from '../../src/lib/tournament';

const log: { solve: number; lists: number; t: number }[] = [];
let terminated = 0;
class FakeHelper {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror = null; onmessageerror = null;
  setup: { solve: number; base: object } | null = null;
  postMessage(d: { id: number; solve: number; base?: object; lists: number[][] }) {
    setTimeout(() => {
      if (d.base) this.setup = { solve: d.solve, base: d.base };
      log.push({ solve: d.solve, lists: d.lists.length, t: performance.now() });
      if (d.lists.length && this.setup?.solve !== d.solve) return this.onmessage?.({ data: { id: d.id, error: 'missing setup' } });
      const result = d.lists.length ? icmPartEquity({ ...(this.setup!.base as never), lists: d.lists }) : { eqs: [], approx: false };
      this.onmessage?.({ data: { id: d.id, result } });
    }, 1);
  }
  terminate() { terminated++; }
}
(globalThis as { Worker?: unknown }).Worker = FakeHelper;
const { icmTable } = await import('../../src/lib/icmPool');

const s = sitePreset('gg');
const c: DrillConfig = { ...defaultDrillConfig(s), stage: 'bubble', model: 'icm', minBb: 5, maxBb: 20 };
const g = fieldSpot(s, c, drillStageSettings(s, c), rng(2)).game;
const g2 = fieldSpot(s, c, drillStageSettings(s, c), rng(3)).game;
console.log('lists in game 1:', icmOutcomes(g).length);

// Like cancellableQueue: cancelled is set by the cancel, then cleared in `finally` once the request has answered.
let cancelled = false;
let checks = 0;
const isCancelled = () => { if (++checks === 6) cancelled = true; return cancelled; };
const t0 = performance.now();
try { await icmTable(g, 5 /* 3 helpers */, 0, isCancelled); } catch (e) { console.log('solve 1 rejected:', (e as Error).name, 'after', (performance.now() - t0).toFixed(0), 'ms'); }
cancelled = false; // queue finally: cancelled.delete(id)
const atReject = log.filter((x) => x.solve === 1 && x.lists).length;
await new Promise((r) => setTimeout(r, 300));
console.log('helper lists of cancelled solve 1: at reject', atReject, '/ 300 ms later', log.filter((x) => x.solve === 1 && x.lists).length);
console.log('helpers terminated before solve 2:', terminated);
await icmTable(g2, 5, 0);
console.log('helper lists of solve 1 posted in total:', log.filter((x) => x.solve === 1 && x.lists).length, '; helpers terminated after solve 2:', terminated);
process.exit(0);
