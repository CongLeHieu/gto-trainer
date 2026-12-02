// B-3 tester: KO bounty size in bb for the default settings switched to KO, 6 per-seat stacks (classic ante, 9-max).
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withEventType, withTableSize } from '../../src/lib/tournament';
import { gameFromSettings, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { bountyValue } from '../../src/lib/icm';
import { rangePercent } from '../../src/lib/hands';
const m = shippedMatrix();
let s = withTableSize(withEventType(sitePreset('gg'), 'ko'), 9);
s = { ...s, ante: { type: 'classic', amount: 0.125 }, stacks: [8, 30, 12, 6, 15, 10], buttonSeat: 4 };
const sg = gameFromSettings(s, { mode: 'chipEV', stackSource: 'settings', uniformBb: 10, pko: true });
const b = sg.game.bounty!;
console.log({ fieldSize: s.fieldSize, playersLeft: s.playersLeft, avg: s.avgStackBb, bounty: s.bounty, buyInBb: b.buyIn, cashBb: bountyValue(1, b).cash * b.buyIn });
const r = solveMultiPushFold(m, sg.game);
console.log(sg.game.stacks, r.push.map((x) => rangePercent(x).toFixed(1)));
