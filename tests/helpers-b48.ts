import { HAND_CLASSES } from '../src/lib/hands';
/** Share of hands (%) that take action `a` of a node. */
export const pctOf = (node: { freq: ArrayLike<number>[] }, a: number): number => HAND_CLASSES.reduce((s, c, h) => s + node.freq[a][h] * c.combos.length, 0) / 13.26;
