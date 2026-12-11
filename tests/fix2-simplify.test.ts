// FIX-2 /simplify: helpers introduced by the cleanup (effectiveChoice's allSeated fallback, seatedNote, seatedStages,
// fieldRows without a result).
import { describe, expect, it } from 'vitest';
import { defaultDrillConfig, drillStageSettings, DRILL_STAGES, seatedStages } from '../src/lib/drill';
import { fieldRows } from '../src/lib/icm';
import { effectiveChoice, gameFromSettings, PfChoice } from '../src/lib/pushfoldMulti';
import { editChoice, StudyChoice, studyGames } from '../src/lib/study';
import { allSeated, allSeatedMsg, defaultSettings, seatedNote, withCustomPayouts, withEventType } from '../src/lib/tournament';

const sat = withEventType(defaultSettings(), 'satellite');
const seated = { ...withCustomPayouts(sat, [0.25, 0.25, 0.25, 0.25]), playersLeft: 4 };
const icm: PfChoice = { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false };
const study: StudyChoice = { ...icm, action: 'open', heroFromBb: null, openerFromBb: 0 };

describe('effectiveChoice: ICM falls back to chipEV when everyone left has a seat', () => {
  it('seated: icm → chipEV; not seated or chipEV: the choice itself', () => {
    expect(allSeated(seated)).toBe(true);
    expect(effectiveChoice(seated, icm)).toEqual({ ...icm, mode: 'chipEV' });
    const open = { ...seated, playersLeft: 5 };
    expect(effectiveChoice(open, icm)).toBe(icm);
    const chip: PfChoice = { ...icm, mode: 'chipEV' };
    expect(effectiveChoice(seated, chip)).toBe(chip);
  });

  it('gameFromSettings keeps the mode it is given (drill / replay callers)', () => {
    expect(gameFromSettings(seated, icm).game.mode).toBe('icm');
  });

  it('Study solves chipEV, the comparison is off, and an edit keeps the stored ICM mode', () => {
    const g = studyGames(seated, study, 'icm');
    expect(g.choice.mode).toBe('chipEV');
    expect(g.compare).toBe('none');
    expect(g.games.map((x) => x.game.mode)).toEqual(['chipEV']);
    expect(editChoice(seated, study, { uniformBb: 12 })).toMatchObject({ mode: 'icm', uniformBb: 12 });
    expect(editChoice(seated, study, { mode: 'chipEV' }).mode).toBe('chipEV');
  });
});

describe('seatedNote', () => {
  it('allSeatedMsg when allSeated, else empty', () => {
    expect(seatedNote(seated)).toBe(allSeatedMsg(seated));
    expect(seatedNote({ ...seated, playersLeft: 5 })).toBe('');
    expect(seatedNote(defaultSettings())).toBe('');
  });
});

describe('seatedStages', () => {
  it('the drill stages whose stage settings are allSeated', () => {
    const draft = defaultDrillConfig(sat);
    const got = seatedStages(sat, draft);
    for (const stage of DRILL_STAGES) expect(got.has(stage), stage).toBe(allSeated(drillStageSettings(sat, { ...draft, stage })));
    expect(got.size).toBeGreaterThan(0);
    expect(seatedStages(defaultSettings(), defaultDrillConfig(defaultSettings())).size).toBe(0);
  });
});

describe('fieldRows without a result', () => {
  it('one row per non-empty group, $EV and chip share 0 (same as an all-zero result)', () => {
    const groups = [{ count: 3, stack: 10 }, { count: 0, stack: 5 }, { count: 2, stack: 20 }];
    expect(fieldRows(groups)).toEqual(fieldRows(groups, { groupEach: [0, 0, 0] }));
    expect(fieldRows(groups, null)).toEqual(fieldRows(groups, { groupEach: [0, 0, 0] }));
    expect(fieldRows(groups).map((r) => [r.count, r.avgStack, r.each, r.merged])).toEqual([[3, 10, 0, false], [2, 20, 0, false]]);
  });
});
