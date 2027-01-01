// Order of the hands in shortRanges.ts (SHOVE_ORDER, CALL_ORDER): their EV against the strategies of multicall-nash.mts at 2, 3, 4 and 5bb.
// First DUMP=/tmp/ref<stack>.json npx vite-node qa/scripts/multicall-nash.mts <stack> 8 30 for each stack.
import { readFileSync } from 'node:fs';
import { HAND_CLASSES } from '../../src/lib/hands';
import { manyCallers } from '../../src/lib/manyCallers';
const sq = (x: number) => Math.tanh(x / 0.3);
const P = new Float64Array(169), C = new Float64Array(169), one = Array(169).fill(0);
for (const S of [2, 3, 4, 5]) {
  const ref = JSON.parse(readFileSync(`/tmp/ref${S}.json`, 'utf8')), g = { stacks: Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never;
  const r = { push: [...ref.push, one], call: [...ref.call.map((x: number[][][]) => x.map((y) => y[0] ?? [])), []], forced: Array(8).fill(Array(8).fill(false)) } as never;
  for (let o = 0; o < 7; o++) { const e = manyCallers(g, r, { action: 'open', hero: o, opener: o }, 20000)!.ev; e.forEach((v, h) => (P[h] += sq(v - S + (o === 6 ? 0.5 : 0)))); }
  for (const o of [0, 2, 4, 5]) for (let j = o + 1; j < 8; j++) { const e = manyCallers(g, r, { action: 'call', hero: j, opener: o }, 20000)!.ev; e.forEach((v, h) => (C[h] += sq(v - S + (j === 7 ? 2 : j === 6 ? 0.5 : 0)))); }
}
const lab = (sc: Float64Array) => HAND_CLASSES.map((c, h) => [c.label, sc[h]] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]).join(' ');
console.log('PUSH', lab(P)); console.log('CALL', lab(C));
