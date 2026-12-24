// T-9 poker-critic: how often blind-vs-blind PKO spots are refused as "no real decision", and why the early PKO BB node is rare.
import { sitePreset, withEventType } from '../../src/lib/tournament';
import { rangePercent } from '../../src/lib/hands';
import { form, run } from './t9-critic-lib.mts';
const pko = sitePreset('gg');
const w = process.argv[2];
if (w === 'a') for (const x of [6, 8, 10, 12, 15, 20]) await run(`mid PKO SB ${x} v BB ${x}`, pko, form(pko, 'mid', [20, 20, 20, 20, 20, 20, x, x], 'SB', null));
if (w === 'b') for (const [sb, bb] of [[10, 15], [15, 10], [12, 25], [15, 8]]) { await run(`mid PKO SB ${sb} v BB ${bb}`, pko, form(pko, 'mid', [20, 20, 20, 20, 20, 20, sb, bb], 'SB', null)); await run(`mid PKO BB ${bb} v SB ${sb}`, pko, form(pko, 'mid', [20, 20, 20, 20, 20, 20, sb, bb], 'BB', 'SB')); }
if (w === 'c') {
  const o = await run('early PKO BB12 v BTN8', pko, form(pko, 'early', [30, 25, 22, 35, 18, 8, 14, 12], 'BTN', null));
  console.log('early PKO BTN8 shoves', rangePercent(o!.r.freq).toFixed(1), 'responders call', o!.r.responders.map((x) => `${x.pos}:${rangePercent(x.range).toFixed(1)}`).join(' '));
  const z = await run('bubble PKO BTN8', pko, form(pko, 'bubble', [30, 25, 22, 35, 18, 8, 14, 12], 'BTN', null));
  console.log('responders', z!.r.responders.map((x) => `${x.pos}:${rangePercent(x.range).toFixed(1)}`).join(' '));
  await run('mid PKO BB12 v BTN8', pko, form(pko, 'mid', [30, 25, 22, 35, 18, 8, 14, 12], 'BB', 'BTN'));
  await run('FT PKO 8 BB12 v BTN8', pko, form(pko, 'finalTable', [30, 25, 22, 35, 18, 8, 14, 12], 'BB', 'BTN'));
}
