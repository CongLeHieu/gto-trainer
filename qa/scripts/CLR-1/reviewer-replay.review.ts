// Reviewer CLR-1: the header of a "Drill lại" replay of an FT-bubble hand, and the stage label of "Bàn của tôi" records.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { rng } from '../../../src/lib/cards';
import { defaultDrillConfig, drillRecord, DrillScore, drillStageSettings, spotStageLabel, spotTableLabel } from '../../../src/lib/drill';
import { fieldSpot } from '../../../src/lib/drillField';
import { stageConfig } from '../../../src/lib/drillLevel';
import { recordStageLabel, replaySpot } from '../../../src/lib/drillReport';
import { sitePreset, STAGE_LABELS, withTableSize } from '../../../src/lib/tournament';
it('replay header', () => {
  const out: string[] = [];
  for (const t of [7, 8, 9] as const) {
    const base = withTableSize(sitePreset('gg'), t);
    const c = stageConfig({ ...defaultDrillConfig(base), tableSize: t }, 3, base, { stage: 'finalTable', ftBubble: true });
    const sp = fieldSpot(base, c, drillStageSettings(base, c), rng(7));
    const rec = drillRecord(sp, sp.candidates[0], 0, { action: 'fold', best: 'fold', evPlay: 0, evFold: 0, freqChosen: 1, lossBb: 0, stakeBb: 1, lossShare: 0, grade: 'best' } as DrillScore, 's');
    const rp = replaySpot(base, rec);
    out.push(`${t}-max original: ${spotStageLabel(sp)} · ${spotTableLabel(sp.game.stacks.length, sp.settings)} · còn ${sp.settings.playersLeft}`);
    out.push(`${t}-max replay:   ${rp ? `${spotStageLabel(rp.spot)} · ${spotTableLabel(rp.spot.game.stacks.length, rp.spot.settings)} · còn ${rp.spot.settings.playersLeft}` : 'null'}`);
  }
  // "Bàn của tôi" record: header STAGE_LABELS[table.stage], report recordStageLabel.
  for (const [ts, ds] of [['nearBubble', 'bubble'], ['ftBubble', 'finalTable']] as const) {
    const rec = { stage: ds, spot: { table: { stage: ts, avg: 20, seats: [1, 2] }, playersLeft: 10, n: 9 } } as never;
    out.push(`table ${ts}: header "${STAGE_LABELS[ts]}" report "${recordStageLabel(rec)}"`);
  }
  writeFileSync('/tmp/replay.txt', out.join('\n'));
});
