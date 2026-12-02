// B-6 tester: edge cases of the tournament drill (lib/drill.ts) not covered by drill.test.ts.
import { describe, it, expect } from 'vitest';
import { rng } from '../src/lib/cards';
import { classOf, HAND_CLASSES } from '../src/lib/hands';
import {
  appendLocalHistory, dealHand, defaultDrillConfig, DrillConfig, drillConfigErrors, drillRecord, DrillRecord, drillSettings, drillStats,
  drawStacks, DRILL_STAGES, explainDecision, generateSpot, gradeOf, historySummary, nodesOf, parseLocalHistory, pickDrillNode, readRecord,
  scoreDecision,
} from '../src/lib/drill';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { EV_TIE_BB, signed, studyReport, STUDY_SOLVE } from '../src/lib/study';
import { EventType, sitePreset, SITE_PRESETS, TABLE_SIZES, withEventType } from '../src/lib/tournament';
import { m } from './helpers';

const N = 169;
const gg = sitePreset('gg');
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
const idxOf = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);

/** Minimal report for the scorer: diff per class in bb, chipValue cv, freq given. */
const rep = (diff: number, freq: number, mode: 'chipEV' | 'icm' = 'chipEV', cv = 1) => ({
  evAction: new Array<number>(N).fill(10 * cv + diff * cv), evFold: new Array<number>(N).fill(10 * cv), freq: new Array<number>(N).fill(freq), chipValue: cv, mode,
});

describe('B-6 edge: config generation over every event type', () => {
  // Every config that passes drillConfigErrors must give a spot (or be rejected up front with a config error):
  // otherwise the UI enables "Bắt đầu drill" and every attempt / "Thử lại" fails with the same error.
  it('a config without drillConfigErrors generates a spot for every site × event type × stage × table size', () => {
    const fails: string[] = [];
    const events: EventType[] = ['freezeout', 'reentry', 'rebuy', 'pko', 'ko', 'satellite', 'sng'];
    for (const site of SITE_PRESETS) for (const ev of events) for (const stage of DRILL_STAGES) for (const tableSize of TABLE_SIZES) {
      const base = withEventType(sitePreset(site), ev);
      const c = cfg({ stage, tableSize, model: 'icm', pko: false });
      if (drillConfigErrors(c).length) continue;
      try { generateSpot(base, c, rng(1)); } catch (e) { fails.push(`${site}/${ev}/${stage}/${tableSize}: ${(e as Error).message}`); }
    }
    expect(fails).toEqual([]);
  });
});

describe('B-6 edge: stacks and nodes', () => {
  it('equal stacks with no whole bb in range stay inside the range', () => {
    const s = drawStacks({ minBb: 2.3, maxBb: 2.4, stacks: 'equal', tableSize: 6 }, rng(3));
    expect(new Set(s).size).toBe(1);
    expect(s[0]).toBeGreaterThanOrEqual(2.3);
    expect(s[0]).toBeLessThanOrEqual(2.4);
  });
  it('random stacks stay inside a sub-0.5bb range (rounding clamped)', () => {
    const r = rng(9);
    for (let i = 0; i < 200; i++) for (const x of drawStacks({ minBb: 7.1, maxBb: 7.3, stacks: 'random', tableSize: 9 }, r)) {
      expect(x).toBeGreaterThanOrEqual(7.1);
      expect(x).toBeLessThanOrEqual(7.3);
    }
  });
  it('min = max gives that stack everywhere (both distributions)', () => {
    expect(drawStacks({ minBb: 20, maxBb: 20, stacks: 'equal', tableSize: 9 }, rng(1))).toEqual(new Array(9).fill(20));
    expect(drawStacks({ minBb: 20, maxBb: 20, stacks: 'random', tableSize: 9 }, rng(1))).toEqual(new Array(9).fill(20));
  });
  it('node counts: open n−1, call n(n−1)/2; heads-up = SB open, BB call vs SB', () => {
    for (const n of [2, 6, 9]) {
      expect(nodesOf(n, 'open')).toHaveLength(n - 1);
      expect(nodesOf(n, 'call')).toHaveLength((n * (n - 1)) / 2);
      expect(nodesOf(n, 'call').every((x) => x.opener < x.hero)).toBe(true);
    }
    expect(nodesOf(2, 'open')).toEqual([{ action: 'open', hero: 0, opener: 0 }]);
    expect(nodesOf(2, 'call')).toEqual([{ action: 'call', hero: 1, opener: 0 }]);
  });
  it('PKO on a non-bounty event switches it to PKO with bounties; off removes them', () => {
    const stars = sitePreset('stars');
    const on = drillSettings(stars, cfg({ pko: true, stacks: 'random', tableSize: 6 }), [5, 6, 7, 8, 9, 10], [1, 1, 2, 2, 3, 3]);
    expect(on.eventType).toBe('pko');
    expect(on.bounties).toEqual([1, 1, 2, 2, 3, 3]);
    const off = generateSpot(gg, cfg({ pko: false, tableSize: 6, stage: 'bubble' }), rng(4));
    expect(off.settings.bounties).toBeUndefined();
    expect(off.game.bounty).toBeFalsy();
    // equal stacks: PKO requested but not used
    expect(generateSpot(stars, cfg({ pko: true, stacks: 'equal', tableSize: 6 }), rng(2)).game.bounty).toBeFalsy();
  });
  it('generation is deterministic per seed and candidates are a permutation of the node list', () => {
    const c = cfg({ tableSize: 7, stage: 'itm', pko: true });
    const a = generateSpot(gg, c, rng(11)), b = generateSpot(gg, c, rng(11));
    expect(a.game).toEqual(b.game);
    expect(a.candidates).toEqual(b.candidates);
    const key = (x: { hero: number; opener: number }) => `${x.hero}/${x.opener}`;
    expect(a.candidates.map(key).sort()).toEqual(nodesOf(7, a.nodeType).map(key).sort());
  });
});

describe('B-6 edge: grade boundaries', () => {
  it('limits are strict upper bounds (early)', () => {
    expect(gradeOf(0, 0, 'early')).toBe('best');
    expect(gradeOf(1e-12, 0, 'early')).toBe('best');
    expect(gradeOf(EV_TIE_BB - 1e-9, 0, 'early')).toBe('correct');
    expect(gradeOf(EV_TIE_BB, 0, 'early')).toBe('inaccuracy');
    expect(gradeOf(0.3, 0, 'early')).toBe('mistake');
    expect(gradeOf(1, 0, 'early')).toBe('blunder');
  });
  // QA B-6 P-1 (fixer): the bubble no longer halves the limits — ICM losses are in the hero's own chips, which already
  // price the bubble; the limits are the same at every stage.
  it('the limits are the same at every stage (no bubble halving)', () => {
    for (const s of DRILL_STAGES) {
      expect(gradeOf(0.15, 0, s)).toBe('inaccuracy');
      expect(gradeOf(0.5, 0, s)).toBe('mistake');
      expect(gradeOf(1, 0, s)).toBe('blunder');
    }
  });
  it('mixed hands: freq exactly 0.25 counts, just below does not; never lifts a mistake', () => {
    expect(gradeOf(0.2, 0.25, 'early')).toBe('correct');
    expect(gradeOf(0.2, 0.2499, 'early')).toBe('inaccuracy');
    expect(gradeOf(0.5, 0.9, 'early')).toBe('mistake');
    expect(gradeOf(0.1, 0.5, 'bubble')).toBe('correct');
    expect(gradeOf(0.3, 0.5, 'bubble')).toBe('mistake');
  });
});

describe('B-6 edge: scoring', () => {
  it('equal EVs: both answers are Best with zero loss, best = play', () => {
    for (const a of ['play', 'fold'] as const) {
      const s = scoreDecision(rep(0, 0.5), 0, a, 'early', 1);
      expect([s.best, s.lossBb, s.stakeBb, s.grade]).toEqual(['play', 0, 0, 'best']);
    }
  });
  it('freqChosen is the solver frequency of the chosen action', () => {
    expect(scoreDecision(rep(1, 0.8), 0, 'play', 'early', 1).freqChosen).toBeCloseTo(0.8);
    expect(scoreDecision(rep(1, 0.8), 0, 'fold', 'early', 1).freqChosen).toBeCloseTo(0.2);
  });
  it('ICM chip value scales the bb loss; chipEV has no pool units', () => {
    const s = scoreDecision(rep(-0.4, 0, 'icm', 0.002), 0, 'play', 'finalTable', 900);
    expect(s.lossBb).toBeCloseTo(0.4, 9);
    expect(s.lossShare).toBeCloseTo(0.0008, 12);
    expect(s.lossBuyIns).toBeCloseTo(0.72, 9);
    const c = scoreDecision(rep(-0.4, 0), 0, 'play', 'early', 900);
    expect([c.lossShare, c.lossPct, c.lossBuyIns]).toEqual([null, null, null]);
  });
  it('non-finite EVs throw (no silent Best grade)', () => {
    const r = rep(1, 1);
    r.evAction[5] = NaN;
    expect(() => scoreDecision(r, 5, 'play', 'early', 1)).toThrow();
    r.evFold[6] = Infinity;
    expect(() => scoreDecision(r, 6, 'fold', 'early', 1)).toThrow();
  });
});

describe('B-6 edge: dealing', () => {
  it('cards are always two distinct cards of the dealt class (hard and uniform)', () => {
    const diffBb = Array.from({ length: N }, (_, h) => (h % 7) - 3);
    const freq = diffBb.map((d) => (d > 0 ? 1 : 0));
    const r = { diffBb, freq, band: freq.map((f) => (f ? 'play' : 'fold')) as ('play' | 'fold')[] };
    const g = rng(5);
    for (let i = 0; i < 2000; i++) {
      const d = dealHand(r as never, i % 2 ? 1 : 0, g);
      expect(d.cards[0]).not.toBe(d.cards[1]);
      expect(d.cards.every((c) => c >= 0 && c < 52)).toBe(true);
      expect(classOf(d.cards[0], d.cards[1])).toBe(d.cls);
    }
  });
});

describe('B-6 edge: history and storage', () => {
  const base = { session_id: 's', stage: 'early', node: 'open', hand: 'AA', action: 'fold', grade: 'blunder', ev_loss_bb: 1, stake_bb: 1, ev_loss_icm: null, spot: { n: 2 }, created_at: '2026-12-01T00:00:00Z' } as unknown as DrillRecord;
  it('readRecord rejects wrong shapes', () => {
    expect(readRecord(base)).not.toBeNull();
    for (const bad of [[], 'x', 1, { ...base, spot: [] }, { ...base, spot: null }, { ...base, node: 'limp' }, { ...base, action: 'raise' },
      { ...base, ev_loss_icm: -0.1 }, { ...base, stake_bb: '1' }, { ...base, created_at: 5 }, { ...base, stage: 'mid' }]) expect(readRecord(bad)).toBeNull();
  });
  it('parseLocalHistory tolerates null / empty / non-array JSON', () => {
    for (const raw of [null, '', 'null', '5', '"str"', 'true', '{}']) expect(parseLocalHistory(raw)).toEqual([]);
  });
  it('appendLocalHistory does not mutate its input', () => {
    const list = [base];
    const out = appendLocalHistory(list, { ...base, hand: 'KK' });
    expect(list).toHaveLength(1);
    expect(out.map((r) => r.hand)).toEqual(['AA', 'KK']);
  });
  it('accuracy is clamped to 0..100 even when loss > stake (tampered rows)', () => {
    expect(drillStats([{ grade: 'blunder', ev_loss_bb: 5, stake_bb: 1, ev_loss_icm: null }]).accuracy).toBe(0);
    expect(drillStats([{ grade: 'best', ev_loss_bb: 0, stake_bb: 0, ev_loss_icm: null }]).accuracy).toBe(100);
  });
  it('history keeps the 5 most recent sessions by their last decision; empty groups omitted', () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ ...base, session_id: `s${i}`, created_at: `2026-12-0${i + 1}T00:00:00Z` }));
    // s0 gets a late decision: it becomes the most recent session, its start stays the first decision.
    rows.push({ ...base, session_id: 's0', created_at: '2026-12-09T00:00:00Z' });
    const h = historySummary(rows);
    expect(h.sessions.map((s) => s.id)).toEqual(['s0', 's6', 's5', 's4', 's3']);
    expect(h.sessions[0].start).toBe('2026-12-01T00:00:00Z');
    expect(h.byStage.map((g) => g.key)).toEqual(['early']);
    expect(h.byNode.map((g) => g.key)).toEqual(['open']);
    expect(historySummary([])).toMatchObject({ sessions: [], byStage: [], byNode: [], total: { n: 0, accuracy: 100 } });
  });
});

describe('B-6 edge: solved spots', () => {
  const solve = (base = gg, c: DrillConfig, seed: number) => {
    const sp = generateSpot(base, c, rng(seed));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    return { sp, r: pickDrillNode(sp.candidates, (n) => studyReport(m, sp.game, res, n)) };
  };
  it('heads-up spots solve and score every class with finite values (open and call)', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      const { sp, r } = solve(gg, cfg({ tableSize: 2, minBb: 5, maxBb: 15, stage: 'finalTable', pko: false }), seed);
      expect(r).not.toBeNull();
      seen.add(r!.node.action);
      for (let h = 0; h < N; h++) {
        const s = scoreDecision(r!, h, 'fold', sp.stage, sp.pool);
        expect(Number.isFinite(s.lossBb) && Number.isFinite(s.stakeBb)).toBe(true);
      }
    }
    expect(seen.size).toBe(2);
  });
  it('drillRecord round-trips through readRecord / parseLocalHistory (JSON)', () => {
    const { sp, r } = solve(gg, cfg({ tableSize: 6, stage: 'bubble', pko: true }), 3);
    const aa = idxOf('AA');
    const rec = drillRecord(sp, r!.node, aa, scoreDecision(r!, aa, 'fold', sp.stage, sp.pool), 'sid');
    expect(parseLocalHistory(JSON.stringify([rec]))).toEqual([rec]);
    expect(rec.spot.bounties).toHaveLength(6);
    expect(rec.ev_loss_icm).not.toBeNull();
  });
  it('why lines never contain NaN / undefined / Infinity', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const { sp, r } = solve(gg, cfg({ tableSize: 6, stage: 'finalTable', pko: true, minBb: 2, maxBb: 20 }), seed);
      const b = sp.game.bounty?.units ?? null;
      for (let h = 0; h < N; h += 7) for (const t of explainDecision(r!, h, b, b ? 3 : null)) expect(t).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe('B-6 edge: display', () => {
  it('signed: rounding to zero has no sign, negatives use the minus sign', () => {
    expect(signed(-0.004, 2)).toBe('0.00');
    expect(signed(0.004, 2)).toBe('0.00');
    expect(signed(-0.005001, 2)).toBe('−0.01');
    expect(signed(1.5, 1)).toBe('+1.5');
  });
});

describe('B-6 edge: error text', () => {
  it('worker error message has no double period when the message already ends with one', async () => {
    const { workerErrorMessage } = await import('../src/lib/workerError');
    expect(workerErrorMessage('Không tìm được tình huống có quyết định thật. Thử đổi stack hoặc loại tình huống.', 'Thử lại')).not.toMatch(/\.\./);
  });
});
