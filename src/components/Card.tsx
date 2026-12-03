import { RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';

/** One playing card ("A♠"), coloured by suit. Shared by the trainer modes. */
export function Card({ c }: { c: number }) {
  const s = suitOf(c);
  return <span className={'card s' + s}>{RANKS[rankOf(c)]}{SUIT_SYMBOLS[s]}</span>;
}
