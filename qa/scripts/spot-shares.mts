// Share of all hands each player brings to every called pot of the bot game: under 0.5 % the line is solver noise.
import { preflopOf } from '../../tests/playHelpers';
import { FLOP_SPOTS, bbSeat, playGame } from '../../src/lib/play/spots';
import { preflopSpot } from '../../src/lib/postflop/preflopSpot';
for (const s of FLOP_SPOTS) for (const pot of s.pots) { const x = preflopSpot(playGame(s), await preflopOf(playGame(s), s.opener), bbSeat(s), pot, true)!; console.log(s.id, pot, 'pot', x.pot.toFixed(1), 'behind', x.stack.toFixed(1), x.shares.map((v) => (100 * v).toFixed(1) + '%').join(' / ')); }
