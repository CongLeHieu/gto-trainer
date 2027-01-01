// The first five hands (RD-3): the shipped numbers are the solver's, and every text says what the numbers say.
import { describe, expect, it } from 'vitest';
import { classOf, HAND_CLASSES } from '../src/lib/hands';
import { canGoOver, defaultDrillConfig, heroDiffBb, pushFoldNodeOk, realShove, spotFromStacks } from '../src/lib/drill';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../src/lib/study';
import { defaultSettings, paidCount } from '../src/lib/tournament';
import { gradeWelcome, WELCOME_ANTE, WELCOME_FIELD, WELCOME_HANDS, WELCOME_PAID, welcomeLine, welcomeNote, welcomeWhy } from '../src/lib/welcome';
import { isNewcomer, parseWelcome } from '../src/components/welcomeRun';
import { m } from './helpers';

describe('welcome hands', () => {
  it('the numbers are the ones of the solver on the default tournament', () => {
    const base = defaultSettings();
    expect(paidCount(base)).toBe(WELCOME_PAID);
    for (const h of WELCOME_HANDS) {
      const s = h.stacks, n = s.length;
      const sp = spotFromStacks(base, { ...defaultDrillConfig(base), stage: 'mid', tableSize: 8 }, [...s.slice(n - 3), ...s.slice(0, n - 3)], h.left, undefined,
        () => ({ nodeType: h.node.action, candidates: [h.node] }));
      expect(sp.game.stacks).toEqual(s);
      expect([sp.game.ante, sp.settings.fieldSize]).toEqual([WELCOME_ANTE, WELCOME_FIELD]);
      const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE), r = studyReport(m, sp.game, res, h.node), c = classOf(...h.cards);
      expect(HAND_CLASSES[c].label).toBe(h.hand);
      expect(heroDiffBb(r, c)).toBeCloseTo(h.diff, 1);
      expect(r.freq[c]).toBeCloseTo(h.freq, 1);
      expect(Math.abs((r.vsShove ?? r.equity)[c] - h.equity)).toBeLessThan(.006);
      if (h.called !== undefined) expect(Math.abs(r.pCalled![c] - h.called)).toBeLessThan(.01);
      if (h.need !== undefined) expect(Math.abs(studyReport(m, sp.game, res, h.node, { many: false }).breakEven - h.need)).toBeLessThan(.006);
    }
  }, 60_000);

  it('spots a real table has: a normal shove depth, no other all-in to offer, none close', () => {
    for (const h of WELCOME_HANDS) {
      expect(pushFoldNodeOk(h.stacks, h.node) && realShove(h.stacks, h.node)).toBe(true);
      expect(canGoOver({ stacks: h.stacks, ante: WELCOME_ANTE }, h.node)).toBe(false);
      expect(Math.abs(h.diff)).toBeGreaterThanOrEqual(.3);
      expect(h.node.action === 'call' || welcomeNote(h)).toBeTruthy();
    }
    expect(new Set(WELCOME_HANDS.map((h) => h.diff > 0)).size).toBe(2);
  });

  it('grade and words agree with the numbers', () => {
    const [kjo, k7o, kqo] = WELCOME_HANDS;
    expect(gradeWelcome(kjo, 'play')).toMatchObject({ grade: 'best', best: 'play', loss: 0 });
    expect(gradeWelcome(kjo, 'fold').grade).toBe('blunder');
    expect(welcomeLine(kjo, 'play')).toBe('All-in lời hơn fold khoảng 1.1bb.');
    expect(welcomeLine(kjo, 'fold')).toBe('Fold ở đây mất khoảng 1.1bb so với all-in.');
    expect(welcomeLine(k7o, 'fold')).toBe('Fold ở đây mất khoảng 1.6bb so với call.');
    expect(welcomeLine(kqo, 'fold')).toBe('Fold lời hơn call khoảng 1.1bb.');
    expect(welcomeLine(kqo, 'play')).toBe('Call ở đây mất khoảng 1.1bb so với fold.');
    expect(welcomeWhy(kjo)).toContain('49% số lần không ai call');
    expect(welcomeWhy(kqo)).toMatch(/42% .*riêng chip, call cần 44%.*\(ICM\) cần 47%/); // QA RD-3 R-2
    expect(welcomeWhy(k7o)).toMatch(/51%.*chỉ cần 43%/);
  });

  it('a damaged stored state never breaks the start page', () => {
    expect(parseWelcome(null)).toBeNull();
    expect(parseWelcome('{')).toBeNull();
    expect(parseWelcome('{"answers":["play","x",3,"fold"],"next":9}')).toEqual({ answers: ['play', 'fold'], next: 2, done: false });
    expect(parseWelcome('{"answers":["play","fold","fold"],"next":1}')).toEqual({ answers: ['play', 'fold'], next: 1, done: false });
    expect(parseWelcome('{"answers":["play"],"next":0,"done":true}')).toEqual({ answers: ['play'], next: 0, done: true });
  });

  it('only a browser that never opened another view nor played a drill is a newcomer', () => {
    expect(isNewcomer(() => null)).toBe(true);
    for (const k of ['gto.places', 'gto.drillHistory:anon', 'gto.pfDrillHistory:anon']) expect(isNewcomer((x) => (x === k ? '[]' : null))).toBe(false);
  });
});
