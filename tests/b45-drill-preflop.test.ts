// B-45: preflop drill 15–60bb — nodes, usable reports, dealing (only hands that reach the node), scoring, texts.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  actionLabels, candidateNodes, dealPreflop, defaultPfdConfig, drawNode, hardClassesPf, nodesOfKind, parsePfdConfig, pfdConfigErrors, pfdNotes, pfdPrompt,
  pfdSizes, PFD_HARD_BB, PFD_KINDS, reached, sameNode, scorePreflop, seatStates, usableReport,
} from '../src/lib/drillPreflop';
import { drillStats } from '../src/lib/drill';
import { HAND_CLASSES } from '../src/lib/hands';
import { PreflopGame, PREFLOP_REACH_EPS, solvePreflopOpener } from '../src/lib/preflop';
import { isCallKind, isLimpKind, preflopEquities, PreflopNode, preflopReport } from '../src/lib/preflopStudy';
import { idx, m } from './helpers';

const g: PreflopGame = { n: 6, stackBb: 60, ante: { type: 'bb', amount: 1 }, openBb: 2 };
const res = solvePreflopOpener(m, g, 0); // 6-max UTG 60bb: every later node exists vs the BTN
const eqs = preflopEquities(m, res);

describe('B-45 config', () => {
  it('defaults are valid; errors for empty kinds / stacks / bad share; parse drops unknown values', () => {
    const d = defaultPfdConfig();
    expect(pfdConfigErrors(d)).toEqual([]);
    expect(d.kinds).toEqual(PFD_KINDS.map(([k]) => k));
    expect(pfdConfigErrors({ ...d, kinds: [] })).toEqual(['Chọn ít nhất một loại tình huống']);
    expect(pfdConfigErrors({ ...d, stacks: [33] })).toEqual(['Chọn ít nhất một mức stack']);
    expect(pfdConfigErrors({ ...d, hardShare: 2 })).toHaveLength(1);
    expect(parsePfdConfig({ kinds: ['vs3bet', 'bogus'], stacks: [40, 33], model: 'icm', hardShare: 1 })).toEqual({ kinds: ['vs3bet'], stacks: [40], model: 'icm', hardShare: 1 });
    expect(parsePfdConfig({ kinds: [] })).toBeNull();
    expect(parsePfdConfig('x')).toBeNull();
  });
});

describe('B-45 nodes', () => {
  it('counts per kind at 6-max: RFI 5, facing nodes 15 (opener, responder) pairs', () => {
    expect(nodesOfKind(6, 'rfi')).toHaveLength(5);
    for (const [k] of PFD_KINDS.slice(1)) expect(nodesOfKind(6, k), k).toHaveLength(isLimpKind(k) ? 1 : isCallKind(k) ? 20 : 15);
    expect(nodesOfKind(6, 'vs3bet')[0]).toEqual({ kind: 'vs3bet', hero: 0, opener: 0, responder: 1 });
    expect(nodesOfKind(6, 'vs4bet')[0]).toEqual({ kind: 'vs4bet', hero: 1, opener: 0 });
    expect(nodesOfKind(2, 'vsRaise')).toEqual([{ kind: 'vsRaise', hero: 1, opener: 0 }]);
  });
  it('drawNode only gives enabled kinds; candidates keep the opener and start with the draw, no duplicate', () => {
    const rand = rng(7);
    for (let i = 0; i < 50; i++) {
      const x = drawNode(6, { kinds: ['vs4bet', 'vs5bet'] }, rand);
      expect(['vs4bet', 'vs5bet']).toContain(x.kind);
      const c = candidateNodes(6, { kinds: ['vs4bet', 'vs5bet'] }, x, rand);
      expect(sameNode(c[0], x)).toBe(true);
      expect(c.every((y) => y.opener === x.opener)).toBe(true);
      expect(c.filter((y) => sameNode(y, x))).toHaveLength(1);
    }
  });
});

describe('B-45 reports, dealing and scoring (6-max UTG 60bb)', () => {
  const vs3bet: PreflopNode = { kind: 'vs3bet', hero: 0, opener: 0, responder: 3 };
  const vs4bet: PreflopNode = { kind: 'vs4bet', hero: 3, opener: 0 };
  const rfi: PreflopNode = { kind: 'rfi', hero: 0, opener: 0 };

  it('usable reports exist for RFI and the later nodes', () => {
    for (const node of [rfi, vs3bet]) {
      const u = usableReport(res, node, eqs);
      expect(u, node.kind).not.toBeNull();
      expect(u!.hard).toEqual(hardClassesPf(u!.r));
      expect(u!.hard.length).toBeGreaterThan(0);
    }
    expect(usableReport(res, { kind: 'vs3bet', hero: 0, opener: 0, responder: 0 })).toBeNull(); // no such responder
    const btn = solvePreflopOpener(m, g, 3); // UTG's small 4-bets are too few to drill, the BTN's are not
    expect(usableReport(res, vs4bet, eqs)).toBeNull();
    expect(usableReport(btn, { kind: 'vs4bet', hero: 5, opener: 3 }, preflopEquities(m, btn))!.hard.length).toBeGreaterThan(0);
  });

  it('deals only hands the hero brings to the node (after a raise), hard share 1 → only close decisions', () => {
    const r = preflopReport(res, vs3bet, eqs);
    const rand = rng(11);
    const hard = new Set(hardClassesPf(r));
    for (let i = 0; i < 300; i++) {
      const d = dealPreflop(r, 0.5, rand);
      expect(r.reach![d.cls]).toBeGreaterThanOrEqual(PREFLOP_REACH_EPS);
      expect(HAND_CLASSES[d.cls].combos.some(([a, b]) => (a === d.cards[0] && b === d.cards[1]) || (a === d.cards[1] && b === d.cards[0]))).toBe(true);
      if (d.hard) expect(hard.has(d.cls)).toBe(true);
    }
    for (let i = 0; i < 100; i++) expect(hard.has(dealPreflop(r, 1, rand).cls)).toBe(true);
    // 72o never opens UTG, so it never reaches vs 3-bet.
    expect(reached(r, idx('72o'))).toBe(false);
  });

  it('hard classes: mixed or within PFD_HARD_BB of the second-best action', () => {
    const r = preflopReport(res, rfi, eqs);
    for (const h of hardClassesPf(r)) {
      const evs = r.evVsFold.map((e) => e[h]).sort((a, b) => b - a);
      expect(evs[0] - evs[1] < PFD_HARD_BB || r.freq.every((f) => f[h] < 0.9)).toBe(true);
    }
    expect(hardClassesPf(r)).not.toContain(idx('AA')); // AA raises, far above folding / jamming
  });

  it('scores: best action loses 0 (Best), the worst loses the stake; grades on the push/fold scale', () => {
    const r = preflopReport(res, rfi, eqs);
    const aa = idx('AA'), x72 = idx('72o');
    const bestAA = scorePreflop(r, aa, r.best[aa]);
    expect(bestAA.lossBb).toBe(0);
    expect(bestAA.grade).toBe('best');
    expect(r.actions[r.best[aa]]).toBe('raise');
    const fold = r.actions.indexOf('fold');
    const foldAA = scorePreflop(r, aa, fold);
    expect(foldAA.lossBb).toBeGreaterThan(1);
    expect(foldAA.grade).toBe('blunder');
    expect(foldAA.stakeBb).toBeGreaterThanOrEqual(foldAA.lossBb);
    expect(scorePreflop(r, x72, fold).grade).toBe('best');
    expect(() => scorePreflop(r, aa, 9)).toThrow();
    // Records feed the drill stats (EV-weighted accuracy).
    const rows = [foldAA, bestAA].map((s) => ({ grade: s.grade, ev_loss_bb: s.lossBb, stake_bb: s.stakeBb, ev_loss_icm: null }));
    const st = drillStats(rows);
    expect(st.n).toBe(2);
    expect(st.accuracy).toBeLessThan(100);
  });

  it('texts: sizes, seat states, prompt, labels, notes', () => {
    const z = pfdSizes(res, vs4bet);
    expect(z.open).toBe(2);
    expect(z.threeBet).toBeGreaterThan(z.open);
    expect(z.fourBet).toBeGreaterThan(z.threeBet);
    expect(seatStates(6, vs4bet, z).map((x) => x.text)).toEqual([`4-bet ${z.fourBet}bb`, 'fold', 'fold', `bạn: 3-bet ${z.threeBet}bb`, 'fold', 'fold']);
    expect(seatStates(6, { kind: 'vsRaise', hero: 3, opener: 1 }, z).map((x) => x.text)).toEqual(['fold', 'open 2bb', 'fold', 'bạn', 'chờ', 'chờ']);
    expect(seatStates(6, vs4bet, z).map((x) => x.cls)).toEqual(['raise', 'fold', 'fold', 'hero', 'fold', 'fold']);
    expect(seatStates(6, rfi, z).map((x) => x.text)).toEqual(['bạn', 'chờ', 'chờ', 'chờ', 'chờ', 'chờ']);
    expect(pfdPrompt(6, vs4bet, z, 60)).toBe(`UTG open 2bb, bạn 3-bet lên ${z.threeBet}bb ở BTN, UTG 4-bet lên ${z.fourBet}bb. Bạn làm gì?`);
    expect(pfdPrompt(6, rfi, z, 60)).toBe('Bạn hành động đầu tiên ở UTG (60bb). Bạn làm gì?');
    expect(pfdPrompt(6, { kind: 'vsJam', hero: 5, opener: 4 }, pfdSizes(res, { kind: 'vsJam', hero: 5, opener: 4 }), 60)).toMatch(/^Mọi người trước fold, SB shove/);
    const r = preflopReport(res, vs3bet, eqs);
    expect(actionLabels(r)).toEqual(r.actions.map((a, i) => (a === 'fold' ? 'Fold' : a === 'call' ? 'Call' : a === 'raise' ? `4-bet ${r.sizes[i]}bb` : `All-in ${r.sizes[i]}bb`)));
    expect(pfdNotes(6, { kind: 'vsRaise', hero: 4, opener: 0 }, ['fold', 'call', 'raise', 'allin'], 25)[0]).toMatch(/người sau còn squeeze/);
    expect(pfdNotes(6, { kind: 'rfi', hero: 4, opener: 4 }, ['fold', 'raise', 'allin'], 25)[0]).toBe('SB không limp theo thiết lập giải này: chỉ fold, raise hoặc all-in.');
    expect(pfdNotes(6, vs3bet, r.actions, 25)).toEqual([]);
    expect(pfdNotes(6, { kind: 'vs3bet', hero: 0, opener: 0, responder: 5 }, r.actions, 25)).toEqual([]);
  });
});
