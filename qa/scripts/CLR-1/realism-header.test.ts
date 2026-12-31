// realism-checker CLR-1: the random-table header (DrillRun.tsx:627) over sites, table sizes, events, stages.
// Checks the table split against real balancing and the stage words against players left / paid.
import { it } from 'vitest';
import { rng } from '../../../src/lib/cards';
import { defaultDrillConfig, DRILL_STAGES, spotStageLabel, spotTableLabel, FT_BUBBLE_LABEL } from '../../../src/lib/drill';
import { generateDrillSpot } from '../../../src/lib/drillSatellite';
import { paidCount, sitePreset, withEventType, withFieldSize, withTableSize } from '../../../src/lib/tournament';

it('header sweep', () => {
  const bad = new Map<string, number>(); const seen = new Map<string, number>();
  for (const site of ['gg', 'stars'] as const) for (const ev of ['freezeout', 'pko', 'satellite', 'sng'] as const) for (const t of [6, 8, 9] as const) for (const field of [9, 18, 100, 1000]) {
    let base: any;
    try { base = withEventType(withTableSize(withFieldSize(sitePreset(site), field), t), ev); } catch { continue; }
    for (const stage of [...DRILL_STAGES, 'ftBubble'] as const) {
      const c = { ...defaultDrillConfig(base), tableSize: t, stage: stage === 'ftBubble' ? 'finalTable' : stage, ...(stage === 'ftBubble' ? { ftBubble: true } : {}) } as any;
      const rand = rng(11);
      for (let i = 0; i < 25; i++) {
        let sp: any; try { sp = generateDrillSpot(base, c, rand); } catch { continue; }
        const n = sp.game.stacks.length, s = sp.settings, left = s.playersLeft, paid = paidCount(s);
        const lab = spotStageLabel(sp), tl = spotTableLabel(n, s);
        const head = `${lab} · ${tl} · còn ${left}/${s.fieldSize}, ${paid} trả`;
        const key = `${site} ${ev} ${t}max f${field} ${stage}: ${head}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        const tables = Math.ceil(left / s.tableSize), fullest = Math.ceil(left / tables);
        const flag = (k: string) => bad.set(`${k} | ${key}`, (bad.get(`${k} | ${key}`) ?? 0) + 1);
        if (n !== fullest && n !== Math.min(left, s.tableSize)) flag('seats-not-balanced');
        if (n > fullest) flag('impossible-table (more seats than balancing allows)');
        if (lab === FT_BUBBLE_LABEL && left !== s.tableSize + 1) flag('ftb-left');
        if (/Bàn cuối/.test(lab) && !/Bubble/.test(lab) && left > n) flag('ft-left>seats');
        if (/^Bubble$|Bubble \(/.test(lab) && left !== paid + 1 && left > paid + Math.max(2, Math.round(0.1 * paid))) flag('bubble-far');
        if (/ITM|trong tiền/i.test(lab) && left > paid) flag('itm-not-paid');
        if (left <= s.tableSize && !/Bàn cuối|Bubble|ITM|trong tiền/i.test(lab)) flag('one-table-not-FT');
      }
    }
  }
  const out: string[] = []; const log = (x: any, y?: any) => out.push(y === undefined ? String(x) : x + ' ' + y); log('BAD', bad.size); for (const [k, v] of bad) log(v, k);
  log('--- sample'); log([...seen.keys()].filter((k) => /gg freezeout 8max f1000|gg satellite 8max f100 |gg sng 6max f9 /.test(k)).join('\n'));
  require('fs').writeFileSync('/tmp/realism-header.txt', out.join('\n'));
});
