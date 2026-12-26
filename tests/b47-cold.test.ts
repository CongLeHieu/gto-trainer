// B-47: a third player in the pot — cold calls, squeezes, all-ins behind a 3-bet — in the Study report, the drill and the hand
// histories. The tree itself is checked in preflop-tree.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardToString } from '../src/lib/cards';
import {
  actionLabels, defaultPfdConfig, nodeInTree, nodesOfKind, PFD_KINDS, pfdNotes, pfdPrice, pfdPrompt, pfdSizes, pfdUnits, realOptions, seatStates, usableReport,
} from '../src/lib/drillPreflop';
import { pfdDecision, readPfdDecision } from '../src/lib/drillPreflopHistory';
import { scorePfd } from '../src/lib/drillPreflopLevel';
import { heroPreflopSpots, parseHand } from '../src/lib/handHistory';
import { planSpot, PreflopPlan, situationLabel } from '../src/lib/hhAnalysis';
import { PreflopGame, solvePreflopOpener } from '../src/lib/preflop';
import {
  callNode, isCallKind, missingNodeText, nodeSolution, nodeTitle, PF_COLD_KINDS, preflopEquities, preflopNode, preflopReport, PreflopColdNode, rareText, summaryText, villainOf,
} from '../src/lib/preflopStudy';
import { defaultSettings, TournamentSettings } from '../src/lib/tournament';
import { BB_ANTE, idx, m } from './helpers';

const game = (n: number, stackBb: number): PreflopGame => ({ n, stackBb, ante: { ...BB_ANTE }, openBb: 2 });
const CO = 2, BTN = 3, SB = 4, BB = 5;
const g = game(6, 40), res = solvePreflopOpener(m, g, CO, { maxIterations: 150 }), eqs = preflopEquities(m, res);
const at = (kind: PreflopColdNode, c = BTN, i = BB) => callNode(kind, CO, c, i);

describe('Study: nodes with a caller', () => {
  it('who decides, and against whom', () => {
    const heroes = Object.fromEntries(PF_COLD_KINDS.map((k) => [k, [at(k).hero, villainOf(at(k))]]));
    expect(heroes).toEqual({
      vsCall: [BB, CO], cold3bet: [BB, BTN], coldJam: [BB, BTN], vsSqueeze: [CO, BB], vsSqueezeJam: [CO, BB], callVsSqueeze: [BTN, BB], callVsSqueezeJam: [BTN, BB],
      squeezeVsJam: [BB, CO], squeezeVsCallJam: [BB, BTN],
    });
  });
  it('the picks always give three seats in order, whatever they were', () => {
    for (const n of [6, 9]) for (const kind of PF_COLD_KINDS) for (let h = 0; h < n; h++) for (const v of [null, 0, 3, n]) for (const c of [null, 1, 4]) {
      const x = preflopNode(n, { kind, heroFromBb: h, openerFromBb: v, villainFromBb: v, callerFromBb: c }, 0);
      expect(x.opener).toBeGreaterThanOrEqual(0);
      expect(x.caller!).toBeGreaterThan(x.opener);
      expect(x.responder!).toBeGreaterThan(x.caller!);
      expect(x.responder!).toBeLessThan(n);
    }
    expect(preflopNode(6, { kind: 'vsCall', heroFromBb: 0, openerFromBb: null }, 0)).toEqual(at('vsCall'));
  });
  it('titles, buttons and the summary say who did what', () => {
    const title = (k: PreflopColdNode) => nodeTitle(preflopReport(res, at(k), eqs)).replace(/ — 40bb — chipEV$/, '');
    expect(PF_COLD_KINDS.map(title)).toEqual([
      'BB vs CO open 2bb, BTN call', 'CO open, BTN call, gặp BB squeeze 10bb', 'BTN call open của CO, gặp BB squeeze 10bb', 'BB squeeze (CO open, BTN call), gặp CO shove',
      'BB squeeze (CO open, BTN call), gặp BTN shove', 'CO open, BTN call, gặp BB squeeze shove', 'BTN call open của CO, gặp BB squeeze shove', 'BB vs CO open, BTN 3-bet 6bb', 'BB vs CO open, BTN 3-bet shove',
    ]);
    expect(actionLabels(preflopReport(res, at('vsCall'), eqs))).toEqual(['Fold', 'Call', 'Squeeze 10bb', 'All-in 39bb']);
    expect(summaryText(preflopReport(res, at('callVsSqueeze'), eqs))).toMatch(/^BTN đến đây với [\d.]+% số tay \(call open\)\./);
  });
  it('equity against the range faced: aces are ahead, 72o is behind, for every node the ranges reach', () => {
    for (const k of PF_COLD_KINDS) {
      const r = preflopReport(res, at(k), eqs);
      if (r.rare) { expect(rareText(r)).toMatch(/gần như không/); continue; }
      expect(r.equityVsOpener![idx('AA')], k).toBeGreaterThan(0.75);
      expect(r.equityVsOpener![idx('72o')], k).toBeLessThan(0.4);
    }
  });
  it('a missing squeeze or 3-bet to size points to the line that exists', () => {
    const short = solvePreflopOpener(m, game(6, 15), CO, { maxIterations: 10 });
    const to = (kind: PreflopColdNode, c = BTN, i = BB) => {
      expect(nodeSolution(short, callNode(kind, CO, c, i))).toBeNull();
      const t = missingNodeText({ kind, stackBb: 15, hero: 'BB', villain: 'BTN', threeBet: false }).target as PreflopColdNode;
      expect(nodeSolution(short, callNode(t, CO, c, i)), kind).not.toBeNull();
    };
    for (const k of ['vsSqueeze', 'callVsSqueeze', 'squeezeVsJam', 'squeezeVsCallJam'] as const) to(k);
    to('cold3bet', SB);
    expect(missingNodeText({ kind: 'vsCall', stackBb: 40, hero: 'BB', villain: 'BTN', threeBet: true, players: 2 }).target).toBe('vsRaise');
  });
});

describe('drill: nodes with a caller', () => {
  it('nodeInTree says exactly which nodes the solution has', () => {
    for (const S of [15, 20, 40]) {
      const r = solvePreflopOpener(m, game(6, S), CO, { maxIterations: 1 });
      for (const [kind] of PFD_KINDS) for (const x of nodesOfKind(6, kind)) if (x.opener === CO && isCallKind(kind)) expect(nodeInTree(game(6, S), x), `${kind} ${S}`).toBe(nodeSolution(r, x) !== null);
    }
  });
  it('a spot with less than a real table offers is never dealt', () => {
    const units = pfdUnits(6, defaultPfdConfig(), (bb) => game(6, bb));
    const kinds = new Set(units.map((u) => u.node.kind));
    for (const k of PF_COLD_KINDS) expect(kinds.has(k), k).toBe(k !== 'cold3bet');
    expect(units.filter((u) => u.node.kind === 'vsCall').every((u) => u.node.hero === 5)).toBe(true);
    expect(units.some((u) => u.node.kind === 'vsRaise' && u.node.hero === BTN)).toBe(true); // every seat may call an open now
    expect(realOptions(6, at('vsCall', BTN, SB))).toBe(false);
    expect(new Set(units.map((u) => u.key)).size).toBe(units.length);
  });
  it('the story of the hand, seat by seat, and the pot and price it leaves', () => {
    const story = (x: ReturnType<typeof at>) => { const z = pfdSizes(res, x); return { p: pfdPrompt(6, x, z, 40), s: seatStates(6, x, z).map((y) => y.text), price: pfdPrice(g, x, z) }; };
    const call = story(at('vsCall'));
    expect(call.p).toBe('Mọi người trước fold, CO open 2bb, BTN call. Bạn ở BB (40bb): bạn làm gì?');
    expect(call.s).toEqual(['fold', 'fold', 'open 2bb', 'call 2bb', 'fold', 'bạn']);
    // 1 ante + 2 + 2 + 0.5 + 1 in the pot, 1 to call
    expect([call.price.pot, call.price.toCall]).toEqual([6.5, 1]);
    const sq = story(at('vsSqueeze'));
    expect(sq.s).toEqual(['fold', 'fold', 'bạn: open 2bb', 'call 2bb', 'fold', 'squeeze 10bb']);
    expect([sq.price.pot, sq.price.toCall]).toEqual([15.5, 8]);
    const mid = story(at('callVsSqueeze'));
    expect(mid.s).toEqual(['fold', 'fold', 'open 2bb, fold', 'bạn: call 2bb', 'fold', 'squeeze 10bb']);
    expect([mid.price.pot, mid.price.toCall]).toEqual([15.5, 8]);
    const cold = story(at('coldJam'));
    expect(cold.s).toEqual(['fold', 'fold', 'open 2bb', 'shove', 'fold', 'bạn']);
    expect([cold.price.pot, cold.price.toCall]).toEqual([1 + 2 + 39 + 0.5 + 1, 38]); // only 39 of the all-in are at stake: the BB posted the ante
    const last = story(at('squeezeVsCallJam'));
    expect(last.s).toEqual(['fold', 'fold', 'open 2bb, fold', 'shove', 'fold', 'bạn: squeeze 10bb']);
    expect(last.price.toCall).toBe(29);
  });
  it('the notes say what the solution lacks', () => {
    expect(pfdNotes(6, { kind: 'vsRaise', hero: BTN, opener: CO }, ['fold', 'call', 'raise', 'allin'], 25)[0]).toMatch(/người sau còn squeeze/);
    expect(pfdNotes(6, at('vsCall'), ['fold', 'call', 'allin'], 25)[0]).toMatch(/squeeze nhỏ/);
    // Without a small 3-bet at this stack no note may speak of making one.
    expect(pfdNotes(6, { kind: 'vsRaise', hero: BTN, opener: CO }, ['fold', 'call', 'allin'], 15).join(' ')).not.toMatch(/Nếu bạn 3-bet nhỏ/);
  });
  it('a decision is stored with its caller, read back, and refused without one', () => {
    const u = usableReport(res, at('vsCall'), eqs)!;
    const settings: TournamentSettings = { ...defaultSettings(), tableSize: 6 };
    const { score } = scorePfd(u.r, idx('AQs'), 1);
    const d = pfdDecision({ sessionId: 's', node: at('vsCall'), stackBb: 40, model: 'chipEV', settings, cls: idx('AQs'), hard: false, actions: u.r.actions, labels: actionLabels(u.r), title: nodeTitle(u.r), score, level: null });
    expect(d).toMatchObject({ node: 'vsCall', spot: { opener: CO, caller: BTN } });
    const back = JSON.parse(JSON.stringify(d));
    expect(readPfdDecision(back)).toEqual(d);
    expect(readPfdDecision({ ...back, spot: { ...back.spot, caller: undefined } })).toBeNull();
    expect(readPfdDecision({ ...back, spot: { ...back.spot, caller: CO } })).toBeNull();
  });
});

describe('hand histories with a caller', () => {
  const HH = readFileSync(new URL('./fixtures/hh/ps-bbante.txt', import.meta.url), 'utf8').replace(/\((\d+) in chips\)/g, '(48000 in chips)');
  const acts = { // five seats: UTG p1, CO p3, BTN Hero, SB p7, BB p9; 1200 a big blind
    end: 'Uncalled bet (1200) returned to p1\np1 collected 4200 from pot',
  };
  const plan = (hero: 'p1' | 'p3' | 'Hero' | 'p7' | 'p9', lines: string, nth = 0) => {
    const t = HH.replace('Dealt to Hero [7s 7c]', `Dealt to ${hero} [Ah Qh]`).replace(/p1: folds\np3: folds[\s\S]*?\*\*\* SUMMARY \*\*\*/, `${lines}\n${acts.end}\n*** SUMMARY ***`);
    const h = parseHand(t), s = heroPreflopSpots(h)[nth];
    expect(cardToString(s.heroCards[0])[0] + cardToString(s.heroCards[1])[0]).toBe('AQ');
    return { p: planSpot(h, s) as PreflopPlan & { reason?: string }, label: situationLabel(s) };
  };
  const open = 'p1: raises 1200 to 2400', call = 'p3: calls 2400';

  it('a cold call is graded for any seat', () => {
    const { p } = plan('Hero', `p1: folds\np3: raises 1200 to 2400\nHero: calls 2400\np7: folds\np9: folds`);
    expect(p).toMatchObject({ model: 'preflop', situation: 'vsRaise', action: 'call', game: { n: 6, stackBb: 40 }, node: { kind: 'vsRaise', hero: 3, opener: 2 } });
  });
  it('behind an open and a call: the overcall and the squeeze', () => {
    const over = plan('p9', `${open}\n${call}\nHero: folds\np7: folds\np9: calls 1200`);
    expect(over.label).toBe('Gặp open và call');
    expect(over.p).toMatchObject({ situation: 'vsCall', action: 'call', node: { kind: 'vsCall', opener: 1, caller: 2, responder: 5, hero: 5 } });
    expect(plan('p9', `${open}\n${call}\nHero: folds\np7: folds\np9: raises 9600 to 12000`).p).toMatchObject({ situation: 'vsCall', action: 'raise' });
  });
  it('the opener and the caller facing a squeeze', () => {
    const line = `${open}\n${call}\nHero: folds\np7: folds\np9: raises 9600 to 12000`;
    const o = plan('p1', `${line}\np1: calls 9600\np3: folds`, 1);
    expect(o.label).toBe('Open, gặp squeeze 10bb của BB');
    expect(o.p).toMatchObject({ situation: 'vsSqueeze', action: 'call', node: { kind: 'vsSqueeze', opener: 1, caller: 2, responder: 5, hero: 1 } });
    const c = plan('p3', `${line}\np1: folds\np3: folds`, 1);
    expect(c.p).toMatchObject({ situation: 'callVsSqueeze', action: 'fold', node: { hero: 2, caller: 2 } });
    expect(plan('p3', `${line}\np1: calls 9600\np3: folds`, 1).p.reason).toMatch(/hai người call/);
  });
  it('a 3-bet by any seat; behind it only an all-in is graded', () => {
    const btn3 = `${open}\np3: folds\nHero: raises 4800 to 7200\np7: folds\np9: folds`;
    expect(plan('p1', `${btn3}\np1: calls 4800`, 1).p).toMatchObject({ situation: 'vs3bet', action: 'call', node: { kind: 'vs3bet', opener: 1, responder: 3 } });
    expect(plan('p9', btn3).p.reason).toMatch(/thiếu call và 4-bet nhỏ/);
    // 25bb: the button jams over the open, the BB holds AQs.
    const short = HH.replace(/48000 in chips/g, '30000 in chips').replace('Dealt to Hero [7s 7c]', 'Dealt to p9 [Ah Qh]')
      .replace(/p1: folds\np3: folds[\s\S]*?\*\*\* SUMMARY \*\*\*/, `${open}\np3: folds\nHero: raises 27600 to 30000 and is all-in\np7: folds\np9: folds\np1: folds\nUncalled bet (27600) returned to Hero\nHero collected 7800 from pot\n*** SUMMARY ***`);
    const h = parseHand(short), s = heroPreflopSpots(h)[0];
    expect(planSpot(h, s)).toMatchObject({ situation: 'coldJam', action: 'fold', node: { kind: 'coldJam', opener: 1, caller: 3, responder: 5, hero: 5 } });
  });
  it('an opener or caller already all-in for the open is not graded as one with chips behind', () => {
    const at = (seat: number, chips: number, lines: string) => {
      const t = HH.replace(new RegExp(`Seat ${seat}: (\\w+) \\(48000 in chips\\)`), `Seat ${seat}: $1 (${chips} in chips)`).replace(/48000 in chips/g, '30000 in chips').replace('Dealt to Hero [7s 7c]', 'Dealt to p9 [Ah Qh]')
        .replace(/p1: folds\np3: folds[\s\S]*?\*\*\* SUMMARY \*\*\*/, `${lines}\n*** SUMMARY ***`);
      const h = parseHand(t);
      return planSpot(h, heroPreflopSpots(h)[0]) as { model: string | null; reason?: string };
    };
    const jam = 'Hero: raises 27600 to 30000 and is all-in\np7: folds\np9: folds';
    const openJam = at(1, 2400, `p1: raises 1200 to 2400 and is all-in\np3: folds\n${jam}`);
    expect(openJam).toEqual({ model: null, reason: 'Đã có người all-in trước cú 3-bet: chưa có mô hình' });
    const shortCall = at(3, 2400, `${open}\np3: calls 2400 and is all-in\nHero: folds\np7: folds\np9: folds`);
    expect(shortCall).toEqual({ model: null, reason: 'Người call open đã all-in: chưa có mô hình' });
  });
  it('two callers are left out, with the reason', () => {
    expect(plan('p9', `${open}\n${call}\nHero: calls 2400\np7: folds\np9: folds`).p.reason).toMatch(/hai người call/);
  });
});

