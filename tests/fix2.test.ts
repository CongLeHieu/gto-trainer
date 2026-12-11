// FIX-2: regression tests for every src/lib change of the package (B-16/17, B-20/23, B-21/69, B-64, B-65, B-67).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, DrillGrade, drillConfigErrors, drillRecord, DrillScore, drillStageSettings, drillStats, DRILL_STAGES, generateSpot,
} from '../src/lib/drill';
import { RNG_RULE } from '../src/lib/drillRng';
import { sessionReport } from '../src/lib/drillReport';
import { generateDrillSpot } from '../src/lib/drillSatellite';
import { tablePlan } from '../src/lib/drillTable';
import { pctShare } from '../src/lib/format';
import { HAND_CLASSES } from '../src/lib/hands';
import { fieldRows, icm, icmReport, poolBuyIns, realisticField } from '../src/lib/icm';
import { gameFromSettings } from '../src/lib/pushfoldMulti';
import { EV_TIE_BB, settingsHeroLabel, studyGames, StudyChoice, titleStack } from '../src/lib/study';
import * as trainer from '../src/lib/trainer';
import { allSeated, allSeatedMsg, sitePreset, TournamentSettings, withEventType, withFieldSize, withStage } from '../src/lib/tournament';

const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
/** Satellite, 100 entries → 10 seats, GG 8-max. */
const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(sat), tableSize: 8, pko: false, ...patch });

describe('B-17: pctShare', () => {
  it('tiny positive shares read "<0.01%", zero and others as before', () => {
    expect(pctShare(0.00004)).toBe('<0.01%');
    expect(pctShare(0.00001)).toBe('<0.01%');
    expect(pctShare(0.00005)).toBe('0.01%');
    expect(pctShare(0)).toBe('0.00%');
    expect(pctShare(0.25, 1)).toBe('25.0%');
    expect(pctShare(0.0004, 1)).toBe('<0.1%');
  });
});

describe('B-20: allSeated', () => {
  it('satellite with players left ≤ seats', () => {
    expect(sat.seats).toBe(10);
    expect(allSeated({ ...sat, playersLeft: 10 })).toBe(true);
    expect(allSeated({ ...sat, playersLeft: 9 })).toBe(true);
    expect(allSeated({ ...sat, playersLeft: 11 })).toBe(false);
    const gg = sitePreset('gg');
    for (const left of [2, 5, 10, 100]) expect(allSeated({ ...gg, playersLeft: left })).toBe(false);
    expect(allSeatedMsg({ ...sat, playersLeft: 9 })).toBe('ICM không áp dụng: mọi người còn lại (9) đều có ghế (10) — mọi hành động có cùng $EV.');
  });
});

describe('B-23: degenerate satellite drill stages', () => {
  it('ITM and final table are errors for 10 seats 8-max; early / bubble are not; PKO on turns the event into PKO', () => {
    const msg = (stage: DrillConfig['stage']) => allSeatedMsg(drillStageSettings(sat, cfg({ stage })));
    for (const stage of ['itm', 'finalTable'] as const) {
      expect(allSeated(drillStageSettings(sat, cfg({ stage })))).toBe(true);
      expect(drillConfigErrors(cfg({ stage }), sat)).toContain(msg(stage));
      expect(drillConfigErrors(cfg({ stage, pko: true, stacks: 'random' }), sat)).toEqual([]);
    }
    for (const stage of ['early', 'bubble'] as const) expect(drillConfigErrors(cfg({ stage }), sat)).toEqual([]);
    expect(DRILL_STAGES).toEqual(expect.arrayContaining(['early', 'bubble', 'itm', 'finalTable']));
  });
  it('a satellite with fewer seats than a table is not degenerate (3 seats, FT 9 left)', () => {
    const small = { ...withFieldSize(withEventType(sitePreset('stars'), 'satellite'), 30) };
    expect(small.seats).toBe(3);
    expect(allSeated(drillStageSettings(small, { ...defaultDrillConfig(small), tableSize: 9, stage: 'finalTable', pko: false }))).toBe(false);
  });
  it('tablePlan of allSeated settings: errors = [ALL_SEATED], no nodes', () => {
    const s: TournamentSettings = { ...withStage(sat, 'itm'), playersLeft: 8, stacks: [10, 12, 8, 15, 9, 11, 7, 14], heroSeat: 1, buttonSeat: 1 };
    const plan = tablePlan(s, { model: 'auto', pko: false, nodes: ['open', 'call'], rotate: false });
    expect(plan.errors).toEqual([allSeatedMsg(s)]);
    expect(plan.nodes).toEqual([]);
  });
  it('200 seeds of a satellite at the bubble stage never give allSeated settings', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const sp = generateDrillSpot(sat, cfg({ stage: 'bubble', stacks: 'random', model: 'icm' }), rng(seed));
      expect(allSeated(sp.settings), `seed ${seed}`).toBe(false);
    }
  });
});

describe('B-20: Study falls back to chipEV when everyone left has a seat', () => {
  const choice = (patch: Partial<StudyChoice> = {}): StudyChoice => ({
    action: 'open', heroFromBb: null, openerFromBb: 1, stackSource: 'uniform', uniformBb: 10, mode: 'icm', pko: false, ...patch,
  });
  it('stored ICM / chipEV ↔ ICM comparison → chipEV, no comparison', () => {
    const s = { ...withStage(sat, 'itm'), playersLeft: 10 };
    const sp = studyGames(s, choice(), 'icm');
    expect(sp.compare).toBe('none');
    expect(sp.choice.mode).toBe('chipEV');
    expect(sp.games.map((g) => g.game.mode)).toEqual(['chipEV']);
    // Not all seated: unchanged.
    const live = { ...s, playersLeft: 11 };
    expect(studyGames(live, choice(), 'icm').games.map((g) => g.game.mode)).toEqual(['chipEV', 'icm']);
  });
});

describe('B-21: titleStack', () => {
  it('uniform; per-seat differing; per-seat equal', () => {
    const open = { action: 'open' as const, hero: 6, opener: 6 };
    expect(titleStack([12, 12, 12, 12, 12, 12, 12, 12], open, false)).toBe('12bb');
    expect(titleStack([30, 30, 30, 30, 30, 30, 28, 8], open, true)).toBe('hiệu dụng 8bb (hero 28bb)');
    expect(titleStack([12.5, 12.5, 12.5], { action: 'call', hero: 2, opener: 0 }, true)).toBe('12.5bb');
  });
});

describe('B-69: settingsHeroLabel says why the hero moved', () => {
  const choice = (patch: Partial<StudyChoice> = {}): StudyChoice => ({
    action: 'open', heroFromBb: null, openerFromBb: 1, stackSource: 'uniform', uniformBb: 10, mode: 'chipEV', pko: false, ...patch,
  });
  it('n = 8: BB cannot open-shove; UTG never faces a shove', () => {
    // GG 8-max, button seat 1: seat 3 = BB, seat 4 = UTG.
    const s = { ...sitePreset('gg'), buttonSeat: 1 };
    const label = (heroSeat: number, patch: Partial<StudyChoice>) => {
      const x = { ...s, heroSeat };
      return settingsHeroLabel(x, studyGames(x, choice(patch), 'none'));
    };
    expect(label(3, {})).toBe('ghế 3: BB → SB (BB không open shove)');
    expect(label(4, { action: 'call' })).toBe('ghế 4: UTG → UTG+1 (UTG không gặp shove)');
    expect(label(1, {})).toBe('ghế 1: BTN');
    // Manual hero: no arrow.
    expect(label(3, { heroFromBb: 1 })).toBe('ghế 3: BB');
  });
  it('n = 3: BB → SB; BTN (position 0) → SB on a call node', () => {
    const s = { ...sitePreset('gg'), buttonSeat: 1, stacks: [10, 10, 10] }; // 3 per-seat stacks: a 3-handed table
    const label = (heroSeat: number, patch: Partial<StudyChoice>) => {
      const x = { ...s, heroSeat };
      return settingsHeroLabel(x, studyGames(x, choice({ stackSource: 'settings', ...patch }), 'none'));
    };
    expect(label(3, {})).toBe('ghế 3: BB → SB (BB không open shove)');
    expect(label(1, { action: 'call' })).toBe('ghế 1: BTN → SB (BTN không gặp shove)');
  });
  it('dogfood U-16: hero seat = BB with the SB at 28bb and the BB at 8bb → SB shove, effective 8bb', () => {
    const s: TournamentSettings = { ...sitePreset('gg'), buttonSeat: 1, heroSeat: 3, stacks: [30, 28, 8, 30, 30, 30, 30, 30] };
    const sp = studyGames(s, choice({ stackSource: 'settings' }), 'none');
    expect(settingsHeroLabel(s, sp)).toBe('ghế 3: BB → SB (BB không open shove)');
    const stacks = sp.games[0].game.stacks;
    expect(titleStack(stacks, sp.node, true)).toBe('hiệu dụng 8bb (hero 28bb)');
  });
});

describe('B-64: merged ICM field groups', () => {
  // Dogfood U-10: GG 8-max, real field distribution, 1,000 entries, 500 left, a table of 40bb seats.
  const s = withStage(withFieldSize(sitePreset('gg'), 1000), 'mid');
  const stacks = new Array(8).fill(s.avgStackBb);
  const others = realisticField(s.playersLeft - 8, s.avgStackBb);
  const rep = icmReport({ stacks, payouts: s.payouts, others });

  it('fixture: 500 left, avg 40bb, merged evaluation', () => {
    expect([s.playersLeft, s.avgStackBb]).toEqual([500, 40]);
    expect(rep.method).toBe('merged');
  });
  it('groupMerge only for merged results', () => {
    expect(rep.groupMerge).toHaveLength(others.length);
    expect(icm([30, 20, 10], [0.5, 0.3, 0.2]).groupMerge).toBeUndefined();
    expect(icm([30, 20], [0.5, 0.3, 0.2], [{ count: 2, stack: 10 }]).groupMerge).toBeUndefined();
    expect(icm(Array.from({ length: 30 }, (_, i) => i + 1), [0.5, 0.3, 0.2], undefined, { method: 'montecarlo', samples: 2000 }).groupMerge).toBeUndefined();
  });
  it('fieldRows: merged groups are one row (count summed, chip-preserving mean, shared each)', () => {
    const rows = fieldRows(others, rep);
    const merged = rows.filter((r) => r.merged);
    expect(merged).toHaveLength(1);
    const m = merged[0];
    expect(m.members).toEqual([1, 2]);
    expect(m.count).toBe(others[1].count + others[2].count);
    expect(m.count).toBe(344);
    expect(m.avgStack).toBeCloseTo((others[1].count * others[1].stack + others[2].count * others[2].stack) / m.count, 9);
    expect(m.avgStack.toFixed(1)).toBe('50.9');
    expect(m.each).toBe(rep.groupEach[1]);
    expect(Math.abs(rep.groupEach[1] - rep.groupEach[2])).toBeLessThan(1e-15); // one value up to rounding
    expect(m.chipShare).toBeCloseTo((others[1].count * rep.groupChipShare[1] + others[2].count * rep.groupChipShare[2]) / m.count, 12);
    // Unmerged input: one row per non-empty group, in order.
    const plain = fieldRows([{ count: 3, stack: 5 }, { count: 0, stack: 9 }, { count: 2, stack: 7 }], { groupEach: [0.1, 0, 0.2] });
    expect(plain.map((r) => [r.members, r.count, r.each, r.merged])).toEqual([[[0], 3, 0.1, false], [[2], 2, 0.2, false]]);
  });
  it('monotonicity: displayed rows (seats + field rows) sorted by stack have non-decreasing $EV', () => {
    const rows = [...stacks.map((x, i) => ({ stack: x, ev: rep.equity[i] })), ...fieldRows(others, rep).map((r) => ({ stack: r.avgStack, ev: r.each }))]
      .sort((a, b) => a.stack - b.stack);
    for (let i = 1; i < rows.length; i++) expect(rows[i].ev, JSON.stringify(rows)).toBeGreaterThanOrEqual(rows[i - 1].ev - 1e-12);
    // Before B-64 the 33.7bb group row showed 1.26 buy-ins above the 40bb seat's 1.01: now it is part of the 50.9bb row.
    const pool = poolBuyIns(s.fieldSize, s.bounty?.share ?? 0);
    expect((rep.equity[0] * pool).toFixed(2)).toBe('1.01');
  });
  it('pool conservation: Σ seats + Σ rows count × each = the paid pool', () => {
    const paid = s.payouts.slice(0, s.playersLeft).reduce((a, b) => a + b, 0);
    const total = rep.equity.reduce((a, b) => a + b, 0) + fieldRows(others, rep).reduce((a, r) => a + r.count * r.each, 0);
    expect(Math.abs(total - paid)).toBeLessThan(1e-9);
  });
});

describe('B-65(b): RNG rule', () => {
  it('worded conditionally', () => {
    expect(RNG_RULE('shove')).toBe('nếu tay hỗn hợp: shove khi RNG < tần suất shove của solver (%), ngược lại fold; tay thuần: bỏ qua RNG');
  });
});

describe('B-65(c): worst list skips losses within EV_TIE_BB', () => {
  const gg = sitePreset('gg');
  const score = (grade: DrillGrade, lossBb: number): DrillScore => ({
    action: 'fold', best: 'play', evPlay: 0, evFold: 0, freqChosen: 0, lossBb, stakeBb: 1, lossShare: null, grade,
  });
  let clock = Date.parse('2026-12-11T10:00:00Z');
  const rec = (seed: number, grade: DrillGrade, loss: number, timeout = false) => {
    const sp = generateSpot(gg, { ...defaultDrillConfig(gg), tableSize: 8, stage: 'early', nodes: ['open'] }, rng(seed));
    return drillRecord(sp, sp.candidates[0], idx('72o'), score(grade, loss), 's1', new Date((clock += 60_000)),
      timeout ? { timeout: true, tb: 5, ms: 5000 } : { tb: 5, ms: 2000 });
  };
  it('timeout records with loss 0 and 0.049 are not listed, 0.06 is; stats unchanged', () => {
    expect(EV_TIE_BB).toBe(0.05);
    const recs = [rec(1, 'inaccuracy', 0, true), rec(2, 'inaccuracy', 0.049, true), rec(3, 'inaccuracy', 0.06, true), rec(4, 'best', 0)];
    const rep = sessionReport(recs);
    expect(rep.worst.map((r) => r.ev_loss_bb)).toEqual([0.06]);
    expect(rep.stats).toEqual(drillStats(recs));
    expect(rep.stats.timeouts).toBe(3); // "Hết giờ: 3" unchanged
    expect(sessionReport(recs.slice(0, 2)).worst).toEqual([]);
  });
});

describe('B-67: cash content removed', () => {
  it('lib/presets.ts is gone; trainer.ts exports only isNearBoundary and dealWeighted (+ the Dealt type)', () => {
    expect(existsSync(join(__dirname, '../src/lib/presets.ts'))).toBe(false);
    expect(Object.keys(trainer).sort()).toEqual(['dealWeighted', 'isNearBoundary']);
    const src = readFileSync(join(__dirname, '../src/lib/trainer.ts'), 'utf8');
    const exported = [...src.matchAll(/^export (?:function|const|interface|type) (\w+)/gm)].map((m) => m[1]).sort();
    expect(exported).toEqual(['Dealt', 'dealWeighted', 'isNearBoundary']);
  });
  it('the game builder no longer depends on presets (sanity: a GG game still builds)', () => {
    expect(gameFromSettings(sitePreset('gg'), { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false }).errors).toEqual([]);
  });
});
