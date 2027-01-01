// "Stack lệch" without solving: drawn stacks, the questions' kinds / seats / depths, 1x bounty in bb per stage. npx vite-node qa/scripts/poker-uneven-dist.mts [tables]
import { rng } from '../../src/lib/cards';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, nodeDepth, villainOf } from '../../src/lib/preflopStudy';
import { bountyMean, sitePreset, STAGES, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
import { drawUneven, pickUneven, unevenConfig, unevenUnits } from '../../src/lib/unevenStacks';
const N = +(process.argv[2] ?? 3000), base = (e: string, st: string) => withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), e as 'pko'), st as 'mid');
const q = (x: number[], p: number) => x.sort((a, b) => a - b)[Math.floor(p * (x.length - 1))];
for (const st of ['mid', 'bubble', 'finalTable']) for (const late of [false, true]) {
  const s = base('freezeout', st), r = rng(5), all: number[] = [], K: Record<string, number> = {}, hero: number[] = [], depth: number[] = [], resteal = { short: 0, n: 0 }; let none = 0, jam = [0, 0, 0], rfiShort = 0, rfi = 0, avg = 0;
  for (let i = 0; i < N; i++) {
    const t = drawUneven(s, r), g = preflopGameFromSettings(t, 0, true), u = pickUneven(unevenUnits(t, unevenConfig('chipEV').kinds, late), r); all.push(...g.stacks!); avg += g.stacks!.reduce((a, x) => a + x, 0) / g.n / N;
    if (!u) { none++; continue; }
    const k = u.node.kind, h = g.stacks![u.node.hero]; K[k] = (K[k] ?? 0) + 1; hero.push(h); depth.push(nodeDepth(g, u.node));
    if (k === 'vsRaise') { resteal.n++; if (h <= 14) resteal.short++; }
    if (k === 'rfi') { rfi++; if (g.stacks!.slice(u.node.hero + 1).some((x) => x <= 10)) rfiShort++; }
    if (k === 'vsJam') { jam[0]++; const v = g.stacks![villainOf(u.node)]; if (v < 8) jam[1]++; if (u.node.hero < g.n - 1) jam[2]++; }
  }
  console.log(st, 'late', late, 'avg', avg.toFixed(1), 'stack p5/25/50/75/95', [.05, .25, .5, .75, .95].map((p) => q(all, p)).join('/'), '<10bb', (all.filter((x) => x < 10).length / all.length * 100).toFixed(0) + '%', 'none', none, JSON.stringify(K), 'hero p10/50/90', [.1, .5, .9].map((p) => q(hero, p)).join('/'), 'depth', [.1, .5, .9].map((p) => q(depth, p)).join('/'), 'resteal<=14bb', resteal, 'rfi with <=10bb behind', rfiShort, '/', rfi, 'vsJam total/<8bb/not BB', jam.join('/'));
}
for (const e of ['pko', 'ko']) for (const st of STAGES) for (const icm of [false]) {
  const s = base(e, st), t = drawUneven(s, rng(3)), g = preflopIcmGame(t, 0, true, { icm, bounty: true });
  if (!('game' in g)) { console.log(e, st, icm, g.reason); continue; }
  const b = g.game.bounty!, cv = 1;
  console.log(e, st, icm ? 'ICM' : 'chip', 'avgBb', s.avgStackBb, 'left', s.playersLeft, 'start stack bb', (s.avgStackBb * s.playersLeft / s.fieldSize).toFixed(1), 'mean bounty x', bountyMean(s.fieldSize, s.playersLeft, s.bounty!.progressive).toFixed(2), '1x =', (bountyPayoff(g.game, 1) / cv).toFixed(1), 'bb; table avg x', (b.units.reduce((a, x) => a + x, 0) / b.units.length).toFixed(2));
}
