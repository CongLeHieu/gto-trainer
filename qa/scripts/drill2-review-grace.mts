// Reviewer DRILL-2 R-2 repro: cancelling a request still QUEUED behind a long, non-cancelled solve lets the grace timer
// expire (the worker only answers it when it reaches the head of its queue), so the running solve is killed and re-sent.
// Usage: node node_modules/vite-node/vite-node.mjs qa/scripts/drill2-review-grace.mts
import { cancellableQueue } from '../../src/lib/serial';
import { createWorkerClient } from '../../src/lib/workerClient';

let spawned = 0, runs = 0;
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null; onerror = null; onmessageerror = null;
  dead = false;
  q = cancellableQueue<{ id: number; ms: number }>(async (m) => { runs++; await new Promise((r) => setTimeout(r, m.ms)); return m.id; },
    (r) => { if (!this.dead) setTimeout(() => this.onmessage?.({ data: r })); });
  constructor() { spawned++; }
  postMessage(d: { id: number; ms: number; kind?: string; target?: number }) {
    setTimeout(() => (d.kind === 'cancel' ? this.q.cancel(d.target!) : void this.q.submit(d)));
  }
  terminate() { this.dead = true; }
}
const c = createWorkerClient<{ ms: number }>(() => new FakeWorker() as unknown as Worker);
const t0 = Date.now();
const study = c.request({ ms: 4000 }, { coop: true }); // e.g. a Study solve, not cancelled
const ctl = new AbortController();
c.request({ ms: 10 }, { coop: true, signal: ctl.signal }).catch(() => {}); // e.g. a drill pre-solve queued behind it
setTimeout(() => ctl.abort(), 100);
console.log('study result', await study, 'after', Date.now() - t0, 'ms; workers spawned', spawned, '; study runs', runs - 0);
process.exit(0);
