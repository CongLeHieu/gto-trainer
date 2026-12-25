// Heads-up hands at every stack of the mini-tournament: classes a bot (or the player) brings to a pot that the flops of the nearest depth do not hold.
import { preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
import { BOTS, botPlays, botRange, flopRanges } from '../../src/lib/play/bots';
import { HU_SPOTS, huSpot, playGame } from '../../src/lib/play/spots';
import { preflopSpot } from '../../src/lib/postflop/preflopSpot';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedTieMatrix(), have = new Map<string, number[][]>();
for (const s of HU_SPOTS) for (const pot of s.pots) {
  const covers = []; for (const b of s.covers ?? []) covers.push(await preflopOf({ ...playGame(s), stackBb: b }, 0));
  const r = flopRanges(m, s, await preflopOf(playGame(s), 0), pot, covers)!;
  have.set(s.id + pot, r.spot.ranges);
  console.log(s.id, pot, 'classes', r.spot.ranges.map((x) => x.filter(Boolean).length), 'extra weight', r.spot.ranges.map((x) => (x.filter((w) => w === 0.01).length * 0.01 / x.reduce((a, b) => a + b, 0)).toFixed(4)), 'shares', r.spot.shares.map((x) => x.toFixed(3)));
}
for (let x = 12.5; x <= 40; x += 0.7) {
  const spot = huSpot(x), g = playGame(spot), res = await preflopOf(g, 0);
  for (const pot of spot.pots) {
    const own = preflopSpot(g, res, 1, pot); if (!own) continue;
    const rs = [...own.ranges.map((range, player) => ({ range, player, id: 'gto' })), ...BOTS.filter((b) => b.id !== 'gto' && botPlays(b, spot)).flatMap((b) => [true, false].flatMap((o) => { const r = botRange(m, spot, res, pot, b, o); return r ? [{ ...r, id: b.id }] : []; }))];
    for (const r of rs) { const miss = r.range.flatMap((w, h) => (w > 0 && !(have.get(spot.id + pot)![r.player][h] > 0) ? [`${HAND_CLASSES[h].label} ${w.toFixed(2)}`] : [])); if (miss.length) console.log(x.toFixed(1), spot.id, pot, r.id, r.player, miss.join(' ')); }
  }
}
