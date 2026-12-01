import { rng } from './cards';
import { evaluate } from './evaluator';
import { HAND_CLASSES } from './hands';

/**
 * Heads-up push/fold Nash solver (SB shoves or folds, BB calls or folds).
 * 1) Build a 169x169 all-in equity matrix (Monte Carlo) + exact combo-blocking weights.
 * 2) Run fictitious play: each iteration both players best-respond to the other's
 *    average strategy; average strategies converge to a Nash equilibrium.
 */

export interface EquityMatrix {
  eq: Float32Array; // eq[i*169+j] = equity of class i vs class j
  w: Float32Array; // w[i*169+j] = number of non-overlapping combo pairs
}

export function buildEquityMatrix(samplesPerPair = 300, onProgress?: (p: number) => void, seed = 12345): EquityMatrix {
  const N = 169;
  const eq = new Float32Array(N * N);
  const w = new Float32Array(N * N);
  const rand = rng(seed);
  const hand = new Int32Array(7);
  const used = new Uint8Array(52);

  for (let i = 0; i < N; i++) {
    const ci = HAND_CLASSES[i].combos;
    for (let j = i; j < N; j++) {
      const cj = HAND_CLASSES[j].combos;
      // exact blocking weight
      const valid: [number, number][] = [];
      for (let a = 0; a < ci.length; a++) for (let b = 0; b < cj.length; b++) {
        const x = ci[a], y = cj[b];
        if (x[0] !== y[0] && x[0] !== y[1] && x[1] !== y[0] && x[1] !== y[1]) valid.push([a, b]);
      }
      w[i * N + j] = w[j * N + i] = valid.length;
      if (!valid.length) continue;
      let score = 0;
      for (let s = 0; s < samplesPerPair; s++) {
        const [a, b] = valid[(rand() * valid.length) | 0];
        const x = ci[a], y = cj[b];
        used.fill(0);
        used[x[0]] = used[x[1]] = used[y[0]] = used[y[1]] = 1;
        for (let k = 2; k < 7; k++) {
          let c: number;
          do c = (rand() * 52) | 0; while (used[c]);
          used[c] = 1;
          hand[k] = c;
        }
        hand[0] = x[0]; hand[1] = x[1];
        const sx = evaluate(hand, 7);
        hand[0] = y[0]; hand[1] = y[1];
        const sy = evaluate(hand, 7);
        score += sx > sy ? 1 : sx === sy ? 0.5 : 0;
      }
      const e = score / samplesPerPair;
      eq[i * N + j] = e;
      eq[j * N + i] = 1 - e;
    }
    onProgress?.((i + 1) / N);
  }
  return { eq, w };
}

export interface PushFoldResult {
  push: number[]; // SB shove frequency per class
  call: number[]; // BB call frequency per class
  sbEV: number; // SB EV in bb (relative to before posting blinds)
  stack: number;
}

export function solvePushFold(m: EquityMatrix, stack: number, iterations = 400, sb = 0.5, bb = 1): PushFoldResult {
  const N = 169;
  const push = new Float64Array(N).fill(0.5);
  const call = new Float64Array(N).fill(0.5);
  const { eq, w } = m;

  const sbPushEV = (i: number, callStrat: ArrayLike<number>) => {
    let tot = 0, ev = 0;
    for (let j = 0; j < N; j++) {
      const wt = w[i * N + j];
      if (!wt) continue;
      tot += wt;
      const c = callStrat[j];
      ev += wt * ((1 - c) * bb + c * (eq[i * N + j] * 2 * stack - stack));
    }
    return ev / tot;
  };

  for (let t = 1; t <= iterations; t++) {
    // SB best response to BB's average calling strategy
    const brPush = new Float64Array(N);
    for (let i = 0; i < N; i++) brPush[i] = sbPushEV(i, call) > -sb ? 1 : 0;
    // BB best response to SB's average shoving strategy
    const brCall = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      let tot = 0, ev = 0;
      for (let i = 0; i < N; i++) {
        const wt = w[j * N + i] * push[i];
        if (!wt) continue;
        tot += wt;
        ev += wt * (eq[j * N + i] * 2 * stack - stack);
      }
      brCall[j] = tot > 0 && ev / tot > -bb ? 1 : 0;
    }
    const a = 1 / (t + 1);
    for (let k = 0; k < N; k++) {
      push[k] += (brPush[k] - push[k]) * a;
      call[k] += (brCall[k] - call[k]) * a;
    }
  }

  // SB overall EV under final strategies
  let tot = 0, ev = 0;
  for (let i = 0; i < N; i++) {
    const combos = HAND_CLASSES[i].combos.length;
    tot += combos;
    ev += combos * (push[i] * sbPushEV(i, call) + (1 - push[i]) * -sb);
  }
  const round = (x: number) => Math.round(x * 100) / 100;
  return { push: Array.from(push, round), call: Array.from(call, round), sbEV: ev / tot, stack };
}
