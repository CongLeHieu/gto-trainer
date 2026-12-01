// poker-critic: HU push/fold solver audit - matrix noise, exploitability, convergence, chart sanity.
import { buildEquityMatrix, solvePushFold, EquityMatrix } from '../../src/lib/pushfold';
import { HAND_CLASSES, HAND_BY_LABEL, rangePercent } from '../../src/lib/hands';
const N = 169;
function brs(m: EquityMatrix, S: number, push: number[], call: number[], sb = 0.5, bb = 1) {
  const { eq, w } = m;
  // SB best response vs call
  let brSB = 0, tot = 0, evSB = 0;
  for (let i = 0; i < N; i++) {
    let t = 0, e = 0;
    for (let j = 0; j < N; j++) { const wt = w[i * N + j]; if (!wt) continue; t += wt; e += wt * ((1 - call[j]) * bb + call[j] * (eq[i * N + j] * 2 * S - S)); }
    const pushEV = e / t;
    const c = HAND_CLASSES[i].combos.length; tot += c;
    brSB += c * Math.max(pushEV, -sb);
    evSB += c * (push[i] * pushEV + (1 - push[i]) * -sb);
  }
  brSB /= tot; evSB /= tot;
  // BB best response vs push: BB EV (relative to pre-blind) = -SB EV; compute BB BR value
  // enumerate joint over (i,j) combos
  let bbBR = 0, tot2 = 0;
  for (let j = 0; j < N; j++) {
    let callEV = 0, foldEV = 0, t = 0;
    for (let i = 0; i < N; i++) {
      const wt = w[j * N + i]; if (!wt) continue; t += wt;
      const p = push[i];
      // SB folds: BB wins sb; SB pushes: BB calls -> eq*2S - S, folds -> -bb
      callEV += wt * ((1 - p) * sb + p * (eq[j * N + i] * 2 * S - S));
      foldEV += wt * ((1 - p) * sb + p * -bb);
    }
    bbBR += t * Math.max(callEV, foldEV) / t * 1; tot2 += t;
    // weight by t (number of joint combos) keeps joint distribution uniform
    bbBR += 0; 
  }
  // recompute properly weighted
  let num = 0, den = 0;
  for (let j = 0; j < N; j++) {
    let callEV = 0, foldEV = 0;
    for (let i = 0; i < N; i++) {
      const wt = w[j * N + i]; if (!wt) continue;
      const p = push[i];
      callEV += wt * ((1 - p) * sb + p * (eq[j * N + i] * 2 * S - S));
      foldEV += wt * ((1 - p) * sb + p * -bb);
      den += wt;
    }
    num += Math.max(callEV, foldEV);
  }
  const bbBRv = num / den;
  return { evSB, brSB, bbBR: bbBRv, exploit: (brSB - evSB) + (bbBRv - -evSB) };
}
const pct = (a: number[]) => rangePercent(a).toFixed(1) + '%';
const mixedCount = (a: number[]) => a.filter((x) => x > 0.05 && x < 0.95).length;

let t = performance.now();
const m400 = buildEquityMatrix(400);
console.log('matrix(400) ms', (performance.now() - t).toFixed(0));
t = performance.now();
const mHi = buildEquityMatrix(4000, undefined, 999);
console.log('matrix(4000) ms', (performance.now() - t).toFixed(0));
// matrix noise
let se = 0, maxd = 0, n = 0;
for (let k = 0; k < N * N; k++) if (m400.w[k]) { const d = m400.eq[k] - mHi.eq[k]; se += d * d; maxd = Math.max(maxd, Math.abs(d)); n++; }
console.log('matrix(400) vs matrix(4000): RMS diff', Math.sqrt(se / n).toFixed(4), 'max', maxd.toFixed(3));
const E = (m: EquityMatrix, a: string, b: string) => m.eq[HAND_BY_LABEL.get(a)!.index * N + HAND_BY_LABEL.get(b)!.index];
for (const [a, b, ref] of [['AA', 'KK', 0.82], ['AKs', 'QQ', 0.46], ['72o', 'AA', 0.12], ['AKo', '22', 0.47], ['KK', 'KK', 0.5]] as const)
  console.log(`  eq ${a} vs ${b}: m400=${E(m400, a, b).toFixed(3)} m4000=${E(mHi, a, b).toFixed(3)} ref~${ref}`);

const hands = ['22', '55', 'A2o', 'K2o', 'K2s', 'Q2o', 'Q5o', 'J2s', 'J7o', 'T6o', '98o', '86s', '72o', '32o', 'K9o', 'Q9o', 'A2s', 'J5o'];
for (const S of [2, 5, 10, 15, 20, 30]) {
  for (const [name, m, it] of [['ui(400,500it)', m400, 500], ['m400,5000it', m400, 5000], ['m4000,5000it', mHi, 5000]] as const) {
    t = performance.now();
    const r = solvePushFold(m as EquityMatrix, S, it as number);
    const ms = performance.now() - t;
    const x = brs(mHi, S, r.push, r.call);
    const xs = brs(m as EquityMatrix, S, r.push, r.call);
    console.log(`S=${S} ${name}: push ${pct(r.push)} call ${pct(r.call)} sbEV ${r.sbEV.toFixed(3)} mixedPush ${mixedCount(r.push)} mixedCall ${mixedCount(r.call)} exploit(own matrix) ${xs.exploit.toFixed(4)}bb exploit(vs m4000) ${x.exploit.toFixed(4)}bb ${ms.toFixed(0)}ms`);
  }
  const r = solvePushFold(mHi, S, 5000);
  console.log('   push', hands.map((h) => `${h}:${r.push[HAND_BY_LABEL.get(h)!.index]}`).join(' '));
  console.log('   call', hands.map((h) => `${h}:${r.call[HAND_BY_LABEL.get(h)!.index]}`).join(' '));
}
