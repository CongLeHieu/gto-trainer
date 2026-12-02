// Not collected by npm test (renamed from .test.ts). Run: cp to a *.test.ts name, or see tests/b6-drill-edge.test.ts which covers the same failure.
// B-6 tester probe: generateSpot over the whole config space; solve a sample of extreme spots.
import { it, expect } from 'vitest';
import { rng } from '../../src/lib/cards';
import { DRILL_STAGES, DrillConfig, generateSpot, pickDrillNode, scoreDecision, explainDecision, dealHand, drillConfigErrors } from '../../src/lib/drill';
import { bountyBb, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { sitePreset, SITE_PRESETS, TABLE_SIZES, withEventType, EventType } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';

const EVENTS: EventType[] = ['freezeout', 'reentry', 'rebuy', 'pko', 'ko', 'satellite', 'sng'];
it('generateSpot never throws over the config space', () => {
  const fails: string[] = [];
  let n = 0;
  for (const site of SITE_PRESETS) for (const ev of EVENTS) {
    let base; try { base = withEventType(sitePreset(site), ev); } catch (e) { fails.push(`${site}/${ev} base: ${(e as Error).message}`); continue; }
    for (const stage of DRILL_STAGES) for (const tableSize of TABLE_SIZES) for (const model of ['auto', 'chipEV', 'icm'] as const)
      for (const stacks of ['equal', 'random'] as const) for (const pko of [false, true]) for (const [minBb, maxBb] of [[2, 2], [2, 20], [20, 20], [2.3, 2.4]]) {
        const c: DrillConfig = { stage, tableSize, minBb, maxBb, stacks, nodes: ['open', 'call'], pko, model, hardShare: 0.6 };
        for (let seed = 1; seed <= 2; seed++) {
          n++;
          try {
            const sp = generateSpot(base, c, rng(seed));
            if (sp.game.stacks.length !== tableSize) fails.push(`${site}/${ev}/${stage}/${tableSize}: n=${sp.game.stacks.length}`);
            if (sp.game.stacks.some((s) => !(s >= minBb - 1e-9 && s <= maxBb + 1e-9))) fails.push(`${site}/${ev}/${stage}/${tableSize}/${stacks}: stacks ${sp.game.stacks}`);
            if (!Number.isFinite(sp.pool) || sp.pool <= 0) fails.push(`${site}/${ev}/${stage}: pool ${sp.pool}`);
          } catch (e) { fails.push(`${site}/${ev}/${stage}/${tableSize}/${model}/${stacks}/${pko}/${minBb}-${maxBb}: ${(e as Error).message}`); }
        }
      }
  }
  console.log('spots', n, 'fails', fails.length, [...new Set(fails.map((f) => f.split(': ')[1]))].slice(0, 10), fails.slice(0, 15));
  expect(fails).toEqual([]);
});

it('solves extreme spots; scoring/why have no NaN/undefined', () => {
  const out: string[] = [];
  const cases: [string, EventType, Partial<DrillConfig>][] = [
    ['HU 2bb icm', 'freezeout', { tableSize: 2, minBb: 2, maxBb: 2, stacks: 'equal', stage: 'finalTable' }],
    ['9max 20bb early', 'freezeout', { tableSize: 9, minBb: 20, maxBb: 20, stacks: 'equal', stage: 'early' }],
    ['sat bubble', 'satellite', { tableSize: 8, minBb: 2, maxBb: 20, stage: 'bubble' }],
    ['pko ft', 'pko', { tableSize: 6, minBb: 2, maxBb: 20, stage: 'finalTable', pko: true }],
    ['ko itm', 'ko', { tableSize: 7, minBb: 3, maxBb: 12, stage: 'itm', pko: true }],
    ['sng bubble HU', 'sng', { tableSize: 2, minBb: 5, maxBb: 15, stage: 'bubble' }],
  ];
  for (const [name, ev, patch] of cases) {
    const base = withEventType(sitePreset('gg'), ev);
    const c: DrillConfig = { stage: 'early', tableSize: 6, minBb: 5, maxBb: 15, stacks: 'random', nodes: ['open', 'call'], pko: false, model: 'auto', hardShare: 0.6, ...patch };
    expect(drillConfigErrors(c)).toEqual([]);
    for (let seed = 1; seed <= 3; seed++) {
      const sp = generateSpot(base, c, rng(seed));
      const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
      const r = pickDrillNode(sp.candidates, (nd) => studyReport(m, sp.game, res, nd));
      if (!r) { out.push(`${name}#${seed}: no drillable node`); continue; }
      const b = sp.game.bounty?.units ?? null;
      for (let h = 0; h < 169; h++) for (const a of ['play', 'fold'] as const) {
        const s = scoreDecision(r, h, a, sp.stage, sp.pool);
        if (![s.lossBb, s.stakeBb, s.evPlay, s.evFold].every(Number.isFinite)) out.push(`${name}#${seed} h${h}: non-finite score`);
      }
      const deal = dealHand(r, 0.6, rng(seed));
      const why = explainDecision(r, deal.cls, b, b ? bountyBb(sp.settings) : null);
      if (why.some((t) => /NaN|undefined|Infinity/.test(t))) out.push(`${name}#${seed}: why ${why.join(' | ')}`);
      console.log(name, seed, r.node, r.mode, why.length);
    }
  }
  console.log(out);
  expect(out).toEqual([]);
}, 600000);
