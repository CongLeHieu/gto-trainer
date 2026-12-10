// Card encoding: 0..51, rank = c >> 2 (0 = '2' ... 12 = 'A'), suit = c & 3.
export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';
export const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'];

export const rankOf = (c: number) => c >> 2;
export const suitOf = (c: number) => c & 3;
export const makeCard = (rank: number, suit: number) => (rank << 2) | suit;

export function parseCard(s: string): number {
  if (s.length !== 2) throw new Error(`Lá bài không hợp lệ: ${s}`);
  const r = RANKS.indexOf(s[0].toUpperCase());
  const su = SUITS.indexOf(s[1].toLowerCase());
  if (r < 0 || su < 0) throw new Error(`Lá bài không hợp lệ: ${s}`);
  return makeCard(r, su);
}

/** Parse "AsKd" / "As Kd" / "As,Kd" into card ids. */
export function parseCards(s: string): number[] {
  const clean = s.replace(/[\s,]/g, '');
  if (clean.length % 2 !== 0) throw new Error(`Lá bài không hợp lệ: ${s}`);
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 2) out.push(parseCard(clean.slice(i, i + 2)));
  const dup = out.find((c, i) => out.indexOf(c) !== i);
  if (dup !== undefined) throw new Error(`Lá bài bị trùng: ${cardToString(dup)}`);
  return out;
}

export const cardToString = (c: number) => RANKS[rankOf(c)] + SUITS[suitOf(c)];

/**
 * The first exact card held by two named owners, e.g. [['Board', board], ['P1', p1cards]]: throws
 * "Board và P1 cùng có As" (QA UX-1 R-7). Duplicates inside one owner are parseCards' job.
 */
export function assertNoCardConflict(owners: [name: string, cards: readonly number[]][]): void {
  const seen = new Map<number, string>();
  for (const [name, cards] of owners) {
    for (const c of cards) {
      const o = seen.get(c);
      if (o !== undefined && o !== name) throw new Error(`${o} và ${name} cùng có ${cardToString(c)}`);
      seen.set(c, name);
    }
  }
}

/** Small fast PRNG (mulberry32) so simulations can be seeded / reproducible. */
export function rng(seed = (Math.random() * 2 ** 32) >>> 0) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
