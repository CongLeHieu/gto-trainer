import { explainDecision } from '../src/lib/drillExplain';
import { describe, it, expect } from 'vitest';
import { rng } from '../src/lib/cards';
import { withSpotUnits } from '../src/lib/drillUnits';
import { HAND_CLASSES } from '../src/lib/hands';
import {
  appendLocalHistory, BOUNTY_CAP, bountyMean, dealHand, defaultDrillConfig, DrillConfig, drillConfigErrors, drillMode, drillRecord, DrillRecord,
  drillStageOf, drillStats, generateSpot, gradeOf, hardClasses, HARD_BB, historySummary, LOCAL_HISTORY_MAX, nodesOf,
  parseLocalHistory, pickDrillNodes, readRecord, scoreDecision, drawStacks, drillPko, followSettings, withoutDecision,
} from '../src/lib/drill';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { evBand, shownFreq, studyReport, STUDY_SOLVE, StudyReport } from '../src/lib/study';
import { defaultPlayersLeft, sitePreset, withEventType, withStage, withTableSize } from '../src/lib/tournament';
import { m } from './helpers';

const N = 169;
const gg = sitePreset('gg'); // PKO, 8-max, BB ante
const stars = sitePreset('stars'); // re-entry, 9-max
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), pko: true, ...patch });

/** A synthetic node report: diff per class (bb, chipValue 1), freq from the sign, fold EV 10. */
function fakeReport(diff: (h: number) => number, mode: 'chipEV' | 'icm' = 'chipEV', chipValue = 1) {
  const diffBb = Array.from({ length: N }, (_, h) => diff(h));
  const freq = diffBb.map((d) => (d > 0 ? 1 : d < 0 ? 0 : 0.5));
  const evFold = new Array<number>(N).fill(10 * chipValue);
  const evAction = diffBb.map((d, h) => evFold[h] + d * chipValue);
  return { diffBb, freq, band: freq.map((f, h) => evBand(f, diffBb[h])), shown: freq.map((f, h) => shownFreq(f, diffBb[h])), evFold, evAction, chipValue, mode };
}

describe('drill: config', () => {
  it('stage mapping and defaults from the settings', () => {
    expect(['early', 'mid', 'nearBubble', 'bubble', 'itm', 'ftBubble', 'finalTable'].map((s) => drillStageOf(s as never)))
      .toEqual(['early', 'mid', 'bubble', 'bubble', 'itm', 'finalTable', 'finalTable']); // FT bubble: one table left (QA B-6 P-7)
    const d = defaultDrillConfig(gg);
    // PKO off by default in the early stage (bounty dwarfs short stacks), on later in a bounty event. GG's preset stage
    // is mid, its own drill stage since B-59; the default stacks are the realistic field.
    expect([d.tableSize, d.pko, d.stage, d.stacks]).toEqual([8, true, 'mid', 'field']);
    expect(defaultDrillConfig(withStage(gg, 'early')).pko).toBe(false);
    expect(defaultDrillConfig(withStage(gg, 'bubble')).pko).toBe(true);
    expect(defaultDrillConfig(stars).pko).toBe(false);
    expect(drillConfigErrors(d)).toEqual([]);
  });

  it('validation (Vietnamese)', () => {
    expect(drillConfigErrors(cfg({ minBb: 1 }))).toHaveLength(1);
    expect(drillConfigErrors(cfg({ minBb: 15, maxBb: 10 }))[0]).toMatch(/nhỏ nhất/);
    expect(drillConfigErrors(cfg({ nodes: [] }))[0]).toMatch(/loại tình huống/);
    expect(drillConfigErrors(cfg({ hardShare: 1.5 }))).toHaveLength(1);
    expect(() => generateSpot(gg, cfg({ maxBb: 50 }))).toThrow(/Stack/);
  });

  it('EV model: auto = chipEV early, ICM later; PKO only with per-seat stacks', () => {
    expect(drillMode({ model: 'auto', stage: 'early' })).toBe('chipEV');
    expect(drillMode({ model: 'auto', stage: 'bubble' })).toBe('icm');
    expect(drillMode({ model: 'chipEV', stage: 'finalTable' })).toBe('chipEV');
    expect(drillPko({ pko: true, stacks: 'equal' })).toBe(false);
    expect(drillPko({ pko: true, stacks: 'random' })).toBe(true);
  });
});

describe('drill: spot generation', () => {
  it('stacks: equal = one whole bb depth in range; random = per seat, 0.5bb steps, in range', () => {
    const r = rng(5);
    for (let i = 0; i < 50; i++) {
      const e = drawStacks({ minBb: 5, maxBb: 15, stacks: 'equal', tableSize: 8 }, r);
      expect(new Set(e).size).toBe(1);
      expect(Number.isInteger(e[0]) && e[0] >= 5 && e[0] <= 15).toBe(true);
      const x = drawStacks({ minBb: 5, maxBb: 15, stacks: 'random', tableSize: 8 }, r);
      expect(x).toHaveLength(8);
      expect(x.every((s) => s >= 5 && s <= 15 && Number.isInteger(s * 2))).toBe(true);
    }
  });

  it('nodes: every open seat but the BB, every (opener, hero) pair', () => {
    expect(nodesOf(8, 'open')).toHaveLength(7);
    expect(nodesOf(8, 'call')).toHaveLength(28);
    expect(nodesOf(8, 'call').every((n) => n.opener < n.hero)).toBe(true);
    expect(nodesOf(2, 'call')).toEqual([{ action: 'call', hero: 1, opener: 0 }]);
  });

  it('settings: table size, stage preset (players left), mode, bounties; deterministic per seed', () => {
    const c = cfg({ stage: 'bubble', tableSize: 6, nodes: ['call'] });
    const a = generateSpot(gg, c, rng(11));
    const b = generateSpot(gg, c, rng(11));
    expect(a.game).toEqual(b.game);
    expect(a.candidates).toEqual(b.candidates);
    expect(a.game.stacks).toHaveLength(6);
    expect(a.game.mode).toBe('icm');
    // Bubble: from the stone bubble (preset, paid + 1) to ≈ 10% above the money (QA B-6 P-5).
    const bubble = withStage(withTableSize(gg, 6), 'bubble');
    const paid = bubble.payouts.length;
    expect(defaultPlayersLeft(bubble)).toBe(paid + 1);
    expect(a.settings.playersLeft).toBeGreaterThanOrEqual(paid + 1);
    expect(a.settings.playersLeft).toBeLessThanOrEqual(Math.round(1.1 * paid));
    expect(a.nodeType).toBe('call');
    expect(a.candidates).toHaveLength(15);
    // PKO bounties: at least the starting bounty, in 0.25 steps, capped around the stage mean (QA B-6 P-3)
    const mean = bountyMean(a.settings.fieldSize, a.settings.playersLeft, 0.5);
    expect(a.game.bounty!.units.every((u) => u >= 1 && u <= BOUNTY_CAP * mean + 0.25 && Number.isInteger(u * 4))).toBe(true);
    expect(a.pool).toBeCloseTo(gg.fieldSize * 0.5);
    // Equal stacks: no bounty (everyone covers everyone); non-bounty event + PKO → switched to PKO.
    expect(generateSpot(gg, cfg({ stacks: 'equal' }), rng(1)).game.bounty).toBeUndefined();
    expect(generateSpot(stars, cfg({ pko: true }), rng(1)).settings.eventType).toBe('pko');
    expect(generateSpot(stars, cfg({ pko: false }), rng(1)).game.bounty).toBeUndefined();
    // Final table: the table is all that is left.
    const ft = generateSpot(stars, cfg({ stage: 'finalTable', tableSize: 9, pko: false }), rng(2));
    expect(ft.settings.playersLeft).toBe(ft.game.stacks.length); // 3–9 left (B-88)
    expect(ft.game.field ?? []).toEqual([]);
    expect(generateSpot(gg, cfg({ stage: 'early' }), rng(2)).game.mode).toBe('chipEV');
  });

  it('pickDrillNodes skips rare and forced nodes', () => {
    const nodes = nodesOf(4, 'call');
    const marks = [{ rare: true, forced: false }, { rare: false, forced: true }, { rare: false, forced: false, id: 3 }];
    let i = 0;
    expect(pickDrillNodes(nodes, () => marks[i++], 1)[0]).toEqual(marks[2]);
    expect(pickDrillNodes(nodes, () => ({ rare: true, forced: false }), 1)).toEqual([]);
  });
});

describe('drill: dealing weighted toward non-trivial hands', () => {
  // Pairs and suited hands well inside "play" (+3bb), offsuit hands fold (−3bb), a few hands near the line.
  const near = new Set([HAND_CLASSES.findIndex((h) => h.label === 'A2o'), HAND_CLASSES.findIndex((h) => h.label === 'K9o')]);
  const r = fakeReport((h) => (near.has(h) ? 0.2 : HAND_CLASSES[h].type === 'offsuit' ? -3 : 3));
  const hard = new Set(hardClasses(r));

  it('hard classes: |diff| ≤ HARD_BB and the strategy boundary', () => {
    for (const h of near) expect(hard.has(h)).toBe(true);
    for (let h = 0; h < N; h++) if (Math.abs(r.diffBb[h]) <= HARD_BB) expect(hard.has(h)).toBe(true);
    // AA (row 0, col 0) neighbours AKo (fold) but is 3bb from the line: not a hard decision (QA B-6 P-4).
    expect(hard.has(HAND_CLASSES.findIndex((h) => h.label === 'AA'))).toBe(false);
    // A boundary hand within HARD_EDGE_BB of the line is hard.
    const edge = fakeReport((h) => (HAND_CLASSES[h].label === 'AA' ? 0.8 : HAND_CLASSES[h].type === 'offsuit' ? -3 : 3));
    expect(hardClasses(edge)).toContain(HAND_CLASSES.findIndex((h) => h.label === 'AA'));
    // A hand surrounded by the same action and far from the line is not hard.
    const deep = fakeReport(() => 3);
    expect(hardClasses(deep)).toEqual([]);
  });

  it('share 1 = only hard hands; share 0 = uniform cards; share p ≈ p + (1 − p) × hard combo share', () => {
    const rand = rng(42);
    for (let i = 0; i < 500; i++) {
      const d = dealHand(r, 1, rand);
      expect(d.hard).toBe(true);
      expect(hard.has(d.cls)).toBe(true);
      expect(d.cards[0]).not.toBe(d.cards[1]);
      expect(HAND_CLASSES[d.cls].combos.some(([a, b]) => (a === d.cards[0] && b === d.cards[1]) || (a === d.cards[1] && b === d.cards[0]))).toBe(true);
    }
    const hardCombos = [...hard].reduce((a, h) => a + HAND_CLASSES[h].combos.length, 0) / 1326;
    const T = 20000;
    let inHard0 = 0, inHard6 = 0;
    for (let i = 0; i < T; i++) {
      if (hard.has(dealHand(r, 0, rand).cls)) inHard0++;
      if (hard.has(dealHand(r, 0.6, rand).cls)) inHard6++;
    }
    expect(inHard0 / T).toBeCloseTo(hardCombos, 1);
    expect(inHard6 / T).toBeCloseTo(0.6 + 0.4 * hardCombos, 1);
  });

  it('no hard hands: always uniform', () => {
    const d = dealHand(fakeReport(() => 3), 1, rng(1));
    expect(d.hard).toBe(false);
  });
});

describe('drill: scoring and grades', () => {
  const at = (label: string) => HAND_CLASSES.findIndex((h) => h.label === label);
  const losses: Record<string, number> = { AA: 5, KK: 0.7, QQ: 0.2, JJ: 0.03, TT: -2 };
  const r = fakeReport((h) => losses[HAND_CLASSES[h].label] ?? 1);

  it('best action = higher EV; EV loss = EV(best) − EV(chosen); stake = |difference|', () => {
    const s = scoreDecision(r, at('AA'), 'fold');
    expect([s.best, s.lossBb, s.stakeBb, s.grade]).toEqual(['play', 5, 5, 'blunder']);
    expect(s.lossShare).toBeNull();
    const ok = scoreDecision(r, at('AA'), 'play');
    expect([ok.lossBb, ok.grade, ok.freqChosen]).toEqual([0, 'best', 1]);
    expect(scoreDecision(r, at('TT'), 'fold').grade).toBe('best');
    expect(scoreDecision(r, at('TT'), 'play').lossBb).toBe(2);
  });

  it('thresholds (bb): correct < 0.05, inaccuracy < 0.3, mistake < 1, else blunder', () => {
    expect(scoreDecision(r, at('JJ'), 'fold').grade).toBe('correct');
    expect(scoreDecision(r, at('QQ'), 'fold').grade).toBe('inaccuracy');
    expect(scoreDecision(r, at('KK'), 'fold').grade).toBe('mistake');
    expect(gradeOf(0.999, 0)).toBe('mistake');
    expect(gradeOf(1, 0)).toBe('blunder');
  });

  // B-10: gradeOf has no stage argument any more (the stale 3rd argument was removed; assertions unchanged).
  it('the bubble uses the same limits (QA B-6 P-1: ICM losses in the hero\'s chips already price the bubble)', () => {
    expect(scoreDecision(r, at('QQ'), 'fold').grade).toBe('inaccuracy');
    expect(scoreDecision(r, at('KK'), 'fold').grade).toBe('mistake');
    expect(gradeOf(0.1, 0)).toBe('inaccuracy');
    expect(gradeOf(0.04, 0)).toBe('correct');
  });

  it('mixed hands: the solver plays the chosen action ≥ 25% → correct below the inaccuracy limit', () => {
    expect(gradeOf(0.1, 0.4)).toBe('correct');
    expect(gradeOf(0.1, 0.1)).toBe('inaccuracy');
    expect(gradeOf(0.5, 0.4)).toBe('mistake');
  });

  it('ICM units: loss as share of the pool; bb-equivalent at the table chip value', () => {
    // chipValue 0.001 share of the pool per bb: a 0.4bb-equivalent loss = 0.0004 of the pool.
    const icm = fakeReport((h) => (h === 0 ? 0.4 : -1), 'icm', 0.001);
    const s = scoreDecision(icm, 0, 'fold');
    expect(s.lossBb).toBeCloseTo(0.4, 9);
    expect(s.lossShare).toBeCloseTo(0.0004, 12);
    expect(s.grade).toBe('mistake');
  });
});

describe('drill: session aggregates and history', () => {
  const row = (grade: DrillRecord['grade'], loss: number, stake: number, icm: number | null = null, extra: Partial<DrillRecord> = {}) =>
    ({ grade, ev_loss_bb: loss, stake_bb: stake, ev_loss_icm: icm, session_id: 's1', stage: 'early', node: 'open', created_at: '2026-12-01T10:00:00Z', ...extra }) as DrillRecord;

  it('EV-weighted accuracy, EV lost, bb/100, grade counts, ICM totals', () => {
    const s = drillStats([row('best', 0, 3), row('best', 0, 0.01), row('blunder', 1, 1, 0.002), row('correct', 0.02, 0.02)]);
    expect(s.n).toBe(4);
    expect(s.lossBb).toBeCloseTo(1.02);
    expect(s.stakeBb).toBeCloseTo(4.03);
    expect(s.accuracy).toBeCloseTo(100 * (1 - 1.02 / 4.03));
    expect(s.bbPer100).toBeCloseTo(25.5);
    expect(s.counts).toEqual({ best: 2, correct: 1, inaccuracy: 0, mistake: 0, blunder: 1 });
    expect([s.icmN, s.lossShare]).toEqual([1, 0.002]);
    // A wrong coin-flip costs almost no accuracy; a wrong clear hand costs a lot.
    expect(drillStats([row('best', 0, 3), row('correct', 0.01, 0.01)]).accuracy).toBeGreaterThan(99);
    expect(drillStats([row('best', 0, 0.01), row('blunder', 3, 3)]).accuracy).toBeLessThan(1);
    expect(drillStats([]).accuracy).toBe(100);
    expect(drillStats([]).bbPer100).toBe(0);
  });

  it('history: last sessions newest first, by stage and node type', () => {
    const rows = [
      row('best', 0, 1, null, { session_id: 'a', created_at: '2026-12-01T10:00:00Z' }),
      row('blunder', 2, 2, null, { session_id: 'a', created_at: '2026-12-01T10:01:00Z', stage: 'bubble', node: 'call' }),
      row('best', 0, 1, null, { session_id: 'b', created_at: '2026-12-02T09:00:00Z' }),
      row('mistake', 0.5, 0.5, 0.001, { session_id: 'c', created_at: '2026-11-30T09:00:00Z', stage: 'finalTable' }),
    ];
    const h = historySummary(rows, 2);
    expect(h.sessions.map((s) => s.id)).toEqual(['b', 'a']);
    expect(h.sessions[1].start).toBe('2026-12-01T10:00:00Z');
    expect(h.sessions[1].stats.n).toBe(2);
    expect(h.byStage.map((g) => [g.key, g.stats.n])).toEqual([['early', 2], ['bubble', 1], ['finalTable', 1]]);
    expect(h.byNode.map((g) => [g.key, g.stats.n])).toEqual([['open', 3], ['call', 1]]);
    expect(h.sessions.reduce((a, s) => a + s.stats.n, 0)).toBe(3); // 2 of the 3 sessions shown
  });

  it('local history: malformed entries dropped, capped to the newest', () => {
    const good = row('best', 0, 1);
    const full = { ...good, hand: 'AKs', action: 'shove', spot: { n: 2 } } as DrillRecord;
    expect(readRecord(full)).not.toBeNull();
    expect(readRecord({ ...full, grade: 'great' })).toBeNull();
    expect(readRecord({ ...full, ev_loss_bb: -1 })).toBeNull();
    expect(parseLocalHistory('not json')).toEqual([]);
    expect(parseLocalHistory('{"a":1}')).toEqual([]);
    expect(parseLocalHistory(JSON.stringify([full, { x: 1 }, null]))).toEqual([full]);
    let list: DrillRecord[] = [];
    for (let i = 0; i < LOCAL_HISTORY_MAX + 3; i++) list = appendLocalHistory(list, { ...full, hand: String(i) });
    expect(list).toHaveLength(LOCAL_HISTORY_MAX);
    expect(list[list.length - 1].hand).toBe(String(LOCAL_HISTORY_MAX + 2));
  });
});

describe('drill: solved spots (study path)', () => {
  const solveSpot = (base = gg, c: DrillConfig, seed: number) => {
    const sp = generateSpot(base, c, rng(seed));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const r = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1)[0];
    return { sp, r };
  };

  it('chipEV: the best action follows the sign of the EV difference, loss = stake when wrong', () => {
    const { sp, r } = solveSpot(stars, cfg({ stage: 'early', tableSize: 6, pko: false, nodes: ['open'] }), 4);
    expect(r).not.toBeNull();
    expect(r.mode).toBe('chipEV');
    for (let h = 0; h < N; h++) {
      const play = scoreDecision(r, h, 'play');
      const fold = scoreDecision(r, h, 'fold');
      expect(play.best).toBe(r.diffBb[h] >= 0 ? 'play' : 'fold');
      expect(Math.min(play.lossBb, fold.lossBb)).toBe(0);
      expect(Math.max(play.lossBb, fold.lossBb)).toBeCloseTo(Math.abs(r.diffBb[h]), 9);
    }
    const aa = HAND_CLASSES.findIndex((h) => h.label === 'AA');
    expect(scoreDecision(r, aa, 'fold').grade).toBe('blunder');
    const rec = drillRecord(sp, r.node, aa, scoreDecision(r, aa, 'fold'), 'sess', new Date('2026-12-02T00:00:00Z'));
    expect(rec).toMatchObject({ session_id: 'sess', hand: 'AA', action: 'fold', node: 'open', stage: 'early', grade: 'blunder', ev_loss_icm: null });
    expect(rec.spot.stacks).toEqual(sp.game.stacks);
    expect(readRecord(rec)).not.toBeNull();
    expect(explainDecision(r, aa, null, null).some((t) => t.startsWith('Shove'))).toBe(true);
  });

  it('ICM final table: losses in % pool / buy-ins consistent with the bb of the hero\'s stack; why mentions ICM and bounty', () => {
    const { sp, r: raw } = solveSpot(gg, cfg({ stage: 'finalTable', tableSize: 6, nodes: ['call'], minBb: 5, maxBb: 15 }), 7);
    const r = withSpotUnits(raw, sp); // the banked payout, as the drill run attaches it (3–6 left, B-88)
    expect(r.mode).toBe('icm');
    expect(r.node.action).toBe('call');
    let checked = 0;
    for (let h = 0; h < N; h++) {
      const s = [scoreDecision(r, h, 'play'), scoreDecision(r, h, 'fold')].find((x) => x.lossBb > 0);
      if (!s) continue;
      expect(s.lossShare! / r.heroChipValue).toBeCloseTo(s.lossBb, 9);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
    const why = explainDecision(r, 0, sp.game.bounty!.units, 3);
    expect(why.some((t) => t.startsWith('ICM'))).toBe(true);
    expect(why.some((t) => t.startsWith('Bounty'))).toBe(true);
    expect(why.some((t) => /cần ≈/.test(t))).toBe(true);
  });

  it('report shape fits the scorer (types)', () => {
    const r: Pick<StudyReport, 'evAction' | 'evFold' | 'freq' | 'chipValue' | 'mode'> = fakeReport(() => 1);
    expect(scoreDecision(r, 0, 'play').grade).toBe('best');
  });
});

describe('display: signed (B-6 regression)', () => {
  it('a value that rounds to zero has no sign ("−0.00bb" in the drill feedback)', async () => {
    const { signed } = await import('../src/lib/study');
    expect(signed(-1e-12, 2)).toBe('0.00');
    expect(signed(0.004, 2)).toBe('0.00');
    expect(signed(-0.005, 2)).toBe('−0.01');
    expect(signed(1.25, 2)).toBe('+1.25');
    expect(signed(-0.5, 2)).toBe('−0.50');
  });
});

describe('withoutDecision (B-66c)', () => {
  it('removes that decision only, also when the rows were read back from storage', () => {
    const r = (session_id: string, created_at: string) => ({ session_id, created_at });
    const rows = [r('a', '1'), r('a', '2'), r('b', '1')];
    expect(withoutDecision(rows, r('a', '1'))).toEqual([r('a', '2'), r('b', '1')]);
    expect(withoutDecision(rows, r('c', '1'))).toEqual(rows);
  });
});

describe('followSettings (B-93): the running config after a settings change', () => {
  const was = withStage(withEventType(gg, 'freezeout'), 'mid'), run: DrillConfig = { ...defaultDrillConfig(was), source: 'random' };
  it('a new bounty event deals bounties, and a dropped one stops them', () => {
    const now = withEventType(was, 'pko'), c = followSettings(run, was, now);
    expect(generateSpot(now, run, rng(1)).game.bounty).toBeUndefined();
    expect(generateSpot(now, c, rng(1)).game.bounty).toBeDefined();
    expect(generateSpot(was, followSettings(c, now, was), rng(1)).game.bounty).toBeUndefined();
  });
  it('stage and table size move with the settings unless the player chose others', () => {
    const now = withTableSize(withStage(was, 'bubble'), 6);
    expect(followSettings(run, was, now)).toMatchObject({ stage: 'bubble', tableSize: 6 });
    expect(followSettings({ ...run, stage: 'finalTable', tableSize: 9 }, was, now)).toMatchObject({ stage: 'finalTable', tableSize: 9 });
    expect(followSettings(run, was, { ...was })).toBe(run);
  });
});
