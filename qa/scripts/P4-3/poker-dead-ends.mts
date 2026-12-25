import { calledPotChips } from '../../../src/lib/preflop';
import { PF_GRID } from '../../../src/lib/preflopGrid';
for (const n of [9, 2]) for (const o of PF_GRID.opens) for (const a of PF_GRID.antes) {
  const g: any = { n, stackBb: Math.max(...PF_GRID.stacks), ante: a, openBb: o };
  const dead: string[] = [];
  for (let k = 0; k < n - 1; k++) for (let j = k + 1; j < n; j++) if (!calledPotChips(g, k, j, 'fourBetPot')) dead.push(`${k}v${j}`);
  console.log(n, 'max stack', g.stackBb, a.type, 'open', o, 'no 4-bet pot (seat v seat):', dead.join(' ') || '-');
}
