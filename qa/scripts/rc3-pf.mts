// Same one-caller question in the push/fold solver: a 15bb shove with a tiny stack between. npx vite-node qa/scripts/rc3-pf.mts
import * as H from '../../tests/helpers';
import { studyReport } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
const { m, solve } = H as any;
for (const x of [15, 8, 5, 3, 2]) { const g: any = { stacks: [15, 15, 15, 15, x, 15], ante: { type: 'bb', amount: 1 }, mode: 'chipEV' };
  const r: any = studyReport(m, g, solve(g), { action: 'open', hero: 3, opener: 3 } as any);
  const f = r.freq ?? r.play ?? r.pushFreq; console.log(`SB ${x}bb: BTN shoves`, f ? (HAND_CLASSES.reduce((s, c, h) => s + f[h] * c.combos.length, 0) / 13.26).toFixed(1) + '%' : Object.keys(r)); }
