// poker-critic CLR-1: sweep stage / table label / players left / ICM field over sites, table sizes, field sizes.
import { it } from 'vitest';
import { rng } from '../../../src/lib/cards';
import { defaultDrillConfig, DRILL_STAGES, drillStageSettings, spotStageLabel, spotTableLabel, FT_BUBBLE_LABEL, DRILL_STAGE_LABELS } from '../../../src/lib/drill';
import { fieldSpot } from '../../../src/lib/drillField';
import { gameFromSettings } from '../../../src/lib/pushfoldMulti';
import { sitePreset, withFieldSize, withTableSize } from '../../../src/lib/tournament';

it('sweep', () => {
  const bad: string[] = []; const seen = new Map<string, number>();
  for (const site of ['gg', 'stars', 'wpt', 'live'] as const) for (const t of [2, 6, 7, 8, 9] as const) for (const field of [9, 12, 18, 45, 100, 500, 2000]) {
    let base;
    try { base = withTableSize(withFieldSize(sitePreset(site), field), t); } catch { continue; }
    for (const stage of DRILL_STAGES) for (const ftb of stage === 'finalTable' ? [false, true] : [false]) {
      const c = { ...defaultDrillConfig(base), tableSize: t, stage, ftBubble: ftb || undefined, mode: 'icm' } as any;
      let st; try { st = drillStageSettings(base, c); } catch { continue; }
      const rand = rng(7);
      for (let i = 0; i < 20; i++) {
        let sp; try { sp = fieldSpot(base, c, st, rand); } catch (e) { continue; }
        const n = sp.game.stacks.length, left = sp.settings.playersLeft, lab = spotStageLabel(sp), tl = spotTableLabel(n, sp.settings);
        const g = gameFromSettings(sp.settings, { mode: 'icm', stackSource: 'settings', uniformBb: 10 } as any);
        const fieldN = (g.game.field ?? []).reduce((a: number, f: any) => a + (f.count ?? 1), 0);
        const key = `${site} ${t}max f${field} ${stage}${ftb ? '+ftb' : ''}: ${lab} · ${tl} · còn ${left} · others ${g.others} field ${fieldN}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        if (g.others !== left - n) bad.push('others ' + key);
        if (lab === FT_BUBBLE_LABEL && left !== t + 1) bad.push('ftb ' + key);
        if (lab === DRILL_STAGE_LABELS.finalTable && left > n) bad.push('ft ' + key);
        if (stage !== 'finalTable' && left <= t) bad.push('one-table-nonFT ' + key);
        if (stage !== 'finalTable' && left === t + 1) bad.push('is-FT-bubble-but-labelled ' + key);
      }
    }
  }
  console.log([...seen.keys()].filter((k) => /f(9|12|18|45) /.test(k) || /finalTable/.test(k)).slice(0, 400).join('\n'));
  console.log('BAD', bad.length, '\n' + [...new Set(bad)].join('\n'));
});
