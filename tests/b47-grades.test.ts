// QA cold-calls P-1 / P-2 / R-1: over every node the preflop drill deals on the shipped grid (8-max, BB ante, 2bb open), the plays a
// normal strong player makes with AA, KK, QQ, AK are never graded a Mistake.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultPfdConfig, dealable, pfdUnits, scorePreflop, usableReport } from '../src/lib/drillPreflop';
import type { PfAction, PreflopGame } from '../src/lib/preflop';
import { type PreflopNode, preflopReport } from '../src/lib/preflopStudy';
import { PF_GRID } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { idx, shippedTieMatrix } from './helpers';

const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as unknown as Parameters<typeof preflopService>[0]);
const PREMIUM = ['AA', 'KK', 'QQ', 'AKs', 'AKo'];

describe('standard plays with the best hands on the shipped grid', () => {
  it.each(PF_GRID.stacks)('%ibb: no small 3-bet, squeeze or 4-bet is a mistake, and nobody is told to shove 40bb over an open and a call', async (stackBb) => {
    const g: PreflopGame = { n: 8, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2 }, bad: string[] = [];
    const units = pfdUnits(8, { ...defaultPfdConfig(), stacks: [stackBb], kinds: ['vsRaise', 'vsCall', 'vs3bet'] }, () => g);
    let checked = 0;
    for (let k = 0; k < 7; k++) {
      const res = await service.get(g, k);
      for (const { node, key } of units.filter((u) => u.node.opener === k)) {
        const u = usableReport(res, node, res.equities);
        if (!u) continue;
        const { r } = u;
        for (const l of PREMIUM) {
          const h = idx(l);
          if (!dealable(r, h)) continue;
          const plays: PfAction[] = node.kind === 'vs3bet' && l === 'QQ' && stackBb > 40 ? [] : ['raise', ...(node.kind === 'vs3bet' && stackBb <= 40 ? ['allin' as const] : [])];
          const grades = plays.map((a) => r.actions.indexOf(a)).filter((i) => i >= 0).map((i) => scorePreflop(r, h, i).grade);
          if (grades.length) checked++;
          if (grades.length && grades.every((x) => x === 'mistake' || x === 'blunder')) bad.push(`${key} ${l} ${grades}`);
          if (node.kind === 'vsCall' && stackBb >= 40 && r.actions[r.best[h]] === 'allin') bad.push(`${key} ${l} best all-in`);
        }
      }
    }
    expect(bad).toEqual([]);
    if (stackBb >= 25) expect(checked).toBeGreaterThan(20);
  }, 60000);

  it('25bb, BB facing a BTN open: calling with an ace the solution puts all-in for a little more costs nothing or little; folding it does', async () => {
    const g: PreflopGame = { n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 };
    const res = await service.get(g, 5), { r } = usableReport(res, { kind: 'vsRaise', hero: 7, opener: 5 }, res.equities)!;
    for (const l of ['A5s', 'A8o', 'A9s', 'ATo']) {
      const call = scorePreflop(r, idx(l), r.actions.indexOf('call'));
      expect(call.grade, l).toBe(l === 'A5s' || l === 'A8o' ? 'correct' : 'inaccuracy');
      expect(scorePreflop(r, idx(l), r.actions.indexOf('fold')).lossBb, l).toBeGreaterThan(0.3);
    }
  });

  it('60bb, BB against a raise-only SB: rags are not dealt and folding a weak hand is an Inaccuracy at most (QA round 2, P2-1)', async () => {
    const g: PreflopGame = { n: 8, stackBb: 60, ante: { type: 'bb', amount: 1 }, openBb: 2 };
    const res = await service.get(g, 6), { r } = usableReport(res, { kind: 'vsRaise', hero: 7, opener: 6 }, res.equities)!;
    for (const l of ['43o', '72o', '32o']) expect(dealable(r, idx(l)), l).toBe(false);
    for (const l of ['32s', '42s', '43o', 'T3o']) expect(['best', 'correct', 'inaccuracy'], l).toContain(scorePreflop(r, idx(l), 0).grade);
  });

  it('A5s as a bluff costs little; a flat with AK that trails by bbs is no equal play (P2-2, P2-3)', async () => {
    const at = async (stackBb: number, k: number, node: PreflopNode) => { const res = await service.get({ n: 8, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2 }, k); return preflopReport(res, node, res.equities); };
    const btn = await at(60, 0, { kind: 'vsRaise', hero: 6 - 1, opener: 0 });
    expect(['best', 'correct', 'inaccuracy']).toContain(scorePreflop(btn, idx('A5s'), btn.actions.indexOf('raise')).grade);
    const sb = await at(30, 6, { kind: 'vs3bet', hero: 6, opener: 6, responder: 7 });
    expect(scorePreflop(sb, idx('AKs'), sb.actions.indexOf('call')).grade).toBe('inaccuracy');
  });
});
