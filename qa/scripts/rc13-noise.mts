// Realism 13: spread of the played-out EVs over seeds at the shipped 12,000 deals, and the custom-drill links of the browser check. npx vite-node
import { HAND_CLASSES } from '../../src/lib/hands';
import { manyCallers } from '../../src/lib/manyCallers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy } from '../../src/lib/shortRanges';
import { encodeLink } from '../../src/lib/customDrill';
import { sitePreset, withEventType, withStage } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const H = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l), hands = ['AKs', 'A7o', 'KTo', '44', '22', 'T9s', '72o'];
for (const [S, o, j] of [[3, 0, 0], [5, 0, 0], [7, 0, 0], [3, 0, 2], [5, 0, 2], [7, 0, 2], [5, 5, 7]]) {
  const g = { stacks: Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, x = realStrategy(g, solveMultiPushFold(shippedTieMatrix(), g, { evs: true }));
  const runs = [...Array(16)].map((_, s) => manyCallers(g, x, { action: o === j ? 'open' : 'call', hero: j, opener: o } as never, 12000, s)!.ev), sd = (f: (e: number[]) => number) => { const v = runs.map(f), a = v.reduce((p, q) => p + q) / 16; return Math.sqrt(v.reduce((p, q) => p + (q - a) ** 2, 0) / 15); };
  const mean = HAND_CLASSES.map((_, h) => runs.reduce((a, e) => a + e[h], 0) / 16), all = (e: number[]) => HAND_CLASSES.reduce((a, _, h) => a + Math.abs(e[h] - mean[h]), 0) / 169;
  console.log(`${S}bb ${o}>${j} sd:`, hands.map((l) => `${l} ${sd((e) => e[H(l)]).toFixed(3)}`).join(' '), '| seed 0 mean |error|', all(runs[0]).toFixed(3), 'max', Math.max(...mean.map((a, h) => Math.abs(runs[0][h] - a))).toFixed(2));
}
// links: even 7bb, UTG with A7o; mixed stacks with a BB covered behind a shorter-than-shover hero, PKO
const gg = sitePreset('gg'), cfg = { stage: 'early', tableSize: 8, minBb: 7, maxBb: 7, stacks: 'equal', nodes: ['open'], pko: false, model: 'chipEV', hardShare: 0, source: 'random', rotate: false };
const link = (name: string, settings: unknown, config: unknown) => console.log('LINK', name, encodeLink({ name, note: '', settings, config } as never));
link('a7o', withStage(gg, 'early'), { ...cfg, heroPos: ['UTG'], hands: 'A7o' });
link('a4s', withStage(gg, 'early'), { ...cfg, nodes: ['call'], heroPos: ['UTG+1'], hands: 'A4s' });
const pko = withStage(withEventType(gg, 'pko'), 'mid');
link('pkoset', { ...pko, stacks: [5, 12, 3, 6, 30, 20, 8, 5], heroSeat: 1, buttonSeat: 1, bounties: [1, 1, 1, 1, 2, 1, 1, 1] }, { ...cfg, stage: 'mid', model: 'icm', pko: true, source: 'table', nodes: ['call'], villain: 4 });
