// B-129 poker audit: our PKO answers at hand-made tables, without and with bounties. npx vite-node qa/scripts/b129-critic-tables.mts <table ids|all> [scale]
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, summaryText, type PreflopNode } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
export const mk = (stacks: number[], units: number[], left: number, field = 1000) => unevenSettings({ ...withEventType(withFieldSize(sitePreset('gg'), field), 'pko'), playersLeft: left, tableSize: stacks.length } as any, stacks, units);
type T = { id: string; icm: boolean; left: number; stacks: number[]; units: number[][]; k: number; nodes: PreflopNode[]; show?: string[] };
const rfi = (k: number): PreflopNode => ({ kind: 'rfi', hero: k, opener: k }) as any, vr = (k: number, h: number): PreflopNode => ({ kind: 'vsRaise', hero: h, opener: k }) as any, vj = (k: number, h: number): PreflopNode => ({ kind: 'vsJam', hero: h, opener: k }) as any;
const v3 = (k: number, r: number): PreflopNode => ({ kind: 'vs3bet', hero: k, opener: k, responder: r }) as any, v3j = (k: number, r: number): PreflopNode => ({ kind: 'vs3betJam', hero: k, opener: k, responder: r }) as any;
const one = (n: number, x = 1) => Array(n).fill(x);
const A = (n: number, i: number, x: number) => { const u = one(n); u[i] = x; return u; };
const TABLES: T[] = [
  // 12bb CO with a big head, everyone covers him
  { id: 'A', icm: false, left: 500, stacks: [30, 30, 30, 30, 12, 30, 30, 30], units: [one(8), A(8, 4, 3), A(8, 4, 6)], k: 4, nodes: [rfi(4), vj(4, 5), vj(4, 7), vr(4, 7)] },
  // reshove 12bb over CO open by a big stack; then big stack faces it
  { id: 'B', icm: false, left: 500, stacks: [25, 25, 25, 25, 50, 25, 12, 25], units: [one(8), A(8, 6, 4)], k: 4, nodes: [rfi(4), vr(4, 5), vr(4, 6), vr(4, 7), v3j(4, 6), v3j(4, 7)] },
  // UTG 8bb shoves, big stacks behind with players to act
  { id: 'C', icm: false, left: 500, stacks: [8, 30, 30, 60, 25, 30, 30, 30], units: [one(8), A(8, 0, 4)], k: 0, nodes: [rfi(0), vj(0, 1), vj(0, 3), vj(0, 5), vj(0, 7)] },
  // BTN 40 opens; blinds 60 and 15 : 3-bets
  { id: 'D', icm: false, left: 500, stacks: [30, 30, 30, 30, 30, 40, 60, 15], units: [one(8), A(8, 5, 4), A(8, 7, 4)], k: 5, nodes: [rfi(5), vr(5, 6), vr(5, 7), v3(5, 6), v3j(5, 6), v3j(5, 7)] },
  // heads-up
  { id: 'E', icm: true, left: 2, stacks: [25, 45], units: [[20, 20]], k: 0, nodes: [rfi(0), vr(0, 1)] },
  // 3 left
  { id: 'F', icm: true, left: 3, stacks: [40, 25, 12], units: [[12, 12, 12], [12, 12, 40]], k: 0, nodes: [rfi(0), vr(0, 1), vr(0, 2), v3j(0, 2), v3j(0, 1)] },
  // final table 9 left ICM, 6 behind
  { id: 'G', icm: true, left: 6, stacks: [20, 12, 55, 30, 10, 25], units: [one(6, 11), [11, 30, 11, 11, 30, 11]], k: 2, nodes: [rfi(2), vr(2, 3), vr(2, 4), vr(2, 5), v3j(2, 4), v3j(2, 5)] },
  // final table short jam from CO
  { id: 'H', icm: true, left: 6, stacks: [20, 9, 55, 30, 22, 25], units: [one(6, 11), A(6, 1, 30).map((x) => (x === 1 ? 11 : x))], k: 1, nodes: [rfi(1), vj(1, 2), vj(1, 3), vj(1, 4), vj(1, 5)] },
  // bubble, big stack BTN
  { id: 'I', icm: true, left: 160, stacks: [25, 25, 25, 25, 25, 60, 14, 20], units: [one(8, 2.3), [2.3, 2.3, 2.3, 2.3, 2.3, 2.3, 7, 7]], k: 5, nodes: [rfi(5), vr(5, 6), vr(5, 7), v3j(5, 6), v3j(5, 7)] },
];
{
  const HANDS = process.argv.find((a) => a.startsWith('hands='))?.slice(6).split(',');
  const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
  const want = process.argv.slice(2).filter((a) => /^[A-Z,]+$/.test(a))[0]?.split(',');
  for (const t of TABLES.filter((t) => !want || want.includes(t.id))) {
    const s0 = mk(t.stacks, t.units[0], t.left), game = preflopGameFromSettings(s0, 0, true), g0 = preflopIcmGame(s0, 0, true, { icm: t.icm, bounty: true });
    if ('reason' in g0) { console.log(t.id, g0.reason); continue; }
    const none = t.icm ? preflopIcmGame({ ...withEventType(s0, 'freezeout'), bounties: undefined } as any, 0, true) : null;
    const runs: [string, any][] = [['none', t.icm ? await svc.getIcm(game, t.k, (none as any).game, undefined, true) : await svc.get(game, t.k)]];
    for (const u of t.units) { const g = { ...g0.game, bounty: { ...g0.game.bounty!, units: u } }; runs.push([`${u}`, await svc.getIcm(game, t.k, g, undefined, true)]); }
    const cv = runs[1][1].icm?.chipValue ?? 1;
    console.log(`\n#### ${t.id} ${t.icm ? 'ICM' : 'chips'} left ${t.left} stacks ${t.stacks} opener ${t.k}; 1x bounty = ${(bountyPayoff(g0.game, 1) / cv).toFixed(2)}bb`);
    for (const nd of t.nodes) { console.log(`${nd.kind} hero ${nd.hero}(${t.stacks[nd.hero]}) resp ${(nd as any).responder ?? ''}`);
      for (const [name, r] of runs) { try { const rep = preflopReport(r, nd, r.equities); console.log('   ', name.padEnd(22), summaryText(rep)); if (HANDS) for (const l of HANDS) { const h = HAND_CLASSES.findIndex((c) => c.label === l); console.log('        ', l.padEnd(4), rep.actions.map((a: string, i: number) => `${a} ${rep.evVsFold[i][h].toFixed(2)} (${Math.round(rep.freq[i][h] * 100)}%)`).join('  ')); } } catch (e) { console.log('   ', name, 'n/a', (e as Error).message.slice(0, 60)); } } }
  }
}
