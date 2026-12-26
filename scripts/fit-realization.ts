// Fits the value of a called pot (src/lib/realization.json) to the solves of scripts/measure-realization.ts (B-49).
//
//   npx vite-node scripts/fit-realization.ts [-- --dir bench/results/realize] [--write]
//
// Model (realization.ts): share(h vs x) = 1/2 + Σ_b K_b(spr)·φ_b(e) + U_role(h; spr) − U_other(x; spr), e = all-in equity, linear in the
// unknowns, which are given at the knots and interpolated in log(spr). A row of the fit is one hand class of one player in one
// scenario: his mean EV over the flops, corrected for the luck of the flop sample (his mean equity on those flops against his exact
// all-in equity), against the model's average over the opponent's range. Ridge terms keep the classes close to what their features say.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rankOf } from '../src/lib/cards';
import { vsRange, withTies } from '../src/lib/chips';
import equityMatrix from '../src/lib/equity-matrix.json';
import tieMatrix from '../src/lib/equity-ties.json';
import { HAND_CLASSES } from '../src/lib/hands';
import { loadEquityMatrix } from '../src/lib/pushfold';
import { REALIZE_BASIS, REALIZE_KNOTS, knotWeights, PotKind, RealizationData } from '../src/lib/realization';
import type { RealizeScenario } from './realize-scenarios';

const argv = process.argv.slice(2);
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const dirs = (opt('dir') ?? 'bench/results/realize').split(',');
const m = withTies(loadEquityMatrix(equityMatrix as Parameters<typeof loadEquityMatrix>[0]), tieMatrix as Parameters<typeof withTies>[1]);
/** --half: fitted on every other flop and measured on the rest, to compare models. */
const half = argv.includes('--half');
const tune = { own: +(opt('own') ?? 1), next: +(opt('next') ?? 1), step: +(opt('step') ?? 2), slope: opt('slope') };
const N = 169, K = REALIZE_KNOTS.length, B = REALIZE_BASIS.length;

// --- What a class is like, for the ridge: a class with little data follows these.
const features = HAND_CLASSES.map((c) => {
  const [r1, r2] = c.combos[0].map(rankOf);
  const hi = Math.max(r1, r2) / 12, lo = Math.min(r1, r2) / 12, gap = c.type === 'pair' ? 0 : Math.max(r1, r2) - Math.min(r1, r2);
  const s = c.type === 'suited' ? 1 : 0, p = c.type === 'pair' ? 1 : 0, near = p ? 0 : Math.max(0, 5 - gap) / 4, ace = Math.max(r1, r2) === 12 ? 1 : 0;
  return [1, p, s, near, near * s, hi, lo, hi * hi, lo * lo, hi * lo, p * hi, p * hi * hi, s * hi, ace, ace * lo, ace * s];
});
const F = features[0].length;
/** Classes one step apart in one card. */
const NEXT = HAND_CLASSES.flatMap((c, h) => HAND_CLASSES.flatMap((d, g) => (h < g && c.type === d.type && Math.abs(c.hi - d.hi) + Math.abs(c.lo - d.lo) === (c.type === 'pair' ? 2 : 1) ? [[h, g] as const] : [])));

// --- Unknowns: per knot, the basis weights, then for IP and OOP the feature weights and the classes' own part.
const perKnot = B + 2 * (F + N), P = K * perKnot;
const kIdx = (k: number, b: number) => k * perKnot + b;
const uIdx = (k: number, role: number) => k * perKnot + B + role * (F + N);

/** One fit per kind of pot (realization.ts): who raised last decides who bets into whom, which moves strong hands by 0.1–0.4 pots. */
function fit(kind: PotKind): RealizationData {
const A = new Float64Array(P * P), y = new Float64Array(P);
const row = new Float64Array(P);
const add = (target: number, weight: number) => {
  const nz: number[] = [];
  for (let i = 0; i < P; i++) if (row[i] !== 0) nz.push(i);
  for (const i of nz) { y[i] += weight * row[i] * target; for (const j of nz) A[i * P + j] += weight * row[i] * row[j]; }
};
const addU = (role: number, h: number, w: number, kw: [number, number][]) => {
  for (const [k, z] of kw) {
    const at = uIdx(k, role);
    for (let f = 0; f < F; f++) row[at + f] += w * z * features[h][f];
    row[at + F + h] += w * z;
  }
};

interface Obs { test: boolean; s: RealizeScenario; role: number; h: number; ev: number; raw: number; eq: number; inRange: boolean; w: number }
const obs: Obs[] = [];
const seen = new Map<string, number>();
for (const dir of dirs) {
  const scenarios = JSON.parse(readFileSync(`${dir}/scenarios.json`, 'utf8')) as RealizeScenario[];
  for (const s of scenarios) {
    const files = readdirSync(dir).filter((f) => f.startsWith(`${s.id}-`) && /-\d\d\.json$/.test(f) && f.length === s.id.length + 8);
    if (!files.length || (s.id.startsWith('limp') ? 'limped' : s.oopRaised ? 'oopRaised' : 'ipRaised') !== kind) continue;
    { const name = `${s.id} (spr ${(s.stack / s.pot).toFixed(1)})`; seen.set(name, (seen.get(name) ?? 0) + files.length); }
    const rs = files.map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as { hands: { n: number[]; ev: number[]; eq: number[] }[] });
    for (const player of [0, 1]) {
      const role = player === 1 ? 0 : 1, opp = s.ranges[1 - player];
      // How much more than its equity a hand's EV moves from flop to flop: the luck of the sample is taken out at this rate.
      let sxy = 0, sxx = 0;
      for (let h = 0; h < N; h++) {
        const xs = rs.map((r) => r.hands[player]).filter((x) => x.n[h]), n = xs.reduce((q, x) => q + x.n[h], 0);
        if (xs.length < 2) continue;
        const e = xs.reduce((q, x) => q + x.n[h] * x.eq[h], 0) / n, v = xs.reduce((q, x) => q + x.n[h] * x.ev[h], 0) / n;
        for (const x of xs) { sxy += x.n[h] * (x.eq[h] - e) * (x.ev[h] - v); sxx += x.n[h] * (x.eq[h] - e) ** 2; }
      }
      const slope = tune.slope ? +tune.slope : sxx > 0 ? sxy / sxx : 1;
      if (argv.includes('--slopes')) console.log(s.id, player ? 'IP' : 'OOP', 'slope', slope.toFixed(2));
      for (const test of half ? [false, true] : [false]) for (let h = 0; h < N; h++) {
        let n = 0, ev = 0, eq = 0;
        rs.forEach((r, i) => { if (half && (i % 2 === 1) !== test) return; const x = r.hands[player]; n += x.n[h]; ev += x.n[h] * x.ev[h]; eq += x.n[h] * x.eq[h]; });
        if (!n) continue;
        const eq0 = vsRange(m, h, opp)[1];
        const inRange = s.ranges[player][h] > 0.02;
        obs.push({ test, s, role, h, raw: ev / n, ev: ev / n - slope * (eq / n - eq0), eq: eq0, inRange, w: (inRange ? 1 : 0.5) * rs.length * Math.sqrt(HAND_CLASSES[h].combos.length) / 100 });
      }
    }
  }
}
const design = (s: RealizeScenario, role: number, h: number) => {
  row.fill(0);
  const kw = knotWeights(s.stack / s.pot), opp = s.ranges[role === 0 ? 0 : 1];
  let a = 0;
  for (let x = 0; x < N; x++) a += m.w[h * N + x] * opp[x];
  for (let x = 0; x < N; x++) {
    const w = (m.w[h * N + x] * opp[x]) / a;
    if (!(w > 0)) continue;
    const e = m.eq[h * N + x];
    for (const [k, z] of kw) REALIZE_BASIS.forEach((f, b) => { row[kIdx(k, b)] += w * z * f(e); });
    addU(1 - role, x, -w, kw);
  }
  addU(role, h, 1, kw);
  // SPR 0 is an all-in: the part of the interpolation that belongs to it is the equity itself.
  return 0.5;
};
for (const o of obs) if (!o.test) { const base = design(o.s, o.role, o.h) + zeroPart(o); add(o.ev - base, o.w); }
function zeroPart(o: { s: RealizeScenario; eq: number }) { return (1 - knotWeights(o.s.stack / o.s.pot).reduce((q, [, z]) => q + z, 0)) * (o.eq - 0.5); }

// --- Ridge: a class's own part is small; every weight changes slowly from knot to knot.
const ridge = (i: number, v: number) => { A[i * P + i] += v; };
for (let k = 0; k < K; k++) {
  for (let b = 0; b < B; b++) ridge(kIdx(k, b), 0.01);
  y[kIdx(k, 0)] += 0.01; // without data: the equity
  for (const role of [0, 1]) for (let i = 0; i < F + N; i++) ridge(uIdx(k, role) + i, i < F ? 0.02 : tune.own);
  // a kicker one lower or higher changes little
  if (tune.next) for (const role of [0, 1]) for (const [h, g] of NEXT) {
    const a = uIdx(k, role) + F + h, b = uIdx(k, role) + F + g;
    A[a * P + a] += tune.next; A[b * P + b] += tune.next; A[a * P + b] -= tune.next; A[b * P + a] -= tune.next;
  }
  if (k + 1 < K) for (let i = 0; i < perKnot; i++) {
    const a = k * perKnot + i, b = a + perKnot, v = i < B ? 0.05 : i < B + F || (i >= B + F + N && i < B + 2 * F + N) ? 0.05 : tune.step;
    A[a * P + a] += v; A[b * P + b] += v; A[a * P + b] -= v; A[b * P + a] -= v;
  }
}
// --- Cholesky
const L = A;
for (let j = 0; j < P; j++) {
  for (let i = j; i < P; i++) {
    let s = L[i * P + j];
    for (let k = 0; k < j; k++) s -= L[i * P + k] * L[j * P + k];
    if (i === j) { if (!(s > 0)) throw new Error('singular'); L[i * P + i] = Math.sqrt(s); } else L[i * P + j] = s / L[j * P + j];
  }
}
const q = y.slice();
for (let i = 0; i < P; i++) { let s = q[i]; for (let k = 0; k < i; k++) s -= L[i * P + k] * q[k]; q[i] = s / L[i * P + i]; }
for (let i = P - 1; i >= 0; i--) { let s = q[i]; for (let k = i + 1; k < P; k++) s -= L[k * P + i] * q[k]; q[i] = s / L[i * P + i]; }

// --- Report
const groups = new Map<string, { e2: number; b2: number; mean: number; w: number }>();
if (half) {
  const sum = [0, 1].map(() => [0, 0, 0]), bins = new Map<string, number[]>();
  for (const o of obs) if (o.test) {
    const p = design(o.s, o.role, o.h) + zeroPart(o) + row.reduce((s, x, i) => s + x * q[i], 0), g = sum[+o.inRange];
    const bk = `${o.inRange ? 'in ' : 'out'} ${o.role ? 'OOP' : 'IP '} eq ${(Math.floor(o.eq * 10) / 10).toFixed(1)}`, bg = bins.get(bk) ?? [0, 0, 0]; bg[0] += o.w * (p - o.ev); bg[1] += o.w * o.ev; bg[2] += o.w; bins.set(bk, bg);
    g[0] += o.w * (p - o.ev) ** 2; g[1] += o.w * (p - o.ev); g[2] += o.w;
  }
  console.log(kind, 'HOLDOUT rms in range', Math.sqrt(sum[1][0] / sum[1][2]).toFixed(4), 'outside', Math.sqrt(sum[0][0] / sum[0][2]).toFixed(4), 'bias', (sum[1][1] / sum[1][2]).toFixed(4), (sum[0][1] / sum[0][2]).toFixed(4));
  for (const [k, [b, v, w]] of [...bins].sort()) if (w > 3) console.log(kind, k, 'measured', (v / w).toFixed(3), 'error', (b / w).toFixed(3), 'weight', w.toFixed(0));
}
for (const o of obs) {
  if (!o.inRange || o.test) continue;
  const p = design(o.s, o.role, o.h) + zeroPart(o) + row.reduce((s, x, i) => s + x * q[i], 0);
  const key = `${o.s.id} ${o.role === 0 ? 'IP' : 'OOP'}`, g = groups.get(key) ?? { e2: 0, b2: 0, mean: 0, w: 0 }, w = o.s.ranges[o.role === 0 ? 1 : 0][o.h] * HAND_CLASSES[o.h].combos.length;
  g.e2 += w * (p - o.ev) ** 2; g.b2 += w * (o.eq - o.ev) ** 2; g.mean += w * (p - o.ev); g.w += w;
  groups.set(key, g);
}
for (const [k, n] of seen) console.log(k, n, 'flops');
console.log('rms error of the share of the pot (in brackets: with the equity alone), mean error');
for (const [k, g] of groups) console.log(k.padEnd(22), Math.sqrt(g.e2 / g.w).toFixed(3), `(${Math.sqrt(g.b2 / g.w).toFixed(3)})`, (g.mean / g.w).toFixed(3));
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
return {
  basis: REALIZE_KNOTS.map((_, k) => REALIZE_BASIS.map((_f, b) => r4(q[kIdx(k, b)]))),
  ip: REALIZE_KNOTS.map((_, k) => features.map((f, h) => r4(f.reduce((s, x, i) => s + x * q[uIdx(k, 0) + i], 0) + q[uIdx(k, 0) + F + h]))),
  oop: REALIZE_KNOTS.map((_, k) => features.map((f, h) => r4(f.reduce((s, x, i) => s + x * q[uIdx(k, 1) + i], 0) + q[uIdx(k, 1) + F + h]))),
};
}
const data: Record<PotKind, RealizationData> = { ipRaised: fit('ipRaised'), oopRaised: fit('oopRaised'), limped: fit('limped') };
for (const [name, d] of Object.entries(data)) {
  console.log(name);
  d.basis.forEach((b, k) => console.log(`spr ${REALIZE_KNOTS[k]}: basis ${b.join(' ')}`));
  for (const l of ['AA', 'KK', 'TT', '55', 'AKs', 'AKo', 'A5s', 'KQo', 'JTs', '87s', '54s', 'K9o', 'T8o', 'J4o', '72o']) {
    const h = HAND_CLASSES.findIndex((c) => c.label === l);
    console.log(l.padEnd(4), 'IP', d.ip.map((u) => u[h].toFixed(2)).join(' '), ' OOP', d.oop.map((u) => u[h].toFixed(2)).join(' '));
  }
}
if (argv.includes('--write')) writeFileSync('src/lib/realization.json', JSON.stringify(data) + '\n');
