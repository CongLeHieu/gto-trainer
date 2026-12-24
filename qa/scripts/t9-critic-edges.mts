// T-9 poker-critic: refusals the form gets wrong, stale bounties, stage / players-left mismatch, new-spot defaults.
import { bountyMean, sitePreset, summarize, withEventType, withFieldSize } from '../../src/lib/tournament';
import { newSpot, resizeSpot, stageDefaults, spotSettings } from '../../src/lib/customDrill';
import { gameFromSettings, positionLabels, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../../src/lib/study';
import { rangePercent } from '../../src/lib/hands';
import { build, form, m, run } from './t9-critic-lib.mts';
const pko = sitePreset('gg'), fz = withEventType(pko, 'freezeout'), sng = withFieldSize(withEventType({ ...pko, tableSize: 9 }, 'sng'), 9);
const direct = (name: string, b: typeof pko, f: ReturnType<typeof form>) => {
  const d = build(b, f);
  const g = gameFromSettings(d.settings, { mode: 'icm', stackSource: 'settings', uniformBb: 10, pko: b === pko }).game;
  const r = studyReport(m, g, solveMultiPushFold(m, g, STUDY_SOLVE), { action: 'call', hero: f.hero, opener: f.villain! });
  console.log(`${name}: call ${rangePercent(r.freq).toFixed(1)}%, reach ${(100 * r.nodeReach).toFixed(1)}%, be ${(100 * r.breakEven).toFixed(1)}%, rare ${r.rare}`);
};
const w = process.argv[2];
if (w === 'a') {
  console.log('--- covering shover: form refuses, solver has a real node');
  for (const [n, b] of [['fz', fz], ['pko', pko]] as const) for (const st of ['mid', 'bubble'] as const) {
    for (const sb of [10, 20, 21, 40]) {
      const f = form(b, st, [20, 20, 20, 20, 20, 20, sb, 10], 'BB', 'SB');
      if (sb === 21 || sb === 40) await run(`${n} ${st} BB10 v SB${sb}`, b, f);
      direct(`  direct ${n} ${st} BB10 v SB${sb}`, b, f);
    }
  }
  console.log('--- hero covers a short table');
  await run('UTG 25, everyone else 10', fz, form(fz, 'mid', [25, 10, 10, 10, 10, 10, 10, 10], 'UTG', null));
  await run('CO 21, BTN/SB/BB 8', fz, form(fz, 'mid', [30, 30, 30, 30, 21, 8, 8, 8], 'CO', null));
} else if (w === 'b') {
  console.log('--- bounties kept on a stage change / resize');
  const base = [14, 12, 25, 22, 10, 12];
  const mid = form(pko, 'mid', base, 'BB', 'SB', { bounties: Array(6).fill(1.5) });
  const ft = { ...mid, ...stageDefaults(pko, 'finalTable', 6) };
  console.log('mean mid', bountyMean(1000, 500, .5), 'FT6', bountyMean(1000, 6, .5));
  await run('FT, bounties entered at mid (1.5x) kept', pko, ft);
  await run('FT, default mean', pko, { ...ft, bounties: undefined });
  const f6 = { ...ft, bounties: Array(6).fill(13) };
  const up = resizeSpot(pko, f6, 8);
  console.log('resize 6->8 at FT: bounties', up.bounties, 'stacks', up.stacks);
  console.log('--- stage vs players left');
  const T = [30, 25, 22, 35, 18, 8, 14, 12];
  await run('early preset', fz, form(fz, 'early', T, 'BB', 'BTN'));
  await run('label early, 151 left (stone bubble)', fz, form(fz, 'early', T, 'BB', 'BTN', { playersLeft: 151, avgStackBb: 28 }));
  await run('label bubble, 151 left', fz, form(fz, 'bubble', T, 'BB', 'BTN'));
  await run('label bubble, 600 left', fz, form(fz, 'bubble', T, 'BB', 'BTN', { playersLeft: 600 }));
} else if (w === 'c') {
  console.log('--- SNG / small field bubble defaults');
  for (const [n, b] of [['sng9', sng], ['sng18', withFieldSize(sng, 18)], ['fz18', withFieldSize(fz, 18)], ['fz45', withFieldSize(fz, 45)]] as const) for (const st of ['bubble', 'nearBubble', 'itm', 'ftBubble'] as const) {
    const s = { ...b, stage: st };
    const f = newSpot(s);
    console.log(n, st, 'paid', s.payouts.length, 'new spot: seats', f.stacks.length, 'left', f.playersLeft, '| after resize to 4: left', resizeSpot(s, f, 4).playersLeft);
  }
  console.log(summarize(sng));
  await run('sng9 "Bubble" as created (9 left)', sng, { ...newSpot({ ...sng, stage: 'bubble' }), hero: 8, villain: 7 });
  await run('sng9 "Bubble" resized to 4', sng, { ...resizeSpot(sng, { ...newSpot({ ...sng, stage: 'bubble' }), hero: 8, villain: 7 }, 4) });
  await run('sng9 real bubble 4 left', sng, form(sng, 'bubble', [15, 15, 15, 15], 'BB', 'SB', { playersLeft: 4 }));
  console.log('--- FT bubble');
  for (const n of [4, 5, 6, 8]) { const f = form(fz, 'ftBubble', Array(n).fill(12), 'BB', 'SB'); console.log(n, 'seats -> left', f.playersLeft, 'tableSize', spotSettings(fz, f).tableSize); }
  await run('FT bubble 5 seats (6 left)', fz, form(fz, 'ftBubble', [30, 25, 20, 12, 12], 'BB', 'SB'));
  await run('same, 9 left (8-max)', fz, form(fz, 'ftBubble', [30, 25, 20, 12, 12], 'BB', 'SB', { playersLeft: 9 }));
  console.log(positionLabels(8), positionLabels(9), positionLabels(6), positionLabels(5));
} else {
  console.log('--- new spot: 15bb table in a 40bb field');
  for (const [n, b] of [['fz', fz], ['pko', pko]] as const) for (const st of ['mid', 'bubble'] as const) for (const avg of [st === 'mid' ? 40 : 28, 15]) {
    await run(`${n} ${st} avg ${avg}`, b, { ...newSpot({ ...b, stage: st }), avgStackBb: avg });
  }
  await run(`fz bubble 15bb table with a normal 28bb table`, fz, form(fz, 'bubble', [45, 30, 22, 18, 35, 10, 24, 40], 'BTN', null));
}
