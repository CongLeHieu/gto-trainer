import { rng } from './cards';
import { evaluate } from './evaluator';
import { HAND_CLASSES, Range } from './hands';

export interface Player {
  /** Either exact two cards, or a weighted range over the 169 classes. */
  cards?: [number, number];
  range?: Range;
}

export interface EquityResult {
  equity: number[]; // 0..1 per player (ties split)
  win: number[];
  tie: number[];
  samples: number;
}

interface WeightedCombo { c: [number, number]; w: number }

function expand(p: Player): WeightedCombo[] {
  if (p.cards) return [{ c: p.cards, w: 1 }];
  const out: WeightedCombo[] = [];
  if (p.range) for (const h of HAND_CLASSES) {
    const w = p.range[h.index];
    if (w > 0) for (const c of h.combos) out.push({ c, w });
  }
  return out;
}

/**
 * Monte Carlo equity for N players with optional board (0-5 cards) and dead cards.
 * Ranges are sampled by weight with card-removal (rejection sampling).
 */
export function calcEquity(players: Player[], board: number[] = [], dead: number[] = [], samples = 50000, seed?: number): EquityResult {
  const rand = rng(seed);
  const n = players.length;
  const lists = players.map(expand);
  if (lists.some((l) => l.length === 0)) throw new Error('Mỗi người chơi cần bài hoặc một range không rỗng');
  const cum = lists.map((l) => {
    const a = new Float64Array(l.length);
    let s = 0;
    l.forEach((x, i) => (a[i] = s += x.w));
    return a;
  });
  const pick = (k: number) => {
    const a = cum[k];
    const x = rand() * a[a.length - 1];
    let lo = 0, hi = a.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] < x) lo = mid + 1; else hi = mid; }
    return lists[k][lo].c;
  };

  const win = new Array(n).fill(0), tie = new Array(n).fill(0), eq = new Array(n).fill(0);
  const used = new Uint8Array(52);
  const hand = new Int32Array(7);
  const scores = new Int32Array(n);
  const holes: [number, number][] = new Array(n);
  let done = 0, attempts = 0;
  const maxAttempts = samples * 50;

  while (done < samples && attempts < maxAttempts) {
    attempts++;
    used.fill(0);
    for (const c of board) used[c] = 1;
    for (const c of dead) used[c] = 1;
    let ok = true;
    for (let k = 0; k < n && ok; k++) {
      const h = pick(k);
      if (used[h[0]] || used[h[1]]) { ok = false; break; }
      used[h[0]] = used[h[1]] = 1;
      holes[k] = h;
    }
    if (!ok) continue;
    for (let i = 0; i < board.length; i++) hand[2 + i] = board[i];
    for (let i = board.length; i < 5; i++) {
      let c: number;
      do c = (rand() * 52) | 0; while (used[c]);
      used[c] = 1;
      hand[2 + i] = c;
    }
    let best = -1, nBest = 0;
    for (let k = 0; k < n; k++) {
      hand[0] = holes[k][0];
      hand[1] = holes[k][1];
      const s = evaluate(hand, 7);
      scores[k] = s;
      if (s > best) { best = s; nBest = 1; } else if (s === best) nBest++;
    }
    for (let k = 0; k < n; k++) if (scores[k] === best) {
      if (nBest === 1) win[k]++; else tie[k]++;
      eq[k] += 1 / nBest;
    }
    done++;
  }
  if (done === 0) {
    // Name only what is there: no board / dead cards means the players' cards or ranges collide (QA UX-1 R-7).
    const parts = [...(n > 1 ? ['bài người chơi khác'] : []), ...(board.length ? ['board'] : []), ...(dead.length ? ['lá chết'] : [])];
    throw new Error(`Không chia được bài: bài / range trùng lá với ${parts.join(' / ')}`);
  }
  return { equity: eq.map((x) => x / done), win: win.map((x) => x / done), tie: tie.map((x) => x / done), samples: done };
}
