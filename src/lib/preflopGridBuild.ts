// Builder of the shipped preflop grid (docs/PREFLOP.md §8.2 / §8.3 / §8.6): quantization + reach-sparse encoding of a
// solved opener, one grid file, the solver fingerprint and the gridId, and the sanity dashboard / §5.4 bands over the
// decoded files. Used by scripts/build-preflop.ts and the tests only — never imported by the app (no Node APIs here,
// so src typechecks without Node types).
import { HAND_BY_LABEL, HAND_CLASSES } from './hands';
import { positionLabels, TieEquityMatrix } from './chips';
import { largestRemainder } from './num';
import {
  PREFLOP_DISPLAY_EPS, PREFLOP_REACH_EPS, PREFLOP_SEAT_NODES, PREFLOP_SLIVER_EV, PREFLOP_SLIVER_FREQ, PREFLOP_TARGET,
  PreflopGame, PreflopNodeSolution, PreflopOpenerResult, PreflopProfile, PREFLOP_CALL_NODES, solvePreflopOpener,
} from './preflop';
import {
  canonicalPreflop, decodeOpener, evaluateDecoded, fnv1a64, PF_GRID, PREFLOP_GRID_FORMAT, PREFLOP_GRID_QUANT, preflopGridFileName, PreflopGridFile,
  PreflopGridOpener, preflopGridRef, walkGridOpener,
} from './preflopGrid';

/** Build target (bb per reach of the opener) and iteration cap of the shipped grid (§8.3). */
export const PREFLOP_BUILD_TARGET = 0.001;
export const PREFLOP_BUILD_CAP = 4000;
/** Weights of the iterations in the average the grid was built with (preflop.ts solvePreflopOpener). */
export const PREFLOP_BUILD_AVERAGING = 1;
/** Tightest re-solve target when the decoded profile misses PREFLOP_TARGET (else the build fails). */
export const PREFLOP_BUILD_MIN_TARGET = 0.00025;

// ---------------------------------------------------------------------------------------------
// Ids: solver fingerprint (staleness) and content hash (directory)
// ---------------------------------------------------------------------------------------------

export { fnv1a64 };

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * Solver fingerprint (§8.3): probe sub-games at a FIXED iteration count (no target), hashed over every node's
 * frequencies and EVs rounded to 1e-6 (robust to last-bit float noise):
 * - 6-max classic 0.125 open 2.2 30bb CO (n-dependent dead money, 3-bets, single-raised and 3-bet pots, cold calls, 4-bet jams);
 * - HU BB ante open 2 25bb;
 * - 9-max BB ante open 2 40bb SB (QA P3-1b R-1: the SB open size rule);
 * - 6-max no ante open 2.5 60bb HJ (deep: 4-bets to size).
 */
export function preflopFingerprint(m: TieEquityMatrix): string {
  const probes: [PreflopGame, number][] = [
    [{ n: 6, stackBb: 30, ante: { type: 'classic', amount: 0.125 }, openBb: 2.2 }, 2],
    [{ n: 2, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0],
    [{ n: 9, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 7],
    [{ n: 6, stackBb: 60, ante: { type: 'none', amount: 0 }, openBb: 2.5 }, 1],
    // A short-stack SRP (SPR ≈ 2.2): the probes above never reached a single-raised pot below SPR 3 (QA B-44a P-1).
    [{ n: 8, stackBb: 15, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0],
    // The SB's limp (B-46), in and out of position.
    [{ n: 9, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true }, 7],
    [{ n: 2, stackBb: 40, ante: { type: 'classic', amount: 0.125 }, openBb: 2, sbLimp: true }, 0],
  ];
  const parts: string[] = [];
  const q = (a: ArrayLike<number>) => Array.from(a, (x) => String(Math.round(x * 1e6))).join(',');
  for (const [g, k] of probes) {
    const r = solvePreflopOpener(m, g, k, { target: 0, maxIterations: 40, averaging: PREFLOP_BUILD_AVERAGING });
    const nodes = [r.open, ...PREFLOP_SEAT_NODES.flatMap((key) => r[key]), ...PREFLOP_CALL_NODES.flatMap((key) => r.calls[key].flat())];
    for (const s of nodes) parts.push(s ? `${s.actions.join('/')}|${s.sizes.join('/')}|${s.freq.map(q).join('|')}|${s.ev.map(q).join('|')}` : '-');
  }
  return fnv1a64(parts.join(';'));
}

/**
 * The solver-side grid id (10 hex; file headers' `gridId`, PREFLOP_GRID_FINGERPRINT): fingerprint + format + build
 * policy (build target / cap / tightest re-solve target, the on-demand target the decoded profile must meet, the
 * publishing thresholds) + quant + grid dimensions. Staleness check only: the served directory is named by
 * gridContentId.
 */
export function gridIdOf(fingerprint: string): string {
  return fnv1a64(JSON.stringify([
    fingerprint, PREFLOP_GRID_FORMAT, PREFLOP_BUILD_TARGET, PREFLOP_BUILD_CAP, PREFLOP_BUILD_MIN_TARGET, PREFLOP_TARGET,
    PREFLOP_REACH_EPS, PREFLOP_DISPLAY_EPS, PREFLOP_SLIVER_FREQ, PREFLOP_SLIVER_EV, PREFLOP_GRID_QUANT, PF_GRID,
  ])).slice(0, 10);
}

/**
 * The directory name of a built grid (PREFLOP_GRID_ID; QA P3-1b R-4 / perf F-2): 10 hex of a hash over every file's
 * name and bytes, sorted by name. The files are served `immutable`, so any change of their bytes must change the URL.
 */
export function gridContentId(files: [name: string, text: string][]): string {
  const sorted = [...files].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return fnv1a64(sorted.map(([name, text]) => `${name}\u0000${text}`).join('\u0000')).slice(0, 10);
}

// ---------------------------------------------------------------------------------------------
// Encoding (§8.2)
// ---------------------------------------------------------------------------------------------

/** Largest-remainder rounding of a strategy row to units of 1/200 summing to exactly 200 (ties: first action). */
export function quantizeRow(f: ArrayLike<number>): number[] {
  let tot = 0;
  for (let a = 0; a < f.length; a++) tot += Math.max(0, f[a]);
  const raw = Array.from(f, (x) => (tot > 0 ? (Math.max(0, x) / tot) * PREFLOP_GRID_QUANT : 0));
  if (!(tot > 0)) raw[0] = PREFLOP_GRID_QUANT;
  return largestRemainder(raw, PREFLOP_GRID_QUANT, (a, b) => a - b);
}

const toBase64 = (bytes: number[]): string => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  return btoa(bin);
};

/** The `data` of a solved opener (game `g`): quantized rows of the stored classes, action-major per infoset, base64. */
export function encodeOpener(g: PreflopGame, res: PreflopOpenerResult): string {
  const bytes: number[] = [];
  walkGridOpener(g, res.k, (inf, stored) => {
    const { key, actions } = inf;
    const node: PreflopNodeSolution | null = 'c' in inf ? res.calls[inf.key][inf.c][inf.i] : inf.key === 'open' ? res.open : res[inf.key][inf.j];
    if (!node || node.actions.join() !== actions.join()) throw new Error(`encodeOpener: ${key} does not match the layout`);
    const units = actions.map(() => new Uint8Array(169));
    for (const h of stored) quantizeRow(node.freq.map((f) => f[h])).forEach((u, a) => { units[a][h] = u; });
    for (let a = 0; a < actions.length - 1; a++) for (const h of stored) bytes.push(units[a][h]);
    return units;
  });
  return toBase64(bytes);
}

/** One grid file: its name, the solved game and the openers it holds. */
export interface GridFileSpec { name: string; game: PreflopGame; openers: number[] }

/** The 189 files (§8.1): per (open, stack) ring × {bb1, none}, hu × 3 antes, classic 6 / 7 / 8 / 9-max. */
export function gridFileSpecs(): GridFileSpec[] {
  const out: GridFileSpec[] = [];
  for (const openBb of PF_GRID.opens) {
    for (const stackBb of PF_GRID.stacks) {
      for (const a of PF_GRID.antes) {
        const ante = { type: a.type, amount: a.amount };
        const ns = a.type === 'classic' ? [2, 6, 7, 8, 9] : [2, 9];
        for (const n of ns) {
          const game: PreflopGame = { n, stackBb, ante, openBb };
          out.push({ name: preflopGridFileName(game), game, openers: Array.from({ length: n - 1 }, (_, k) => k) });
        }
      }
    }
  }
  return out;
}

/** Relative build cost of a file (LPT scheduling): Σ over openers of (responders + 1), plus LIMP_COST for the SB's limp sub-game, × stack factor. */
const LIMP_COST = 6;
export const gridFileCost = (s: GridFileSpec): number =>
  s.openers.reduce((a, k) => a + (s.game.n - k), LIMP_COST) * (1 + s.game.stackBb / 30);

export interface OpenerBuildStats { file: string; k: number; iterations: number; exploitability: number; decodedExploitability: number; target: number; ms: number }

const header = (g: PreflopGame, gridId: string, fingerprint: string, openers: PreflopGridOpener[]): PreflopGridFile => ({
  format: PREFLOP_GRID_FORMAT,
  gridId,
  solver: { fingerprint, buildTarget: PREFLOP_BUILD_TARGET, quant: PREFLOP_GRID_QUANT },
  game: { n: g.n, stackBb: g.stackBb, ante: { type: g.ante.type, amount: g.ante.amount }, openBb: g.openBb },
  openers,
});

/**
 * Builds one grid file (deterministic JSON string, no timestamps). Each opener is solved to the build target; the
 * builder decodes its own output with the runtime loader and, when the decoded profile is above PREFLOP_TARGET,
 * re-solves at half the target (down to PREFLOP_BUILD_MIN_TARGET). A capped solve or a still-failing opener throws. The SB
 * is the last opener and comes twice: raise or fold, then with the limp.
 */
export function buildGridFile(m: TieEquityMatrix, spec: GridFileSpec, gridId: string, fingerprint: string, onOpener?: (s: OpenerBuildStats) => void): string {
  const openers: PreflopGridOpener[] = [];
  const jobs = [...spec.openers.map((k) => ({ k, limp: false })), { k: spec.game.n - 2, limp: true }];
  for (const { k, limp } of jobs) {
    const game: PreflopGame = limp ? { ...spec.game, sbLimp: true } : spec.game;
    const t0 = performance.now();
    for (let target = PREFLOP_BUILD_TARGET; ; target /= 2) {
      const res = solvePreflopOpener(m, game, k, { target, maxIterations: PREFLOP_BUILD_CAP, averaging: PREFLOP_BUILD_AVERAGING });
      if (!res.converged && res.iterations < PREFLOP_BUILD_CAP && target > PREFLOP_BUILD_MIN_TARGET) continue; // lifted above the target by the last clean-up
      // At the tightest target the clean-up may leave it a hair above: good enough while it is within the build target.
      if (!res.converged && res.exploitability > PREFLOP_BUILD_TARGET) throw new Error(`${spec.name} k=${k}: hit the cap (${res.iterations} iterations, exploitability ${res.exploitability})`);
      const data = encodeOpener(game, res);
      const entry: PreflopGridOpener = { k, ...(limp ? { limp: true as const } : {}), iterations: res.iterations, exploitability: r6(res.exploitability), decodedExploitability: 0, checksum: fnv1a64(data), data };
      const dec = evaluateDecoded(m, decodeOpener(header(spec.game, gridId, fingerprint, [entry]), k, gridId, limp));
      if (dec.exploitability <= PREFLOP_TARGET) {
        entry.decodedExploitability = r6(dec.exploitability);
        openers.push(entry);
        onOpener?.({ file: spec.name, k, iterations: res.iterations, exploitability: res.exploitability, decodedExploitability: dec.exploitability, target, ms: performance.now() - t0 });
        break;
      }
      if (target / 2 < PREFLOP_BUILD_MIN_TARGET) throw new Error(`${spec.name} k=${k}: decoded exploitability ${dec.exploitability} > ${PREFLOP_TARGET} at target ${target}`);
    }
  }
  return JSON.stringify(header(spec.game, gridId, fingerprint, openers)) + '\n';
}

// ---------------------------------------------------------------------------------------------
// Sanity dashboard and §5.4 bands over decoded files (§8.6; no solving, no EVs)
// ---------------------------------------------------------------------------------------------

const COMBOS = HAND_CLASSES.map((h) => h.combos.length);
/** % of the 1326 hands of a weight per class (sum of rows of a node). */
export const pctOfRows = (...rows: ArrayLike<number>[]): number => {
  let s = 0;
  for (let h = 0; h < 169; h++) for (const r of rows) s += COMBOS[h] * r[h];
  return (s / 1326) * 100;
};
const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;

/** Decoded strategies of an n-max table's opener k (served from its file; seats in n-max positions). */
export interface ServedOpener { open: PreflopProfile['open']; vsRaise: (ArrayLike<number>[] | null)[]; vsRaiseActions: (string[] | null)[] }

/**
 * A memoized getter of the decoded opener k of an n-max table from the loaded files (`files`: name → parsed JSON).
 * Ring files are remapped (seat j of the n-max table = seat j + 9 − n of the file).
 */
export function servedOpeners(files: Map<string, unknown>, fingerprint: string): (g: PreflopGame, k: number) => ServedOpener {
  const memo = new Map<string, ServedOpener>();
  return (g, k) => {
    const ref = preflopGridRef(g, k);
    if (!ref) throw new Error(`servedOpeners: ${preflopGridFileName(g)} k=${k} is off the grid`);
    const { file: name, kFile } = ref;
    const c = canonicalPreflop(g, k), limp = c.game.sbLimp === true;
    const key = `${name}|${kFile}|${g.n}|${limp}`;
    let o = memo.get(key);
    if (!o) {
      const d = decodeOpener(files.get(name), kFile, fingerprint, limp);
      const { shift } = c;
      o = { open: d.profile.open, vsRaise: d.profile.vsRaise.slice(shift), vsRaiseActions: d.actions.vsRaise.slice(shift) };
      memo.set(key, o);
    }
    return o;
  };
}

const rfi = (o: ServedOpener) => 100 - pctOfRows(o.open[0]);
/** Responder j's defence (call + 3-bet + jam) vs the opener, and its parts, in % of hands. */
const defence = (o: ServedOpener, j: number) => {
  const rows = o.vsRaise[j];
  const acts = o.vsRaiseActions[j] ?? [];
  const part = (a: string) => (rows && acts.includes(a) ? pctOfRows(rows[acts.indexOf(a)]) : 0);
  return { all: rows ? 100 - pctOfRows(rows[0]) : 0, call: part('call'), threeBet: part('raise'), jam: part('allin') };
};

const f1 = (x: number) => x.toFixed(1);

/**
 * Bands of the shipped BB ante 1bb / open 2bb 8-max openers at every grid stack (15 → 60bb), from published solutions and
 * the B-47 / B-49 checks (docs/PREFLOP.md §5.4): AA / KK played ≥ 99% from every position, 72o UTG ≤ 1%, RFI non-decreasing
 * UTG → BTN (1 pt); UTG RFI in [13, 25]% and BTN in [38, 58]% at 25–40bb; the BTN opens 87s and 76s from 40bb; BB defence vs
 * the BTN in [70, 93]% from 20bb ([70, 99]% from 40bb: wider than published, docs/PREFLOP.md §2.1) and [60, 85]% below, above vs UTG, which is in [35, 75]%; the BB folds 72o vs the
 * BTN; few cold calls right behind UTG and more on the BTN; at 60bb a reshove over the open ≤ 5%. Returns the failures (empty = pass).
 */
export function gridBandFailures(files: Map<string, unknown>, fingerprint: string): string[] {
  const fails: string[] = [];
  const served = servedOpeners(files, fingerprint);
  for (const S of PF_GRID.stacks) {
    const g: PreflopGame = { n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 };
    const os = Array.from({ length: 7 }, (_, k) => served(g, k));
    const p = os.map(rfi);
    const band = (what: string, x: number, lo: number, hi: number) => { if (x < lo || x > hi) fails.push(`${S}bb: ${what} ${f1(x)}% outside [${lo}, ${hi}]`); };
    os.forEach((o, k) => {
      for (const l of ['AA', 'KK']) if (100 * (1 - o.open[0][idx(l)]) < 99) fails.push(`${S}bb: ${l} played < 99% from k=${k}`);
    });
    if (100 * (1 - os[0].open[0][idx('72o')]) > 1) fails.push(`${S}bb: 72o UTG played > 1%`);
    for (let k = 1; k < 6; k++) if (p[k] < p[k - 1] - 1) fails.push(`${S}bb: RFI decreases ${k - 1}→${k} (${f1(p[k - 1])} → ${f1(p[k])})`);
    if (S >= 25 && S <= 40) { band('UTG RFI', p[0], 13, 25); band('BTN RFI', p[5], 38, 58); }
    if (S >= 40) for (const l of ['87s', '76s']) if (os[5].open[0][idx(l)] > 0.5) fails.push(`${S}bb: the BTN folds ${l}`);
    const vsBtn = defence(os[5], 7), vsUtg = defence(os[0], 7).all;
    band('BB defence vs BTN', vsBtn.all, S >= 20 ? 70 : 60, S >= 40 ? 99 : S >= 20 ? 93 : 85);
    band('BB defence vs UTG', vsUtg, 35, 75);
    if (!(vsBtn.all > vsUtg)) fails.push(`${S}bb: BB defence vs BTN ${f1(vsBtn.all)}% ≤ vs UTG ${f1(vsUtg)}%`);
    // At 1bb to win 4.5 the worst hands are near zero, and from 50bb their value after the flop makes a call as good as a fold.
    if (S <= 40 && os[5].vsRaise[7]![0][idx('72o')] < 0.8) fails.push(`${S}bb: BB vs BTN folds 72o < 80%`);
    if (S < 20) {
      const hu = defence(served({ ...g, n: 2 }, 0), 1).all;
      if (hu < 70) fails.push(`${S}bb: HU BB defence vs the min-raise ${f1(hu)}% < 70%`);
    }
    if (S >= 25) { band('UTG+1 cold calls of UTG', defence(os[0], 1).call, 0, 15); band('BTN cold calls of the CO', defence(os[4], 5).call, 5, 35); }
    if (S === 60) for (const [name, o, j] of [['BB vs BTN', os[5], 7], ['BTN vs CO', os[4], 5], ['SB vs BTN', os[5], 6]] as const) band(`${name} reshove`, defence(o, j).jam, 0, 5);
    // The SB with a limp (B-46): plays more hands than raise-or-fold and limps a good part of them; AA / KK never fold.
    for (const n of [8, 2]) {
      const raiseOnly = served({ ...g, n }, n - 2), limp = served({ ...g, n, sbLimp: true }, n - 2);
      const who = `${S}bb ${n === 2 ? 'HU' : 'SB'} with a limp`, share = pctOfRows(limp.open[1]);
      if (rfi(limp) < rfi(raiseOnly)) fails.push(`${who}: plays ${f1(rfi(limp))}% < ${f1(rfi(raiseOnly))}% without`);
      if (share < 15 || share > 90) fails.push(`${who}: limps ${f1(share)}%, outside [15, 90]`);
      for (const l of ['AA', 'KK']) if (100 * limp.open[0][idx(l)] > 1) fails.push(`${who}: folds ${l}`);
    }
  }
  return fails;
}

/**
 * The sanity dashboard (§8.6) as text lines: per ante × open × table at 25 and 40bb the RFI % per position, the BB
 * defence vs every opener (call / 3-bet / jam), SB vs BTN (3-bet + jam); the reshove share over a 2bb open at 20 / 25
 * / 40 / 60bb; and the trend checks (RFI no narrower with antes than without, BB defence vs 2.5bb ≤ vs 2bb + 1 pt, jam
 * share of the RFI non-increasing in stack, 1 pt tolerance). `warnings` lists inverted trends; `blocking` the ones that
 * fail the build (the SB opener's jam share, QA B-44a P-2).
 */
export function gridDashboard(files: Map<string, unknown>, fingerprint: string): { lines: string[]; warnings: string[]; blocking: string[] } {
  const lines: string[] = [];
  const warnings: string[] = [];
  const blocking: string[] = [];
  const game = (n: number, a: (typeof PF_GRID.antes)[number], openBb: number, stackBb: number): PreflopGame => ({ n, stackBb, ante: { type: a.type, amount: a.amount }, openBb });
  const served = servedOpeners(files, fingerprint);
  const openersOf = (g: PreflopGame) => Array.from({ length: g.n - 1 }, (_, k) => served(g, k));
  for (const S of [25, 40]) {
    lines.push(`=== ${S}bb ===`);
    for (const a of PF_GRID.antes) {
      for (const o of PF_GRID.opens) {
        for (const n of PF_GRID.tables) {
          const g = game(n, a, o, S);
          const os = openersOf(g);
          const L = positionLabels(n);
          const bb = n - 1;
          const head = `${a.tag} o${o} ${n === 2 ? 'HU' : `${n}max`}`.padEnd(18);
          lines.push(`${head} RFI   ${os.map((x, k) => `${L[k]} ${f1(rfi(x))}`).join(' · ')}`);
          lines.push(`${''.padEnd(18)} BBdef ${os.map((x, k) => { const d = defence(x, bb); return `${L[k]} ${f1(d.all)} (${f1(d.call)}/${f1(d.threeBet)}/${f1(d.jam)})`; }).join(' · ')}`);
          if (n >= 3) {
            const d = defence(os[n - 3], n - 2);
            lines.push(`${''.padEnd(18)} SB vs BTN 3-bet ${f1(d.threeBet)} + jam ${f1(d.jam)}`);
          }
          const l = served({ ...g, sbLimp: true }, n - 2);
          lines.push(`${''.padEnd(18)} SB with limp ${f1(rfi(l))} (limp ${f1(pctOfRows(l.open[1]))} / raise ${f1(pctOfRows(l.open[2]))} / jam ${f1(pctOfRows(l.open[3]))})`);
        }
      }
    }
  }
  lines.push('=== reshove (jam %) over a 2bb open: BB vs BTN · BTN vs CO · SB vs BTN ===');
  for (const a of PF_GRID.antes) {
    for (const n of [9, 8, 7, 6]) {
      const cells = [20, 25, 40, 60].map((S) => {
        const os = openersOf(game(n, a, 2, S));
        return `${S}bb ${f1(defence(os[n - 3], n - 1).jam)} · ${f1(defence(os[n - 4], n - 3).jam)} · ${f1(defence(os[n - 3], n - 2).jam)}`;
      });
      lines.push(`${`${a.tag} ${n}max`.padEnd(14)} ${cells.join(' | ')}`);
    }
  }
  // Trend checks over every table / open / stack.
  let checks = 0;
  const none = PF_GRID.antes.find((x) => x.type === 'none')!;
  for (const n of PF_GRID.tables) {
    for (const o of PF_GRID.opens) {
      for (const S of PF_GRID.stacks) {
        const base = openersOf(game(n, none, o, S)).map(rfi);
        for (const a of PF_GRID.antes) {
          if (a === none) continue;
          openersOf(game(n, a, o, S)).map(rfi).forEach((p, k) => {
            checks++;
            if (p < base[k] - 1) warnings.push(`RFI narrower with ${a.tag} than without: ${n}max o${o} ${S}bb k=${k} ${f1(p)} < ${f1(base[k])}`);
          });
        }
      }
    }
    for (const a of PF_GRID.antes) {
      for (const S of PF_GRID.stacks) {
        const d2 = openersOf(game(n, a, 2, S)), d25 = openersOf(game(n, a, 2.5, S));
        d2.forEach((x, k) => {
          checks++;
          const v2 = defence(x, n - 1).all, v25 = defence(d25[k], n - 1).all;
          if (v25 > v2 + 1) warnings.push(`BB defence vs 2.5bb above vs 2bb + 1: ${a.tag} ${n}max ${S}bb k=${k} ${f1(v25)} > ${f1(v2)}`);
        });
      }
      for (const o of PF_GRID.opens) {
        // Jam share of the RFI (QA P3-1b P-8: the share, as specified, not the absolute jam %), in points of the RFI.
        const shares = PF_GRID.stacks.map((S) => openersOf(game(n, a, o, S)).map((x) => { const r = rfi(x); return r > 0 ? (100 * pctOfRows(x.open[2])) / r : 0; }));
        for (let i = 1; i < shares.length; i++) {
          shares[i].forEach((j, k) => {
            checks++;
            if (j > shares[i - 1][k] + 1) {
              const w = `jam share of the RFI rises with the stack: ${a.tag} ${n}max o${o} k=${k} ${PF_GRID.stacks[i - 1]}→${PF_GRID.stacks[i]}bb ${f1(shares[i - 1][k])} → ${f1(j)}`;
              warnings.push(w);
              // The SB opener's trend blocks (QA B-44a P-2: its inversion came from the SRP stack-off bug). From 40bb the SB jams a few hands
              // that raise and shove equally well (within 0.02bb): 3 points up or down there are no trend.
              if (k === n - 2 && (PF_GRID.stacks[i] <= 40 || j > shares[i - 1][k] + 3)) blocking.push(w);
            }
          });
        }
      }
    }
  }
  lines.push(`=== trend checks: ${checks - warnings.length}/${checks} pass ===`);
  return { lines, warnings, blocking };
}
