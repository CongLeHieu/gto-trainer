// The BB's answer to the open with pairs and aces in the grid the lookup's ranges come from. npx vite-node qa/scripts/r10-critic-vpair.mts
import { nodeDeps } from '../../tests/playHelpers';
import { PLAY_SPOTS, playGame } from '../../src/lib/play/spots';
import { HAND_BY_LABEL } from '../../src/lib/hands';
for (const s of PLAY_SPOTS.filter((x) => ['btn40', 'btn20', 'utg40'].includes(x.id))) { const n: any = (await nodeDeps(() => 0).preflop(playGame(s), s.opener)).vsRaise[8]; const ix = (a: string) => n.actions.indexOf(a);
  console.log(s.id, n.actions.join('/'), ['22', '44', '66', '88', 'TT', 'A2s', 'A5s', 'A9s', 'A5o', 'A9o'].map((l) => { const h = HAND_BY_LABEL.get(l)!.index, b = Math.max(...n.ev.map((e: number[]) => e[h])); return `${l} ${n.freq.map((f: number[]) => Math.round(100 * f[h])).join('/')} (call ${(n.ev[ix('call')][h] - b).toFixed(2)})`; }).join(' | ')); }
