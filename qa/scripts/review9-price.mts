// Review realism-9: what byPrice (tableHand.ts) returns for exact inputs, its arithmetic copied with the real callPrice and potGrade.
import { callPrice } from '../../src/lib/play/callPrice';
import { potGrade, POT_LIMITS } from '../../src/lib/play/playHand';
import { gameUtility } from '../../src/lib/pushfoldMulti';
const { util } = gameUtility({ stacks: [45, 45, 20, 20], ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: [0.5, 0.3, 0.2] });
// river: pot before it 10 (1 ante), villain bets 5 into 10; solver losses fold 4, call 6, raise 0
const spot = { hero: 0, rivals: [1], behind: [40.5, 35.5, 20, 20], paid: [4.5, 9.5, 0, 0], antes: 1, call: 5 }, pot = 15, loss = [4, 6, 0];
const more = loss[0] - loss[1], have = (more + 5) / (pot + 5), { need, swing } = callPrice(spot, (f) => util(f)[0]), diff = (have - need) * swing;
console.log('fold while raise wins 4bb more:', { have, need, diff, raiseFlag: Math.min(4, 6) > POT_LIMITS.noise * pot, foldGrade: potGrade(Math.max(0, diff), pot, 0) });
// all-in call 30 into 40: 3.5 points short of the price
const big = { hero: 0, rivals: [1], behind: [30, 0, 20, 20], paid: [15, 45, 0, 0], antes: 1, call: 30 }, b = callPrice(big, (f) => util(f)[0]);
console.log('call 3.5 points under the price:', b, 'loss bb', 0.035 * b.swing, 'by pot', potGrade(0.035 * b.swing, 61, 0), '-> graded correct');
