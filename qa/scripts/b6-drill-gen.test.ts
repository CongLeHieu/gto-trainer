// QA B-6 reviewer: generateSpot over every stage x table size x stacks x pko x model; reports thrown errors.
import { test } from 'vitest';
import { defaultDrillConfig, DRILL_STAGES, generateSpot, drawStacks } from '../../src/lib/drill';
import { defaultSettings, EVENT_TYPES, withEventType } from '../../src/lib/tournament';
const DEFAULT_SETTINGS = defaultSettings();
import { TABLE_SIZES } from '../../src/lib/tournament';
import { rng as mulberry32 } from '../../src/lib/cards';
test('generate all configs', () => {
  const errs = new Map<string, number>();
  let total = 0;
  for (const ev of EVENT_TYPES) for (const stage of DRILL_STAGES) for (const tableSize of TABLE_SIZES) for (const stacks of ['equal', 'random'] as const)
    for (const pko of [false, true]) for (const model of ['auto', 'chipEV', 'icm'] as const) for (const [minBb, maxBb] of [[2, 2], [2, 20], [5, 15], [20, 20], [2.3, 2.4]]) {
      const c = { ...defaultDrillConfig(DEFAULT_SETTINGS), stage, tableSize, stacks, pko, model, minBb, maxBb };
      const rand = mulberry32(total + 1);
      for (let i = 0; i < 5; i++) {
        total++;
        try { generateSpot(withEventType(DEFAULT_SETTINGS, ev), c, rand); } catch (e) { const k = `${ev}/${stage}/${tableSize}/${stacks}/${pko}/${model}/${minBb}-${maxBb}: ${(e as Error).message}`; errs.set(k, (errs.get(k) ?? 0) + 1); }
      }
    }
  console.log('total', total, 'nerr', errs.size); const by = new Map<string, number>(); for (const [k] of errs) { const kk = k.replace(/\/(equal|random)\/(true|false)\/\w+\/[\d.]+-[\d.]+/, ''); by.set(kk, (by.get(kk) ?? 0) + 1); } console.log([...by]);
  console.log(drawStacks({ minBb: 2.3, maxBb: 2.4, stacks: 'random', tableSize: 3 }, Math.random));
});
