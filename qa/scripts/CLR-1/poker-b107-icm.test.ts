// poker-critic CLR-1 B-107: ICM push/fold verdict. When is the $EV row unable to show the loss the bb verdict states?
import { it } from 'vitest';
import { rng } from '../../../src/lib/cards';
import { defaultDrillConfig, generateSpot, pickDrillNodes, scoreDecision } from '../../../src/lib/drill';
import { withSpotUnits } from '../../../src/lib/drillUnits';
import { fmtBuyIns, pctShare } from '../../../src/lib/format';
import { solveMultiPushFold } from '../../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../../src/lib/study';
import { sitePreset, withEventType } from '../../../src/lib/tournament';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { m } from '../../../tests/helpers';
it('icm', () => {
  const base = withEventType(sitePreset('stars'), 'freezeout');
  const out: string[] = [];
  for (const [stage, ftb] of [['mid', false], ['bubble', false], ['itm', false], ['finalTable', true], ['finalTable', false]] as const) {
    let wrong = 0, sameBi = 0, samePct = 0; const ex: string[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const c = { ...defaultDrillConfig(base), stage, ftBubble: ftb || undefined, model: 'icm', pko: false, tableSize: 8 } as any;
      let sp; try { sp = generateSpot(base, c, rng(seed)); } catch (e) { out.push(`${stage} seed ${seed} err ${(e as Error).message}`); continue; }
      const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
      const r0 = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1)[0]; if (!r0) continue;
      const r = withSpotUnits(r0, sp);
      for (let h = 0; h < 169; h++) for (const a of ['play', 'fold'] as const) {
        const s = scoreDecision(r as any, h, a); if (s.lossBb < 0.05 || s.lossBb >= 0.3) continue; wrong++;
        const bp = fmtBuyIns(s.evPlay * sp.pool), bf = fmtBuyIns(s.evFold * sp.pool), pp = pctShare(s.evPlay), pf = pctShare(s.evFold);
        if (bp === bf) sameBi++; if (pp === pf) samePct++;
        if (bp === bf && ex.length < 3) ex.push(`   seed ${seed} ${HAND_CLASSES[h].label} ${a}: mất ${s.lossBb.toFixed(2)}bb (${s.grade}); $EV shown play ${bp} (${pp}) · fold ${bf} (${pf}); real diff ${(Math.abs(s.evPlay - s.evFold) * sp.pool).toPrecision(3)} buy-in; pool ${sp.pool.toFixed(0)} left ${sp.settings.playersLeft}`);
      }
    }
    out.push(`${stage}${ftb ? '+ftb' : ''}: small loss 0.05-0.3bb ${wrong}, $EV buy-ins identical ${sameBi} (${(100 * sameBi / Math.max(1, wrong)).toFixed(0)}%), % pool identical ${samePct} (${(100 * samePct / Math.max(1, wrong)).toFixed(0)}%)\n${ex.join('\n')}`);
  }
  require('node:fs').writeFileSync('/tmp/pc-icm2.txt', out.join('\n'));
}, 600000);
