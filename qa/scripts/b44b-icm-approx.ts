// B-44b reviewer: is the preflop ICM payoff approximate (table players merged into the field) on common settings?
import { preflopIcmGame, preflopIcmPayoff } from '../../src/lib/preflopIcm';
import { defaultPlayersLeft, defaultSettings } from '../../src/lib/tournament';
for (const stage of ['mid', 'bubble', 'itm', 'finalTable'] as const) for (const n of [6, 9]) {
  const s0 = { ...defaultSettings(), tableSize: n, stage } as any;
  const s = { ...s0, playersLeft: defaultPlayersLeft(s0) };
  const r = preflopIcmGame(s, 25);
  if (!('game' in r)) { console.log(stage, n, 'reason', r.reason); continue; }
  const p = preflopIcmPayoff(r.game);
  const st = r.game.stacks.slice(); st[0] = 0; st[1] += 25; p.util(st, 1, 0); p.util(r.game.stacks);
  console.log(`${stage} ${n}-max: playersLeft ${s.playersLeft}, approx ${p.approx()}, chipValue ${p.chipValue.toExponential(3)}`);
}
