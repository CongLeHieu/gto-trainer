// Shipped preflop grid (B-43, docs/PREFLOP.md §8): the standard settings solved offline (scripts/build-preflop.ts) and
// shipped as one small JSON file per (table, ante, open, stack). Pure: the grid, file names, the dedup across table
// sizes and the strategy encoding. The loader is shippedPreflop.ts (worker side).
//
// Encoding (PREFLOP.md §8.1): strategies only (EVs are recomputed on load by solvePreflopOpener(…, { fixed })), each
// class row quantized to 1/GRID_QUANT with the largest-remainder method (the integers sum to GRID_QUANT, so the last
// action is implied: one byte per action − 1; a pure row is one byte, GRID_QUANT + 1 + its action). Classes that never reach a node are not stored ("reach-sparse") and decode
// to fold: the opener's vs 3-bet / vs responder jam rows of classes whose (quantized) raise frequency is 0, and a
// responder's vs 4-bet jam rows of classes whose (quantized) 3-bet frequency is 0. Their strategy never affects any EV.
// Bytes are base64 in the JSON.
//
// Dedup (QA P3-1a F-7, PREFLOP.md §5.3): with a BB ante or no ante, opener k's sub-game depends only on the seats behind
// it, so the 6/7/8-max sub-games are served from the 9-max file (opener k ↔ k + 9 − n, seats shifted the same way).
// Classic antes put n antes in the pot, so every table size has its own files.
import { PreflopFreqs, PreflopGame, PreflopOpenerResult, preflopSizes, REALIZATION } from './preflop';
import type { Ante } from './tournament';

const N = 169;

/** Bump when the solver, the tree or the encoding changes (old files are then rejected and must be rebuilt). */
export const GRID_VERSION = 1;
export const GRID_TABLES = [9, 8, 7, 6, 2];
export const GRID_ANTES: Ante[] = [{ type: 'bb', amount: 1 }, { type: 'classic', amount: 0.125 }, { type: 'none', amount: 0 }];
export const GRID_OPENS = [2, 2.2, 2.5];
export const GRID_STACKS = [15, 20, 25, 30, 40, 50, 60];
/** Exploitability target of the offline solves (bb per reach of the opener); tighter than the on-demand 0.002. */
export const GRID_TARGET = 0.001;
export const GRID_QUANT = 200;

/** One opener of a grid file. */
export interface GridOpener {
  k: number;
  /** Exploitability of the solve (before quantization), of the shipped strategies, and the solve's iterations. */
  expl: number;
  qexpl: number;
  it: number;
  /** base64 strategy bytes (see the header comment). */
  s: string;
}

export interface GridFile {
  v: number;
  target: number;
  quant: number;
  realization: typeof REALIZATION;
  game: { n: number; stackBb: number; ante: Ante; openBb: number };
  openers: GridOpener[];
}

const sameAnte = (a: Ante, b: Ante) => a.type === b.type && a.amount === b.amount;

export const gridFileName = (g: Pick<PreflopGame, 'n' | 'ante' | 'openBb' | 'stackBb'>): string =>
  `pf-${g.n}-${g.ante.type}-${g.ante.amount}-o${g.openBb}-s${g.stackBb}`;

/** Every file of the grid (deduplicated), as the games they were solved for. */
export function gridGames(): PreflopGame[] {
  return GRID_TABLES.flatMap((n) => GRID_ANTES.filter((ante) => ante.type === 'classic' || n === 9 || n === 2).flatMap((ante) =>
    GRID_OPENS.flatMap((openBb) => GRID_STACKS.map((stackBb) => ({ n, stackBb, ante: { ...ante }, openBb })))));
}

/**
 * Where opener k of game g is shipped: the file and the opener / seat shift in it; null when g is not a grid game
 * (another stack, ante amount, open size, a custom realization model or tree option).
 */
export function gridSource(g: PreflopGame, k: number): { file: string; k: number; shift: number } | null {
  if (g.realization !== undefined || g.allowRaise === false || (g.flats ?? 'bb') !== 'bb') return null;
  if (!GRID_TABLES.includes(g.n) || !GRID_OPENS.includes(g.openBb) || !GRID_STACKS.includes(g.stackBb)) return null;
  if (!GRID_ANTES.some((a) => sameAnte(a, g.ante)) || !(Number.isInteger(k) && k >= 0 && k <= g.n - 2)) return null;
  const shift = g.ante.type !== 'classic' && g.n !== 2 ? 9 - g.n : 0;
  return { file: gridFileName({ ...g, n: g.n + shift }), k: k + shift, shift };
}

type NodeKey = Exclude<keyof PreflopFreqs, 'open'>;
interface Shape { key: 'open' | NodeKey; j: number; nA: number }

/** The nodes of opener k's sub-game in file order, with their action counts (as solvePreflopOpener builds them). */
function shapes(g: PreflopGame, k: number): Shape[] {
  const { threeBet } = preflopSizes(g, k);
  const out: Shape[] = [{ key: 'open', j: k, nA: 3 }];
  for (let j = k + 1; j < g.n; j++) {
    const has3 = threeBet[j] !== null;
    out.push({ key: 'vsJam', j, nA: 2 }, { key: 'vsRaise', j, nA: 2 + (j === g.n - 1 ? 1 : 0) + (has3 ? 1 : 0) });
    if (has3) out.push({ key: 'vs3bet', j, nA: 3 }, { key: 'vs4bet', j, nA: 2 });
    out.push({ key: 'vsResponderJam', j, nA: 2 });
  }
  return out;
}

/** Largest-remainder quantization of one class row (frequencies summing to 1) to integers summing to GRID_QUANT. */
export function quantizeRow(f: number[]): number[] {
  const raw = f.map((x) => Math.max(0, x) * GRID_QUANT);
  const q = raw.map(Math.floor);
  let left = GRID_QUANT - q.reduce((a, b) => a + b, 0);
  const order = raw.map((x, a) => [x - q[a], a]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let i = 0; left > 0; i = (i + 1) % order.length, left--) q[order[i][1]]++;
  return q;
}

const RESPONDER_KEYS = ['vsRaise', 'vsJam', 'vs3bet', 'vs4bet', 'vsResponderJam'] as const;

/** Empty strategies of a table of n (every responder node null). */
const emptyFreqs = (n: number): PreflopFreqs => {
  const none = () => new Array<null>(n).fill(null);
  return { open: [], vsRaise: none(), vsJam: none(), vs3bet: none(), vs4bet: none(), vsResponderJam: none() };
};

const nodeOf = (f: PreflopFreqs, s: Shape): Float64Array[] | null => (s.key === 'open' ? f.open : f[s.key][s.j]);
const setNode = (f: PreflopFreqs, s: Shape, freq: Float64Array[]) => { if (s.key === 'open') f.open = freq; else f[s.key][s.j] = freq; };

/**
 * Which class rows are stored for a node: own reach > 0 under the quantized strategies of the earlier nodes (`q`, as
 * decoded): the opener's raise for his vs 3-bet / vs jam rows, the responder's 3-bet (slot before all-in) for vs 4-bet.
 */
function stored(k: number, s: Shape, q: PreflopFreqs): (h: number) => boolean {
  if (s.key === 'vs3bet' || s.key === 'vsResponderJam') { const raise = q.open[1]; return (h) => raise[h] > 0; }
  if (s.key === 'vs4bet') { const vr = q.vsRaise[s.j]!; const tb = vr[vr.length - 2]; return (h) => tb[h] > 0; }
  return () => true;
}

/** The strategies of a solve, without its EVs. */
export function freqsOf(res: PreflopOpenerResult): PreflopFreqs {
  const out = emptyFreqs(res.n);
  out.open = res.open.freq;
  for (const key of RESPONDER_KEYS) out[key] = res[key].map((x) => x?.freq ?? null);
  return out;
}

/** Encodes the strategies of a solved opener (game g) to the shipped bytes (base64). */
export function encodeOpener(g: PreflopGame, res: PreflopOpenerResult): string {
  const bytes: number[] = [];
  const f = freqsOf(res);
  const q = emptyFreqs(g.n);
  for (const s of shapes(g, res.k)) {
    const freq = nodeOf(f, s);
    if (!freq || freq.length !== s.nA) throw new Error(`node ${s.key} ${s.j}: shape mismatch`);
    const keep = stored(res.k, s, q);
    const rows = Array.from({ length: N }, (_, h) => quantizeRow(freq.map((x) => x[h])));
    setNode(q, s, Array.from({ length: s.nA }, (_, a) => Float64Array.from(rows, (r) => r[a] / GRID_QUANT)));
    for (let h = 0; h < N; h++) {
      if (!keep(h)) continue;
      const pure = rows[h].indexOf(GRID_QUANT);
      if (pure >= 0) bytes.push(GRID_QUANT + 1 + pure);
      else for (let a = 0; a < s.nA - 1; a++) bytes.push(rows[h][a]);
    }
  }
  return toBase64(Uint8Array.from(bytes));
}

/** Decodes opener k of game g (the game the bytes were encoded for) to its strategies. */
export function decodeOpener(g: PreflopGame, k: number, b64: string): PreflopFreqs {
  const bytes = fromBase64(b64);
  const out = emptyFreqs(g.n);
  const bad = () => new Error('corrupt preflop grid data');
  let p = 0;
  for (const s of shapes(g, k)) {
    const keep = stored(k, s, out);
    const freq = Array.from({ length: s.nA }, () => new Float64Array(N));
    for (let h = 0; h < N; h++) {
      if (!keep(h)) { freq[0][h] = 1; continue; } // never reached: fold
      if (bytes[p] > GRID_QUANT) { // pure row: one byte
        const a = bytes[p++] - GRID_QUANT - 1;
        if (a >= s.nA) throw bad();
        freq[a][h] = 1;
        continue;
      }
      let sum = 0;
      for (let a = 0; a < s.nA - 1; a++) { const x = bytes[p++]; freq[a][h] = x / GRID_QUANT; sum += x; }
      if (p > bytes.length || sum > GRID_QUANT) throw bad();
      freq[s.nA - 1][h] = (GRID_QUANT - sum) / GRID_QUANT;
    }
    setNode(out, s, freq);
  }
  if (p !== bytes.length) throw bad();
  return out;
}

/** Seats of a 9-max decode shifted down to a table of n (gridSource shift); the opener's own nodes are unchanged. */
export function shiftFreqs(f: PreflopFreqs, shift: number, n: number): PreflopFreqs {
  if (!shift) return f;
  const out = emptyFreqs(n);
  out.open = f.open;
  for (const key of RESPONDER_KEYS) out[key] = Array.from({ length: n }, (_, j) => f[key][j + shift] ?? null);
  return out;
}

/** The settings of g (any stack) are on the grid. */
export const onGrid = (g: PreflopGame): boolean => gridSource({ ...g, stackBb: GRID_STACKS[0] }, 0) !== null;

/** Throws when a file was built with another version, target, quantization or realization model. */
export function checkGridFile(f: GridFile): void {
  const same = f?.v === GRID_VERSION && f.target === GRID_TARGET && f.quant === GRID_QUANT
    && JSON.stringify(f.realization) === JSON.stringify(REALIZATION);
  if (!same) throw new Error('preflop grid file built with other parameters');
}

export const gridFileHeader = (game: GridFile['game']): Omit<GridFile, 'openers'> =>
  ({ v: GRID_VERSION, target: GRID_TARGET, quant: GRID_QUANT, realization: { ...REALIZATION }, game });

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
