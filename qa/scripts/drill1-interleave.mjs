// DRILL-1 reviewer R-1: a worker whose async onmessage yields through MessageChannel round trips (icmPool.ts ownLoop)
// lets the next queued request start before the first one finishes. Simulated with worker_threads (same event loop rules).
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
if (isMainThread) {
  const w = new Worker(new URL(import.meta.url));
  const log = [];
  w.on('message', (m) => { log.push(m); if (log.filter((x) => x.startsWith('end')).length === 2) { console.log(log.join('\n')); w.terminate(); } });
  w.postMessage('job1'); w.postMessage('job2');
} else {
  const yieldToEvents = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); r(); }; ch.port2.postMessage(null); });
  const busy = (ms) => { const t = Date.now(); while (Date.now() - t < ms); };
  parentPort.on('message', async (id) => {
    parentPort.postMessage(`start ${id}`);
    for (let i = 0; i < 5; i++) { await yieldToEvents(); busy(20); parentPort.postMessage(`${id} list ${i}`); } // pool phase
    busy(100); // CFR, synchronous
    parentPort.postMessage(`end ${id}`);
  });
}
