// T-9 poker-critic: hero-position conditioning of random tables (success rate, stacks seen), and hand-filter dealing.
import { rng } from '../../src/lib/cards';
import { customDrillErrors } from '../../src/lib/customDrill';
import { defaultDrillConfig, drillStageSettings, DrillConfig } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { dealFiltered, drawAtPos, nodesAtPos } from '../../src/lib/drillFilter';
import { satelliteSpot } from '../../src/lib/drillSatellite';
import { effectiveStack } from '../../src/lib/study';
import { sitePreset, withEventType } from '../../src/lib/tournament';
import { positionLabels } from '../../src/lib/pushfoldMulti';
import { handsError } from '../../src/lib/customDrill';
import { idx } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
const pko = sitePreset('gg'), fz = withEventType(pko, 'freezeout'), sat = withEventType(pko, 'satellite');
const rand = rng(7), N = 60;
const test = (name: string, b: typeof pko, p: Partial<DrillConfig>) => {
  const c = { ...defaultDrillConfig(b), pko: false, ...p } as DrillConfig;
  const errs = customDrillErrors({ settings: b, config: c });
  const st = drillStageSettings(b, c);
  const all = nodesAtPos(c);
  let ok = 0, draws = 0, eff = 0, seats: Record<number, number> = {}, types: Record<string, number> = {}, hs = 0;
  for (let i = 0; i < N; i++) try {
    const types0 = [all[i % all.length]];
    const s = drawAtPos(c.heroPos, (any) => { draws++; const nodes = any ? all : types0; return b.eventType === 'satellite' && c.stage === 'bubble' ? satelliteSpot(b, c, st, rand, nodes) : fieldSpot(b, { ...c, nodes }, st, rand); });
    ok++; const x = s.candidates[0]; eff += effectiveStack(s.game.stacks, x); hs += s.game.stacks[x.hero]; seats[s.game.stacks.length] = (seats[s.game.stacks.length] ?? 0) + 1; types[x.action] = (types[x.action] ?? 0) + 1;
  } catch { /* counted */ }
  console.log(`${name}: form ${errs.length ? 'REFUSED ' + errs[0] : 'ok'}; dealt ${ok}/${N}, draws/spot ${(draws / N).toFixed(1)}, mean hero ${(hs / ok).toFixed(1)} eff ${(eff / ok).toFixed(1)}, seats ${JSON.stringify(seats)}, ${JSON.stringify(types)}`);
};
for (const l of positionLabels(8)) test(`mid ${l} 5-15`, fz, { stage: 'mid', heroPos: [l] });
for (const l of ['UTG', 'CO', 'BTN', 'BB']) { test(`bubble ${l}`, fz, { stage: 'bubble', heroPos: [l] }); test(`FT ${l}`, fz, { stage: 'finalTable', heroPos: [l] }); test(`sat bubble ${l}`, sat, { stage: 'bubble', heroPos: [l] }); }
test('UTG open 13-20', fz, { stage: 'mid', heroPos: ['UTG'], nodes: ['open'], minBb: 13, maxBb: 20 });
test('UTG,HJ open 15-20', fz, { stage: 'mid', heroPos: ['UTG', 'HJ'], nodes: ['open'], minBb: 15, maxBb: 20 });
test('no pos, open 15-20', fz, { stage: 'mid', nodes: ['open'], minBb: 15, maxBb: 20 });
for (const h of ['22+, A2s+, KQo', 'AK', 'A5s-A2s', '55-88', '88-55', 'AKo:0.5', 'T9s+', 'KTo+ 22+', 'ako', '22+,A2s+,KTo+', 'A2+', 'random', '100%', 'AhKh', 'top 20%', 'Ax', 'QQ+/AK', '22+; AJs+', 'any', 'AA, KK, 72o', '77–99']) console.log(h.padEnd(18), '->', handsError(h) ?? 'ok');
// Filter shares: combos within a class set.
const r = { diffBb: Array(169).fill(3), shown: Array(169).fill(1) }; r.diffBb[idx('A5s')] = 0.1;
const cnt: Record<string, number> = {}; for (let i = 0; i < 20000; i++) { const l = HAND_CLASSES[dealFiltered(r, { hands: 'AA, AKo, A5s', hardShare: 0.6 }, rand).cls].label; cnt[l] = (cnt[l] ?? 0) + 1; }
console.log('AA,AKo,A5s hard 60% (A5s hard): expect A5s .6+.4*4/22=.673 AKo .218 AA .109', Object.fromEntries(Object.entries(cnt).map(([k, v]) => [k, v / 20000])));
