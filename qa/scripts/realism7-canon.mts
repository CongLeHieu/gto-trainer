// Realism 7: overcall EV of the usual hands behind a shove and a call, 10bb each, 8-max, bb ante.
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { overcallEv } from '../../src/lib/overcall';
import { resolveHand } from '../../src/lib/tourneyRun';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedTieMatrix(), I = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const pct = (f: number[]) => (100 * HAND_CLASSES.reduce((a, h, i) => a + f[i] * h.combos.length, 0) / 1326).toFixed(1);
for (const mode of ['chipEV', 'icm']) for (const [o, c, h] of [[0, 3, 5], [1, 4, 7], [4, 5, 7]]) {
  const stacks = Array(8).fill(10), game: any = { stacks, ante: { type: 'bb', amount: 1 }, mode, ...(mode === 'icm' ? { payouts: [.28, .2, .15, .115, .09, .07, .055, .04] } : {}) };
  const s: any = solveMultiPushFold(m, game, {}), out: string[] = [];
  for (const l of ['AA', 'QQ', 'JJ', 'TT', '99', '77', 'AKo', 'AQs', 'AQo', 'AJs', 'KQs', 'ATs', 'JTs']) {
    const plan: any = { no: 1, seat: stacks.map((_, i) => i), heroPos: h, labels: [], stacks, game, cards: stacks.map((_, p) => p === h ? HAND_CLASSES[I(l)].combos[0] : [0, 1]), board: [], cls: stacks.map((_, p) => p === h ? I(l) : p === o || p === c ? I('AA') : I('72o')), u: stacks.map((_, p) => p === o || p === c ? 0 : 0.999999), left: 8, settings: {} };
    const t: any = resolveHand(plan, s), r = overcallEv(plan, s, t, 12000)!; out.push(`${l} ${r.diff.toFixed(2)}${s.call[o][h][I(l)] > 0.5 ? '' : '(alone: fold)'}`);
  }
  console.log(mode, `shover ${o} ${pct(s.push[o])}% caller ${c} ${pct(s.call[o][c])}% hero ${h}:`, out.join(', '));
}
