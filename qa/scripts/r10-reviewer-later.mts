// Reviewer R10: hand review, ICM + bounty: push/fold counts the later bounties, the preflop solve of the same hand does not.
import { readFileSync } from 'node:fs';
import { bountyPayoff, gameFromSettings, gameUtility } from '../../src/lib/pushfoldMulti';
import { bubbleFactorMatrix } from '../../src/lib/icm';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
for (const stage of ['bubble','finalTable'] as const) {
  const s = { ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage), stacks: [30,25,14,22,12,35,10,41] };
  const { game } = gameFromSettings(s, { mode: 'icm', stackSource: 'settings', uniformBb: 25, pko: true } as never), { bounty, ...rest } = game;
  const bf = (later?: number) => bubbleFactorMatrix(game.stacks, game.payouts!, game.field, later)[7][1];
  const rp = (b: number) => (100 * (b / (1 + b) - .5)).toFixed(1);
  console.log(stage, 'risk premium BB vs opener: as push/fold', rp(bf(bounty!.later)), '% ; as analyzeWith preflop', rp(bf()), '%; 1 bounty in bb', bountyPayoff({ bounty } as never, bounty!.units[1]) / gameUtility(game).chipValue, 'vs', bountyPayoff({ bounty } as never, bounty!.units[1]) / gameUtility(rest as never).chipValue);
}
