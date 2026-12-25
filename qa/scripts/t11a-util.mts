import { classOf,  } from '../../src/lib/hands';
const n = new Array(169).fill(0);
for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) n[classOf(a, b)]++;
export const classCombos = (c: number) => n[c];
export const handName = (c: number) => (c);
