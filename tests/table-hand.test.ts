// A hand of the run with small raises (R-3): chips, legal options, order, grades, and the same hand twice.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { hasRaises, playTable, RAISE_FROM_BB, rangeOn, studyNode, TableDeps, TableRules, TableView } from '../src/lib/play/tableHand';
import { boardStrength, inRange, postRule, preRule } from '../src/lib/play/tableRules';
import { HAND_CLASSES } from '../src/lib/hands';
import { tableRecord, tableText } from '../src/lib/play/tableRun';
import type { Choice } from '../src/lib/play/playHand';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { bustRate, dealPlan, defaultRunConfig, finishHand, HandPlan, HandResult, parseRun, resolveHand, RunState, RunStart, RunStrategy, sideStart, startRun } from '../src/lib/tourneyRun';
import { nodeDeps, preflopOf } from './playHelpers';

const base = withEventType({ ...withFieldSize(sitePreset('gg'), 1000), tableSize: 6 }, 'freezeout');
const deal = (seed: number, avgBb = 30, start: RunStart = 'mid'): { st: RunState; plan: HandPlan } => { const st = startRun(base, { ...defaultRunConfig(base), start, avgBb, model: 'chipEV' }, seed); return { st, plan: dealPlan(st) }; };
const rules: TableRules = { openBb: 2, sbLimp: true };
const deps = (choose: (v: TableView) => Choice, views: TableView[] = []): TableDeps => ({ preflop: (g, k) => preflopOf(g, k), solve: nodeDeps(() => 0, { iterations: 3 }).solve, choose: async (v) => choose(v), show: (v) => { views.push(v); } });
const total = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0);
/** Plays on without folding, raising now and then. */
const loose = (seed: number) => { const r = rng(seed); return (v: TableView): Choice => { const o = v.ask!.options, up = o.findIndex((x) => x.kind === 'raise' || x.kind === 'bet'); return r() < 0.3 && up >= 0 ? up : Math.max(0, o.findIndex((x) => x.kind === 'check' || x.kind === 'call')); }; };

describe('a hand with small raises', () => {
  it('keeps every chip, offers what a table offers, and plays the same hand twice', async () => {
    for (const seed of [1, 2, 3, 4]) {
      const { plan, st } = deal(seed), views: TableView[] = [], want = total(plan.stacks);
      const v = await playTable(plan, rules, deps((x) => {
        const kinds = x.ask!.options.map((o) => o.kind), facing = x.ask!.toCall > 1e-9;
        expect(kinds.includes('fold')).toBe(facing);
        expect(kinds.includes(facing ? 'call' : 'check')).toBe(true);
        // whoever has more than the bet can put it all in while somebody can still answer
        if (x.ask!.size) expect(x.ask!.size.min).toBeLessThanOrEqual(x.ask!.size.max);
        const me = x.seats[x.hero];
        if (me.behind > x.ask!.toCall + 1e-6 && x.seats.some((y, p) => p !== x.hero && y.inHand && y.behind > 1e-6)) expect(kinds.includes('allin') || !!x.ask!.size).toBe(true);
        return loose(seed)(x);
      }, views));
      for (const x of views) if (x.status !== 'done') expect(total(x.seats.map((y) => y.behind)) + x.pot).toBeCloseTo(want, 6);
      expect(total(v.result!.final)).toBeCloseTo(want, 6);
      // after the hand the seats hold what they won (realism 10, U-6); a guessed range shows no frequencies (R-3); his own raise is his (R-7)
      expect(total(v.seats.map((y) => y.behind))).toBeCloseTo(want, 6);
      for (const d of v.decisions) {
        if (d.reason?.includes('chỉ là ước lượng')) expect(d.freq).toBeNull();
        expect(d.title).not.toContain(`${plan.labels[v.hero]} `);
      }
      expect(v.board.length === 5 || v.result!.inHand.length === 1).toBe(true);
      const again = await playTable(plan, rules, deps(loose(seed)));
      const once = await playTable(plan, rules, deps(loose(seed)));
      expect(again.acts).toEqual(once.acts);
      expect(again.result).toEqual(once.result);
      const next = finishHand(st, plan, v.result!, tableRecord(st, plan, v));
      expect(parseRun(JSON.parse(JSON.stringify(next)))).not.toBeNull();
      expect(next.log[0].text).toContain(tableText(plan, v.acts, v.result!));
    }
  }, 120_000);

  // The user, 2027-01-01: after an all-in the whole board was there at once. And no street is skipped while somebody can still bet.
  it('a pot where nobody can bet any more is dealt street by street with the hands open', async () => {
    let seen = 0;
    for (let seed = 1; seed < 40 && seen < 3; seed++) {
      const { plan } = deal(seed, 15), views: TableView[] = [], want = total(plan.stacks);
      let pauses = 0;
      const v = await playTable(plan, rules, { ...deps((x) => { const o = x.ask!.options, jam = o.findIndex((y) => y.kind === 'allin'); return jam >= 0 ? jam : o.findIndex((y) => y.kind === 'call' || y.kind === 'check'); }, views), pause: async () => { pauses++; } });
      const dealt = views.filter((x) => x.runout && x.status !== 'done');
      if (!dealt.length) { expect(v.result!.inHand.length > 1 && v.result!.inHand.includes(v.hero) && v.acts.every((a) => a.street === 'preflop')).toBe(false); continue; }
      seen++;
      expect(dealt.map((x) => x.board.length)).toEqual([0, 3, 4, 5].slice(-dealt.length));
      expect(pauses).toBe(dealt.length);
      for (const x of dealt) {
        expect(x.ask).toBeNull();
        expect(x.seats.every((y) => !y.inHand || !!y.cards)).toBe(true);
        expect(x.seats.filter((y) => y.inHand && y.behind > 0.05).length).toBeLessThan(2);
        expect(total(x.seats.map((y) => y.behind)) + x.pot).toBeCloseTo(want, 6);
      }
      expect(v.runout).toMatch(/đã all-in/);
      expect(total(v.result!.final)).toBeCloseTo(want, 6);
    }
    expect(seen).toBe(3);
  }, 120_000);

  it('the hero all-in, two others with chips: their side pot is played move by move before his eyes', async () => {
    let seen = 0;
    for (let seed = 1; seed < 80 && !seen; seed++) {
      const { plan } = deal(seed, 40), views: TableView[] = [];
      plan.stacks[plan.heroPos] = 3;
      let pauses = 0;
      const v = await playTable(plan, rules, { ...deps((x) => { const o = x.ask!.options, jam = o.findIndex((y) => y.kind === 'allin'); return jam >= 0 ? jam : o.findIndex((y) => y.kind === 'call' || y.kind === 'check'); }, views), pause: async () => { pauses++; } });
      const side = views.filter((x) => x.status !== 'done' && x.runout?.includes('side pot'));
      if (!side.length) continue;
      seen++;
      expect(side[0].board.length).toBe(3);
      expect(pauses).toBeGreaterThanOrEqual(side.length);
      for (const x of side) expect(x.seats.filter((y) => y.inHand).length).toBeGreaterThan(1);
      expect(total(v.result!.final)).toBeCloseTo(total(plan.stacks), 6);
    }
    expect(seen).toBe(1);
  }, 120_000);
  it('two out in one hand: the bigger stack finishes higher, also when others go out elsewhere (TDA rule 22)', () => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { st, plan } = deal(seed, 20), h = plan.heroPos, big = plan.stacks.findIndex((x, p) => p !== h && x > plan.stacks[h] + 1), w = plan.stacks.findIndex((_, p) => p !== h && p !== big);
      if (big < 0) continue;
      const final = [...plan.stacks];
      final[w] += final[h] + final[big]; final[h] = final[big] = 0;
      const e = finishHand(st, plan, { final } as never, { table: { decisions: [], frees: [], text: '', involved: true } });
      const other = /bị loại \(hạng (\d+)\)/g, places = [...e.log[e.log.length - 1].text.matchAll(other)].map((x) => +x[1]);
      expect(Math.max(...places)).toBe(e.finish!.place);
      expect(new Set(places).size).toBe(2);
      n++;
    }
    expect(n).toBeGreaterThan(10);
  });

  // B-135: at a short table a shove and two calls used to open the whole board, also when the callers had chips left.
  it('after a shove and two calls the players with chips left bet for the side pot', async () => {
    let asked = 0, watched = 0;
    for (let seed = 1; seed < 60 && (!asked || !watched); seed++) {
      const { plan, st } = deal(seed, 10), n = plan.stacks.length, want = () => total(plan.stacks);
      plan.stacks.splice(0, n, ...plan.stacks.map((_, p) => [5, 12, 11, 12, 12, 12][p % 6]));
      const all = (x: number) => HAND_CLASSES.map(() => x), strat: RunStrategy = { push: plan.stacks.map((_, p) => all(p === 0 ? 1 : 0)), call: plan.stacks.map(() => plan.stacks.map((_, p) => all(p === 1 || p === 2 ? 1 : 0))), forced: [] };
      const first = resolveHand(plan, strat), res = (first.stop ? resolveHand(plan, strat, 'play') : first) as HandResult, start = sideStart(plan, strat, res);
      const deepIn = res.inHand.filter((p) => p > 0);
      if (deepIn.length < 2) { expect(start).toBeNull(); continue; }
      if (!res.inHand.includes(plan.heroPos)) continue;
      const views: TableView[] = [], v = await playTable(plan, rules, { ...deps(loose(seed), views), pause: async () => {} }, start!);
      expect(views[0].acts.map((a) => a.street).every((x) => x === 'preflop')).toBe(true);
      expect(views[0].pot + total(views[0].seats.map((x) => x.behind))).toBeCloseTo(want(), 6);
      if (v.acts.some((a) => a.street === 'river')) expect(v.runout).toBeUndefined();
      expect(total(v.result!.final)).toBeCloseTo(want(), 6);
      expect(v.acts.some((a) => a.street === 'flop')).toBe(true);
      expect(v.acts.filter((a) => a.street !== 'preflop').every((a) => plan.stacks[a.seat] > 5)).toBe(true);
      if (plan.heroPos === 0) { watched++; expect(v.decisions.length).toBe(0); expect(views.some((x) => x.runout?.includes('side pot'))).toBe(true); }
      else { asked++; expect(v.decisions.length).toBeGreaterThan(0); }
      const next = finishHand(st, plan, v.result!, { free: true, table: tableRecord(st, plan, v).table });
      expect(next.log[0].text).toContain('Flop');
      // everybody checks or calls: the chips end as in the push/fold count
      const calm = await playTable(plan, rules, { ...deps((x) => x.ask!.options.findIndex((o) => o.kind === 'check' || o.kind === 'call')), pause: async () => {} }, start!);
      if (calm.acts.filter((a) => a.street !== 'preflop').every((a) => a.text === 'Check')) calm.result!.final.forEach((x, p) => expect(x).toBeCloseTo(res.final[p], 6));
    }
    expect(asked && watched).toBeTruthy();
  }, 120_000);
  it('an all-in over a call: the story keeps the order of the table, each call with the chips it adds', () => {
    const { plan } = deal(3, 10), n = plan.stacks.length, bb = n - 1;
    plan.stacks.splice(0, n, ...plan.stacks.map((_, p) => (p === 0 ? 3 : 9)));
    plan.heroPos = 2;
    const all = (x: number) => HAND_CLASSES.map(() => x), strat: RunStrategy = { push: plan.stacks.map((_, p) => all(p === 0 ? 1 : 0)), call: plan.stacks.map(() => plan.stacks.map((_, p) => all(p === 1 ? 1 : 0))), forced: [] };
    const acts = (['call', 'callFold'] as const).map((later) => sideStart(plan, strat, { shover: 0, caller: 1, line: [{ seat: 0, act: 'shove', add: 3 }, { seat: 1, act: 'call', add: 3 }, { seat: 2, act: 'over', add: 6 }, { seat: bb, act: 'call', add: 5 }, { seat: 1, act: later, add: later === 'call' ? 3 : 0 }], acts: plan.stacks.map((_, p) => (p === 0 ? 'shove' : p === 1 ? later : p === 2 ? 'over' : p === bb ? 'call' : 'fold')), paid: plan.stacks.map((_, p) => (p === 0 ? 3 : p === 1 ? (later === 'call' ? 6 : 3) : p === bb ? 6 : p === 2 ? 6 : 0)), inHand: [0, 1, 2, bb], pots: [], final: [], winner: 0, tie: false } as unknown as HandResult)!.acts.filter((a) => a.text !== 'Fold' || a.seat === 1).map((a) => `${a.seat} ${a.text}`));
    expect(acts[0]).toEqual(['0 All-in 3bb', '1 Call 3bb', '2 All-in 9bb', `${bb} Call 5bb`, '1 Call 3bb']);
    expect(acts[1].slice(-1)).toEqual(['1 Fold']);
  });
  it('with somebody all-in only good hands bet at the side pot', () => {
    const o = { rank: 0.1, place: 0.05, draw: true, others: 2, price: 0, canRaise: true, cbet: false };
    expect(postRule(o).aggressive).toBeGreaterThan(0);
    expect(postRule({ ...o, dry: true }).aggressive).toBe(0);
    expect(postRule({ ...o, rank: 0.95, place: 0.95, dry: true }).aggressive).toBeGreaterThan(0.5);
  });

  it('asks the hero at every turn he has: nobody checks, folds or calls for him', async () => {
    for (const seed of [5, 6, 8, 9]) {
      const { plan } = deal(seed);
      let asked = 0;
      const v = await playTable(plan, rules, deps((x) => { asked++; expect(x.ask!.options.length).toBeGreaterThan(1); return loose(seed)(x); }));
      expect(v.acts.filter((a) => a.seat === plan.heroPos).length).toBe(asked);
    }
  }, 120_000);

  it('the price counts only the chips he can win', async () => {
    for (const seed of [1, 2, 5, 8]) {
      const { plan } = deal(seed);
      await playTable(plan, rules, deps((x) => {
        const me = x.seats[x.hero], most = me.behind + me.bet;
        expect(x.ask!.pot).toBeLessThanOrEqual(x.pot + 1e-6);
        for (const y of x.seats) if (y.bet > most + 1e-6) expect(x.ask!.pot).toBeLessThan(x.pot);
        return loose(seed + 1)(x);
      }));
    }
  }, 120_000);

  it('villains fold more to a big open than to a small one', async () => {
    let small = 0, big = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { plan } = deal(seed);
      if (plan.heroPos !== plan.stacks.length - 3) continue; // the button
      for (const to of [2, 5]) {
        const v = await playTable(plan, rules, deps((x) => (x.acts.every((a) => a.seat !== x.hero) && x.ask!.toCall === 1 ? { to } : 0)));
        const answers = v.acts.filter((a) => a.street === 'preflop' && a.seat > plan.heroPos && a.text === 'Fold').length;
        if (to === 2) small += answers; else big += answers;
      }
    }
    expect(big).toBeGreaterThan(small);
  }, 120_000);

  it('grades the preflop choice where the solution has it, and takes any legal size', async () => {
    const { plan } = deal(7);
    let first = true;
    const v = await playTable(plan, rules, deps((x) => {
      if (first && x.ask!.size) { first = false; return { to: x.ask!.size.min }; }
      return 0;
    }));
    expect(v.decisions[0].options.length).toBeGreaterThan(1);
    expect(v.decisions[0].grade !== null || !!v.decisions[0].reason).toBe(true);
  }, 60_000);

  it('refuses a size outside the rules', async () => {
    const { plan } = deal(7);
    await expect(playTable(plan, rules, deps((x) => ({ to: (x.ask!.size?.min ?? 2) - 0.5 })))).rejects.toThrow('không hợp lệ');
  }, 60_000);
});

it('a table has small raises from 12.5bb on, by its second biggest stack', () => {
  expect(hasRaises([10, 11, RAISE_FROM_BB, 30])).toBe(true);
  expect(hasRaises([10, 11, 12, 80])).toBe(false);
});
it('names the Study node of a decision', () => {
  expect(studyNode('open', 2)).toEqual({ kind: 'rfi', hero: 2, opener: 2 });
  expect(studyNode('vsRaise:5', 2)).toMatchObject({ kind: 'vsRaise', hero: 5, opener: 2 });
});
it('a range on a board holds the real hand and no dead card', () => {
  const w = rangeOn(new Float64Array(1326), [0, 1, 2], [50, 51], 0.04);
  expect(total([...w].filter((x) => x > 0))).toBeGreaterThan(0);
});
it('deep tables lose fewer players, and the start of a tournament has even stacks', () => {
  expect(bustRate(40)).toBeLessThan(bustRate(20) / 2);
  const { plan } = deal(3, 60, 'early');
  expect(Math.max(...plan.stacks) / Math.min(...plan.stacks)).toBeLessThan(4);
  expect(plan.left).toBeGreaterThan(900);
});

describe('villains by the rule of thumb (realism 6, second look)', () => {
  const base = { callers: 0, jammed: false, short: false, closes: false };
  const goOn = (x: Parameters<typeof preRule>[0]) => { const f = preRule(x); return HAND_CLASSES.reduce((a, c, h) => a + (f(h) === 'fold' ? 0 : c.combos.length), 0) / 1326; };
  it('a bigger open gets less action, also where it would take a good part of the stack', () => {
    const shares = [5, 7, 9, 10, 12].map((to) => goOn({ ...base, raises: 1, price: to / (2.5 + 2 * to), commits: to > 9 }));
    shares.forEach((x, i) => { if (i) expect(x).toBeLessThanOrEqual(shares[i - 1] + 1e-9); });
  });
  it('a player too short for a flop goes all-in or folds', () => {
    const f = preRule({ ...base, raises: 1, price: 0.3, commits: false, short: true });
    expect(new Set(HAND_CLASSES.map((_, h) => f(h)))).toEqual(new Set(['allin', 'fold']));
  });
  it('nobody leads into the last raiser before the flop', () => {
    for (const place of [0.1, 0.5, 0.8, 0.99]) expect(postRule({ rank: place, place, draw: true, others: 1, price: 0, canRaise: true, cbet: false, before: true }).passive).toBe(1);
  });
  it('a bet of a third of the pot does not win at once more often than its price', () => {
    const board = [4, 21, 38], { rank, draw } = boardStrength(board), w = Float64Array.from({ length: 1326 }, (_, i) => +(rank[i] >= 0 && i % 3 === 0)), place = inRange(rank, w);
    let fold = 0, all = 0;
    w.forEach((x, i) => { all += x; fold += x * postRule({ rank: rank[i], place: place[i], draw: !!draw[i], others: 1, price: 0.2, canRaise: true, cbet: false }).passive; });
    expect(fold / all).toBeLessThan(0.27);
    expect(fold / all).toBeGreaterThan(0.1);
  });
});

it('every graded choice has its loss and is counted, also with a size typed near the usual one', async () => {
  let typed = 0;
  for (const seed of [3, 9, 12]) {
    const { plan, st } = deal(seed);
    const v = await playTable(plan, rules, deps((x) => {
      const o = x.ask!.options, up = o.find((y) => y.kind === 'raise');
      if (x.ask!.street === 'preflop' && up && x.ask!.size) { typed++; return { to: up.adds + x.seats[x.hero].bet + 0.3 }; }
      return Math.max(0, o.findIndex((y) => y.kind === 'check' || y.kind === 'call'));
    }));
    for (const d of v.decisions) if (d.grade) expect(Number.isFinite(d.lost)).toBe(true);
    expect(tableRecord(st, plan, v).table!.decisions).toHaveLength(v.decisions.filter((d) => d.grade).length);
  }
  expect(typed).toBeGreaterThan(0);
}, 60_000);

it('a flop that cannot be solved is played on without a grade', async () => {
  const { plan } = deal(1);
  const v = await playTable(plan, rules, { ...deps((x) => Math.max(0, x.ask!.options.findIndex((o) => o.kind === 'check' || o.kind === 'call'))), solve: async () => { throw new Error('unreachable'); } });
  expect(v.status).toBe('done');
}, 60_000);

it('a turn that cannot be solved is played on without a grade', async () => {
  let failed = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { plan } = deal(seed), d = deps((x) => Math.max(0, x.ask!.options.findIndex((o) => o.kind === 'check' || o.kind === 'call')));
    const v = await playTable(plan, rules, { ...d, solve: async (c, l) => { if (c.board.length > 3) { failed++; throw new Error('unreachable'); } return d.solve(c, l); } });
    expect(v.status).toBe('done');
    expect(total(v.result!.final)).toBeCloseTo(total(plan.stacks), 6);
    for (const x of v.decisions) if (x.street === 'turn' || x.street === 'river') expect(x.grade).toBeNull();
  }
  expect(failed).toBeGreaterThan(0);
}, 120_000);

it('a caller whose last chips go in after an all-in counts: the opener is asked facing both', async () => {
  const { plan } = deal(1), n = plan.stacks.length, c = (s: string) => '23456789TJQKA'.indexOf(s[0]) * 4 + 'cdhs'.indexOf(s[1]);
  const hands = ['7c2d', '8c3d', '9c2h', 'AcKc', 'AsAh', 'KsKh'].map((x) => [c(x.slice(0, 2)), c(x.slice(2))] as [number, number]);
  const stacks = [30, 30, 30, 30, 14, 11], titles: string[] = [];
  expect(n).toBe(6);
  const mine: HandPlan = {
    ...plan, heroPos: 3, stacks, game: { ...plan.game, stacks }, cards: hands, cls: hands.map(([a, b]) => HAND_CLASSES.findIndex((h) => h.combos.some(([x, y]) => (x === a && y === b) || (x === b && y === a)))),
    board: ['2c', '5d', '9h', 'Jd', '3s'].map(c),
  };
  for (let no = 1; no <= 6; no++) {
    await playTable({ ...mine, no }, rules, deps((x) => {
      const o = x.ask!.options;
      if (x.acts.every((a) => a.text === 'Fold')) return o.findIndex((y) => y.kind === 'raise');
      return 0;
    })).then((v) => titles.push(v.decisions[1]?.title ?? ''));
  }
  expect(titles.some((t) => t.includes('SB all-in, BB call'))).toBe(true);
}, 120_000);

it('says a typed open is graded only up to the size the solution has for his stack', async () => {
  const { plan } = deal(1);
  for (const [mine, want] of [[7, 'Cỡ tự nhập không được chấm.'], [18, 'từ 2 tới 4.5bb.']] as const) {
    const stacks = plan.stacks.map((_, p) => (p === 0 ? mine : 30)), notes: string[] = [];
    await playTable({ ...plan, heroPos: 0, stacks, game: { ...plan.game, stacks } }, rules, deps((x) => { notes.push(x.ask!.note ?? ''); return 0; }));
    expect(notes[0]).toContain(want);
  }
}, 120_000);

it('a player all-in for a call beside a raise and a call: the hero is asked, not graded', async () => {
  const { plan } = deal(1), c = (s: string) => '23456789TJQKA'.indexOf(s[0]) * 4 + 'cdhs'.indexOf(s[1]);
  const hands = ['7c2d', '8c3d', 'AsAh', 'KsJs', '8s8h', 'AcKc'].map((x) => [c(x.slice(0, 2)), c(x.slice(2))] as [number, number]), stacks = [30, 30, 30, 30, 2, 30];
  const mine: HandPlan = {
    ...plan, heroPos: 5, stacks, game: { ...plan.game, stacks }, cards: hands, cls: hands.map(([a, b]) => HAND_CLASSES.findIndex((h) => h.combos.some(([x, y]) => (x === a && y === b) || (x === b && y === a)))),
    board: ['2c', '5d', '9h', 'Jd', '3s'].map(c),
  };
  let met = 0;
  for (let no = 1; no <= 20 && !met; no++) {
    const v = await playTable({ ...mine, no }, rules, deps(() => 0)), texts = v.acts.slice(0, 5).map((a) => a.text);
    if (!/^Raise/.test(texts[2]) || !/^Call/.test(texts[3]) || /^Fold/.test(texts[4])) continue;
    met++;
    expect(v.decisions[0].grade).toBeNull();
    expect(v.decisions[0].reason).toContain('bên cạnh');
  }
  expect(met).toBeGreaterThan(0);
}, 120_000);

describe('the hero does not wait for the solver (R-3c)', () => {
  const raises = (v: TableView): Choice => { const o = v.ask!.options, up = o.findIndex((x) => x.kind === (v.street === 'preflop' ? 'raise' : 'bet')); return up >= 0 && v.ask!.toCall < 3 ? up : Math.max(0, o.findIndex((x) => x.kind === 'check' || x.kind === 'call')); };
  it('asks before the solution is there, and what was asked is what the solution offers', async () => {
    let early = 0, flops = 0, oop = 0;
    for (const seed of [17, 18, 19, 21, 22, 32]) {
      const { plan } = deal(seed);
      let solving = 0, asked = 0;
      const wait = async <T,>(x: Promise<T>) => { solving++; try { await new Promise((ok) => setTimeout(ok, 20)); return await x; } finally { solving--; } };
      const d = deps((v) => {
        asked++;
        if (v.street === 'preflop' && solving) early++;
        if (v.street === 'flop' && solving) { flops++; if (v.acts.filter((a) => a.street === 'flop').length === 0) oop++; }
        return raises(v);
      });
      const v = await playTable(plan, rules, { ...d, preflop: (...a) => wait(d.preflop(...a)), solve: (...a) => wait(d.solve(...a)) });
      const mine = v.acts.filter((a) => a.seat === plan.heroPos);
      expect(mine.length).toBe(asked); // asked once per turn: the early answer fitted the solved street
      expect(v.decisions.map((x) => x.options[x.chosen].label)).toEqual(mine.map((a) => a.text));
      for (const x of v.decisions) if (x.grade) expect(x.loss).not.toBeNull();
    }
    expect(early).toBeGreaterThan(3);
    expect(flops).toBeGreaterThan(3);
    expect(oop).toBeGreaterThan(0);
    expect(flops).toBeGreaterThan(oop);
  }, 120_000);
  it('a flop that cannot be solved keeps the choice he made meanwhile', async () => {
    let seen = 0;
    for (const seed of [17, 18, 19, 22]) {
      const { plan } = deal(seed);
      let asked = 0;
      const d = deps((v) => { asked++; return raises(v); });
      const v = await playTable(plan, rules, { ...d, solve: async () => { throw new Error('no memory'); } });
      const mine = v.acts.filter((a) => a.seat === plan.heroPos);
      expect(mine.length).toBe(asked);
      expect(v.decisions.map((x) => x.options[x.chosen].label)).toEqual(mine.map((a) => a.text));
      expect(total(v.result!.final)).toBeCloseTo(total(plan.stacks), 6);
      if (v.decisions.some((x) => x.street === 'flop' && x.reason?.includes('không giải được'))) seen++;
    }
    expect(seen).toBeGreaterThan(1);
  }, 120_000);
  it('once he has folded, deep villains play the shipped grid: nothing is solved for a hand he only watches', async () => {
    let after = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { plan } = deal(seed, 60);
      if (Math.min(...plan.stacks) < 16) continue;
      let folded = false, own = 0;
      const d = deps((v) => { const i = v.ask!.options.findIndex((o) => o.kind === 'fold'); folded ||= i >= 0; return Math.max(0, i); });
      const v = await playTable(plan, rules, { ...d, preflop: (g, k) => { if (folded && g.stacks) own++; else if (folded) after++; return d.preflop(g, k); } });
      expect(own).toBe(0);
      expect(total(v.result!.final)).toBeCloseTo(total(plan.stacks), 6);
    }
    expect(after).toBeGreaterThan(3);
  }, 120_000);
});

describe('the last call is graded by its price (R-3b)', () => {
  const big = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
  const playOn = (seed: number): ((v: TableView) => Choice) => {
    const r = rng(seed);
    return (v) => { const o = v.ask!.options, up = o.findIndex((y) => y.kind === 'raise' || y.kind === 'bet'), stay = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), x = r(); return v.street === 'preflop' ? (x < 0.5 && up >= 0 && v.ask!.toCall < 2.1 ? up : stay) : x < 0.2 && up >= 0 ? up : x < 0.8 || !v.ask!.toCall ? stay : 0; };
  };
  for (const [start, seed, hand, word] of [['bubble', 3016, 16, 'khi tính ICM'], ['mid', 7014, 14, 'Theo range ước lượng']] as const) it(`${start}: a call with next to nothing is a mistake, and says what it needed`, async () => {
    const plan = dealPlan(startRun(big, { ...defaultRunConfig(big), start, avgBb: 20 }, seed));
    const v = await playTable(plan, rules, { ...deps(playOn(hand)), solve: nodeDeps(() => 0, { iterations: 8 }).solve });
    const d = v.decisions.find((x) => x.how)!;
    expect(d.options[d.chosen].kind).toBe('call');
    expect(d.grade).toBe('mistake');
    expect(d.how).toContain(word);
    expect(d.lost).toBeGreaterThan(1);
    expect(d.share === undefined).toBe(start === 'mid');
    expect(d.options[d.best ?? d.loss!.indexOf(0)].kind).toBe('fold');
    expect(Number.isNaN(d.loss![d.options.findIndex((o) => o.kind === 'allin' || o.kind === 'raise')] ?? NaN)).toBe(true);
  }, 60_000);
  const bubble = { ...big, tableSize: 6 as const };
  const passive = (v: TableView): Choice => Math.max(0, v.ask!.options.findIndex((o) => o.kind === 'check' || o.kind === 'call'));
  const onBubble = (seed: number) => playTable(dealPlan(startRun(bubble, { ...defaultRunConfig(bubble), start: 'bubble', avgBb: 20 }, seed)), rules, { ...deps(passive), solve: nodeDeps(() => 0, { iterations: 8 }).solve });
  it('guessed ranges stay guesses near the money: a limped pot on the bubble', async () => {
    const priced = (await onBubble(5039)).decisions.filter((d) => d.how?.includes('equity'));
    expect(priced.length).toBeGreaterThan(0);
    for (const d of priced) { expect(d.how).toContain('Theo range ước lượng'); expect(d.grade).not.toBe('blunder'); }
  }, 60_000);
  it('near the money the streets are solved for the prizes: checks are graded too, as a share of them', async () => {
    const after = (await onBubble(5030)).decisions.filter((d) => d.street !== 'preflop' && d.grade);
    expect(after.map((d) => d.options[d.chosen].kind)).toContain('check');
    for (const d of after) expect(d.share).toBeGreaterThanOrEqual(0);
    expect(after.find((d) => d.how)?.how).toContain('khi tính ICM');
  }, 120_000);
});
