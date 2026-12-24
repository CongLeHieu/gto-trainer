// DRILL-3 perf: replays DrillRun's buffer (BUFFER 6, MAX_JOBS 2) over the rows of drill3Buffer.probe.mts.
// Usage: node bench/drill3Buffer.sim.mjs <slowdown> <rows.json...>. Feedback time 0.3 s is added to each cadence.
// Model: payoffs of games >= 2e7 states split over 3 threads on 4 cores (icmPool), 1 on 2 cores; the 2nd lane has no pool.
import { readFileSync } from 'node:fs';
const [slow, ...fs] = process.argv.slice(2);
const rows = fs.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
let x = 1; const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
const q = (a, p) => a.slice().sort((u, v) => u - v)[Math.min(a.length - 1, Math.floor(p * a.length))];
function sim(R, gap, cores, lanes, hands = 6000, buffer = 6) {
  const time = (r, lane) => slow * (r.cfr + r.pay / (r.states >= 20 && cores >= 4 && !lane ? 2.7 : 1)) / 1000;
  let t = 0, queue = 0, jobs = [], free = [0, 0], ys = 0, yn = 0; const waits = [];
  const exp = () => (yn ? Math.min(3, Math.max(1, ys / yn)) : 3);
  const spawn = () => {
    const lane = lanes === 2 && jobs.some((j) => j.lane === 0) ? 1 : 0;
    let at = Math.max(t, free[lane]), r;
    let n = 0; do { r = R[Math.floor(rnd() * R.length)]; at += time(r, lane); n++; } while (!r.hands); // rejected: same job, next spot
    free[lane] = at; jobs.push({ lane, at, h: r.hands, n, e: exp() });
  };
  const fill = () => { while (jobs.length < 2 && queue + jobs.reduce((a, j) => a + j.e, 0) < buffer) spawn(); };
  const finish = () => { jobs.sort((a, b) => a.at - b.at); const j = jobs.shift(); t = Math.max(t, j.at); queue += j.h; ys += j.h; yn += j.n; };
  spawn(); finish(); queue--; fill();
  for (let i = 0; i < hands; i++) {
    const due = t + gap;
    while (jobs.length && Math.min(...jobs.map((j) => j.at)) <= due) { finish(); fill(); }
    t = due;
    if (!queue) { if (!jobs.length) spawn(); finish(); }
    waits.push((t - due) * 1000); queue--; fill();
  }
  return `>500ms ${(100 * waits.filter((w) => w > 500).length / hands).toFixed(1)}% p90 ${q(waits, 0.9).toFixed(0)}`;
}
for (const cs of [...new Set(rows.map((r) => r.cs))]) for (const b of ['main', 'branch']) {
  const R = rows.filter((r) => r.cs === cs && r.b === b), s = (k) => R.reduce((a, r) => a + r[k], 0), n = R.length;
  const wall = R.reduce((a, r) => a + r.cfr + r.pay / (r.states >= 20 ? 2.7 : 1), 0) / 1000;
  console.log(`\n${cs} ${b}: n ${n}, planned ${(s('planned') / n).toFixed(2)}, hands/solve ${(s('hands') / n).toFixed(2)}, zero-hand ${R.filter((r) => !r.hands).length}, it/solve ${(s('it') / n).toFixed(0)}, it/hand ${(s('it') / s('hands')).toFixed(0)}, states/hand ${(s('states') / s('hands')).toFixed(1)}M, cpu/solve ${((s('cfr') + s('pay')) / n).toFixed(0)} ms, hands/s: 1 thread ${(1000 * s('hands') / (s('cfr') + s('pay'))).toFixed(2)}, 4 cores lane 0 ${(s('hands') / wall).toFixed(2)}`);
  for (const [c, l] of cs === 'sat' ? [[4, 2], [2, 1]] : [[4, 1], [4, 2], [2, 1]]) console.log(`  cores ${c} lanes ${l}: ` + [1, 1.5, 2].map((g) => `${g}s ${sim(R, g + 0.3, c, l)}`).join(' | '));
}
