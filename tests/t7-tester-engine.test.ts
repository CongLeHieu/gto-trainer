// QA T-7 tester: edge cases of the tournament run engine (src/lib/tourneyRun.ts) not covered by t7-tourney-run.test.ts:
// chip conservation on every table size (incl. heads-up tables), balancing, finishes, heads-up positions, ties,
// determinism / persistence and parseRun.
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import {
  balance, balancedSeats, bustPlaces, dealPlan, defaultRunConfig, finishHand, HandPlan, heroSeat, nextRand, parseRun, playersLeft, prizeOf,
  resolveHand, RunConfig, RunStart, RunState, RunStrategy, runSummary, startRun,
} from '../src/lib/tourneyRun';
import { sitePreset, TableSize, TournamentSettings, withEventType, withFieldSize, withTableSize } from '../src/lib/tournament';

type Done = Extract<ReturnType<typeof resolveHand>, { shover: number | null }>;

const settingsOf = (ts: TableSize, field = 100, ev: TournamentSettings['eventType'] = 'freezeout') =>
  withTableSize(withEventType(withFieldSize(sitePreset('gg'), field), ev), ts);
const cfg = (s: TournamentSettings, patch: Partial<RunConfig> = {}): RunConfig => ({ ...defaultRunConfig(s), speed: 'hyper', ...patch });
const chipsOf = (st: RunState) => st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0) + st.fieldChips;

/** Top-`share` classes by a simple strength proxy (as the existing T-7 test). */
function fake(n: number, open = 0.3, call = 0.12): RunStrategy {
  const rank = HAND_CLASSES.map((h) => h.index).sort((a, b) => ((a / 13 | 0) + (a % 13)) - ((b / 13 | 0) + (b % 13)));
  const top = (share: number) => { const r = new Array(169).fill(0); rank.slice(0, Math.round(share * 169)).forEach((i) => { r[i] = 1; }); return r; };
  return {
    push: Array.from({ length: n }, () => top(open)),
    call: Array.from({ length: n }, (_, k) => Array.from({ length: n }, (_, j) => (j > k ? top(call) : []))),
    forced: Array.from({ length: n }, () => new Array(n).fill(false)),
  };
}
/** One hand with the fake strategy; the hero plays by the same rule (deterministic). */
function playHand(st: RunState): { plan: HandPlan; res: Done; next: RunState } {
  const plan = dealPlan(st);
  const strat = fake(plan.stacks.length);
  let res = resolveHand(plan, strat);
  if (res.stop) {
    const node = res.stop;
    const f = node.action === 'open' ? strat.push[node.hero][plan.cls[plan.heroPos]] : strat.call[node.opener][node.hero][plan.cls[plan.heroPos]];
    res = resolveHand(plan, strat, f > 0.5 ? ['play', 'play'] : 'fold');
  }
  if (res.stop) throw new Error('stopped twice');
  return { plan, res, next: finishHand(st, plan, res) };
}
/** A walk (everyone folds to the BB): no showdown, nobody busts at the table (stacks well above the blinds). */
function walk(st: RunState): { plan: HandPlan; res: Done } {
  const plan = dealPlan(st);
  const strat = fake(plan.stacks.length, 0, 0);
  let res = resolveHand(plan, strat);
  if (res.stop) res = resolveHand(plan, strat, 'fold');
  return { plan, res: res as Done };
}

describe('T-7 tester: balancedSeats', () => {
  it('never exceeds the table size, seats everyone and keeps tables within one seat of each other', () => {
    for (const size of [2, 6, 7, 8, 9]) {
      for (let left = 2; left <= 600; left++) {
        const seats = balancedSeats(left, size);
        const tables = Math.ceil(left / size);
        expect(seats).toBeLessThanOrEqual(size);
        expect(seats).toBeGreaterThanOrEqual(2);
        expect(seats * tables).toBeGreaterThanOrEqual(left);
        expect((seats - 1) * tables).toBeLessThan(left);
      }
    }
    expect(balancedSeats(0, 9)).toBe(0);
    expect(balancedSeats(1, 9)).toBe(1);
  });
});

describe('T-7 tester: chip conservation and finishes over whole runs', () => {
  const starts: RunStart[] = ['mid', 'nearBubble', 'bubble', 'ftBubble', 'finalTable'];
  for (const ts of [9, 6, 2] as TableSize[]) {
    it(`table size ${ts}: chips are conserved after every hand and a win means the hero holds every chip`, () => {
      const s = settingsOf(ts);
      const bad: string[] = [];
      for (const start of starts) {
        for (let seed = 1; seed <= 25; seed++) {
          let st = startRun(s, cfg(s, { start }), seed);
          const total = st.total;
          expect(chipsOf(st)).toBeCloseTo(total, 6);
          while (!st.finish) {
            st = playHand(st).next;
            if (!st.finish && Math.abs(chipsOf(st) - total) > 1e-6 * total) { bad.push(`${start}#${seed} hand ${st.no}: ${chipsOf(st).toFixed(2)} of ${total.toFixed(2)}`); break; }
          }
          if (st.finish?.won) {
            const hs = heroSeat(st);
            if (hs < 0 || Math.abs(st.seats[hs]!.chips - total) > 1e-6 * total) bad.push(`${start}#${seed}: won with ${hs < 0 ? 0 : st.seats[hs]!.chips.toFixed(2)} of ${total.toFixed(2)} chips`);
          }
        }
      }
      expect(bad).toEqual([]);
    });
  }

  it('heads-up table, 3 left (2 seated + 1 in the field): the lone field player cannot bust "elsewhere"', () => {
    // Nobody else is at another table with him, so the field must keep its last player (and its chips).
    const s = settingsOf(2, 20);
    const seen: string[] = [];
    for (let seed = 1; seed <= 300; seed++) {
      const st = startRun(s, cfg(s, { start: 'ftBubble' }), seed);
      if (st.fieldCount !== 1) continue;
      const { plan, res } = walk(st);
      const next = finishHand(st, plan, res);
      if (next.fieldCount === 0 && playersLeft(next) === 2) seen.push(`seed ${seed}: field player vanished, chips ${chipsOf(next).toFixed(1)} of ${st.total.toFixed(1)}`);
    }
    expect(seen).toEqual([]);
  });

  it('field busts never remove more players than the field has, nor change the field chips', () => {
    const s = settingsOf(9, 1000);
    let st = startRun(s, cfg(s, { start: 'mid', avgBb: 10 }), 77);
    for (let i = 0; i < 200 && !st.finish; i++) {
      const before = st;
      const { plan, res } = walk(st);
      st = finishHand(st, plan, res);
      if (st.finish) break;
      expect(st.fieldCount).toBeGreaterThanOrEqual(0);
      expect(playersLeft(st)).toBeLessThanOrEqual(playersLeft(before));
      expect(chipsOf(st)).toBeCloseTo(chipsOf(before), 6);
    }
  });

  it('finishHand does not mutate its input state', () => {
    const s = settingsOf(8);
    const st = startRun(s, cfg(s, { start: 'bubble' }), 5);
    const copy = structuredClone(st);
    const plan = dealPlan(st);
    const after = structuredClone(st); // dealPlan advances the rng (by design)
    const strat = fake(plan.stacks.length);
    let res = resolveHand(plan, strat);
    if (res.stop) res = resolveHand(plan, strat, 'play');
    finishHand(st, plan, res as Done);
    expect(st).toEqual(after);
    expect(st.rng).not.toBe(copy.rng);
  });
});

describe('T-7 tester: balancing', () => {
  it('extra villains move to the field with their chips; the hero always stays', () => {
    const s = settingsOf(9, 200);
    for (let seed = 1; seed <= 50; seed++) {
      const st = startRun(s, cfg(s, { start: 'mid' }), seed);
      // Pretend half the field busted elsewhere: 12 left would be 6-handed.
      const seated = st.seats.filter(Boolean).length;
      st.fieldCount = 12 - seated;
      const total = chipsOf(st);
      let r = seed;
      balance(st, () => nextRand({ rng: r++ }));
      expect(st.seats.filter(Boolean).length).toBe(balancedSeats(12, 9));
      expect(heroSeat(st)).toBeGreaterThanOrEqual(0);
      expect(chipsOf(st)).toBeCloseTo(total, 6);
      expect(playersLeft(st)).toBe(12);
    }
  });

  it('missing seats come from the field; the last field player brings exactly the field chips; seats get positive chips', () => {
    const s = settingsOf(9, 200);
    for (let seed = 1; seed <= 50; seed++) {
      const st = startRun(s, cfg(s, { start: 'mid' }), seed);
      // Bust all but the hero and one villain at the table, leave 4 in the field: 6 left → everyone at one table.
      const keep = st.seats.findIndex((x) => x && x.id !== 0);
      const freed = st.seats.reduce((a, x, i) => (x && x.id !== 0 && i !== keep ? a + x.chips : a), 0);
      st.seats = st.seats.map((x, i) => (x && (x.id === 0 || i === keep) ? x : null));
      st.fieldCount = 4;
      st.fieldChips += freed;
      const total = chipsOf(st);
      const fieldChips = st.fieldChips;
      let r = seed;
      balance(st, () => nextRand({ rng: r++ }));
      expect(st.fieldCount).toBe(0);
      expect(st.fieldChips).toBe(0);
      expect(st.seats.filter(Boolean).length).toBe(6);
      expect(chipsOf(st)).toBeCloseTo(total, 6);
      const newcomers = st.seats.filter((x): x is NonNullable<typeof x> => !!x && x.id !== 0 && st.seats.indexOf(x) !== keep);
      expect(newcomers.reduce((a, x) => a + x.chips, 0)).toBeCloseTo(fieldChips, 6);
      for (const x of newcomers) expect(x.chips).toBeGreaterThan(0);
      expect(new Set(st.seats.filter(Boolean).map((x) => x!.id)).size).toBe(6);
    }
  });

  it('the button is on an occupied seat after every hand (busts and balancing included)', () => {
    const s = settingsOf(6, 60);
    for (let seed = 1; seed <= 20; seed++) {
      let st = startRun(s, cfg(s, { start: 'nearBubble' }), seed);
      while (!st.finish) {
        expect(st.seats[st.button]).not.toBeNull();
        st = playHand(st).next;
      }
    }
  });
});

describe('T-7 tester: heads-up and positions', () => {
  it('heads-up: the button posts the SB and acts first; the other seat is the BB', () => {
    const s = settingsOf(8);
    const st = startRun(s, cfg(s, { start: 'finalTable' }), 3);
    const hero = heroSeat(st);
    const vil = st.seats.findIndex((x, i) => x && i !== hero);
    st.seats = st.seats.map((x, i) => (i === hero || i === vil ? x : null));
    st.button = vil;
    const plan = dealPlan(st);
    expect(plan.labels).toEqual(['SB', 'BB']);
    expect(plan.seat).toEqual([vil, hero]);
    expect(plan.heroPos).toBe(1);
    expect(plan.game.stacks).toHaveLength(2);
  });

  it('3+ handed: the button is the third position from the end (BTN, SB, BB)', () => {
    const s = settingsOf(9);
    for (let seed = 1; seed <= 20; seed++) {
      const st = startRun(s, cfg(s, { start: 'finalTable' }), seed);
      const plan = dealPlan(st);
      const n = plan.seat.length;
      expect(plan.seat[n - 3]).toBe(st.button);
      expect(plan.labels[n - 3]).toBe('BTN');
      expect(new Set(plan.seat).size).toBe(n);
    }
  });

  it('a heads-up final (2 left, field empty) ends with a winner and both finishing places', () => {
    const s = settingsOf(8);
    for (let seed = 1; seed <= 30; seed++) {
      let st = startRun(s, cfg(s, { start: 'finalTable' }), seed);
      const hero = heroSeat(st);
      const vil = st.seats.findIndex((x, i) => x && i !== hero);
      st.seats = st.seats.map((x, i) => (i === hero ? { id: 0, chips: st.total / 2 } : i === vil ? { id: x!.id, chips: st.total / 2 } : null));
      st.button = hero;
      while (!st.finish) st = playHand(st).next;
      expect([1, 2]).toContain(st.finish.place);
      expect(st.finish.won).toBe(st.finish.place === 1);
      expect(st.finish.prize).toBeCloseTo(prizeOf(st, st.finish.place), 9);
      expect(st.finish.prize).toBeGreaterThan(0);
    }
  });
});

describe('T-7 tester: hand resolution', () => {
  it('a split pot (both play the board) conserves chips and has no winner', () => {
    const s = settingsOf(8);
    const st = startRun(s, cfg(s, { start: 'finalTable' }), 8);
    const plan = dealPlan(st);
    const n = plan.stacks.length;
    // Board: royal flush in spades; the shover (UTG) and the BB hold low clubs / diamonds.
    const card = (r: number, suit: number) => r * 4 + suit;
    plan.board = [card(12, 3), card(11, 3), card(10, 3), card(9, 3), card(8, 3)];
    plan.cards = plan.cards.map((_, p) => [card(p % 6, 0), card(p % 6, 1)] as [number, number]);
    plan.heroPos = 1; // hero folds UTG+1
    const strat = fake(n, 0, 0);
    strat.push[0] = new Array(169).fill(1);
    strat.call[0][n - 1] = new Array(169).fill(1);
    const res = resolveHand(plan, strat, 'fold') as Done;
    expect(res.shover).toBe(0);
    expect(res.caller).toBe(n - 1);
    expect(res.tie).toBe(true);
    expect(res.winner).toBeNull();
    expect(res.final.reduce((a, x) => a + x, 0)).toBeCloseTo(plan.stacks.reduce((a, x) => a + x, 0), 9);
  });

  it('a walk gives the BB the blinds and antes and busts nobody', () => {
    const s = settingsOf(8);
    const st = startRun(s, cfg(s, { start: 'finalTable' }), 4);
    const { plan, res } = walk(st);
    const n = plan.stacks.length;
    expect(res.shover).toBeNull();
    expect(res.acts[n - 1]).toBe('walk');
    expect(res.final[n - 1]).toBeGreaterThan(plan.stacks[n - 1]);
    expect(bustPlaces(plan.stacks, res.final, plan.left)).toEqual([]);
  });

  it('bust places: two busts in one hand take the two lowest places left', () => {
    expect(bustPlaces([1, 0.4, 20], [0, 0, 21.4], 9)).toEqual([{ pos: 1, place: 9 }, { pos: 0, place: 8 }]);
  });
});

describe('T-7 tester: finishes', () => {
  it('the hero busting takes the lowest place left and the prize of that place', () => {
    const s = settingsOf(9, 100);
    let found = 0;
    for (let seed = 1; seed <= 40 && found < 5; seed++) {
      let st = startRun(s, cfg(s, { start: 'bubble' }), seed);
      while (!st.finish) {
        const left = playersLeft(st);
        const { next } = playHand(st);
        if (next.finish && !next.finish.won && !next.finish.seat) {
          expect(next.finish.place).toBeLessThanOrEqual(left);
          expect(next.finish.place).toBeGreaterThanOrEqual(left - 1);
          expect(next.finish.prize).toBeCloseTo((s.payouts[next.finish.place - 1] ?? 0) * next.pool, 9);
          expect(heroSeat(next)).toBe(-1);
          found++;
        }
        st = next;
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('a satellite ends with a seat as soon as everyone left has one', () => {
    const s = settingsOf(9, 100, 'satellite');
    let seats = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let st = startRun(s, cfg(s, { start: 'bubble' }), seed);
      while (!st.finish) st = playHand(st).next;
      if (st.finish.seat) {
        seats++;
        expect(st.finish.won).toBe(false);
        expect(st.finish.place).toBeLessThanOrEqual(s.seats!);
        expect(st.finish.prize).toBeGreaterThan(0);
        expect(heroSeat(st)).toBeGreaterThanOrEqual(0);
      }
    }
    expect(seats).toBeGreaterThan(0);
  });

  it('the start average stack is the chosen one (hero starts at the average)', () => {
    // Docs §7: "the hero starts at the average". With a small field the field's floor (0.5 × avg per player) inflates
    // the total when the table draws big stacks.
    const s = settingsOf(8, 100);
    const off: string[] = [];
    for (const start of ['bubble', 'ftBubble'] as RunStart[]) {
      for (let seed = 1; seed <= 400; seed++) {
        const st = startRun(s, cfg(s, { start, avgBb: 10 }), seed);
        const avg = st.total / playersLeft(st);
        if (Math.abs(avg - 10) > 1) off.push(`${start}#${seed}: avg ${avg.toFixed(2)}`);
      }
    }
    expect(off).toEqual([]);
  });
});

describe('T-7 tester: determinism and persistence', () => {
  it('a JSON round trip mid-run continues with the same hands', () => {
    const s = settingsOf(6, 60);
    let a = startRun(s, cfg(s, { start: 'nearBubble' }), 99);
    for (let i = 0; i < 10 && !a.finish; i++) a = playHand(a).next;
    let b = parseRun(JSON.parse(JSON.stringify(a)))!;
    expect(b).not.toBeNull();
    for (let i = 0; i < 20 && !a.finish; i++) {
      const pa = playHand(a), pb = playHand(b);
      expect(pb.plan.cards).toEqual(pa.plan.cards);
      expect(pb.plan.board).toEqual(pa.plan.board);
      expect(pb.res.final).toEqual(pa.res.final);
      a = pa.next; b = pb.next;
    }
  });

  it('dealing twice from copies of one state gives the same plan (a reload re-deals the same hand)', () => {
    const s = settingsOf(9);
    const st = startRun(s, cfg(s, { start: 'mid' }), 1234);
    expect(dealPlan(structuredClone(st))).toEqual(dealPlan(structuredClone(st)));
  });

  it('parseRun accepts a finished run (hero no longer seated)', () => {
    const s = settingsOf(9, 100);
    let st = startRun(s, cfg(s, { start: 'bubble' }), 3);
    while (!st.finish) st = playHand(st).next;
    expect(parseRun(JSON.parse(JSON.stringify(st)))).toEqual(st);
  });

  it('parseRun rejects broken runs', () => {
    const s = settingsOf(9);
    const st = startRun(s, cfg(s), 9);
    const j = () => JSON.parse(JSON.stringify(st)) as RunState;
    expect(parseRun({ ...j(), seats: [{ id: 0, chips: 5 }] })).toBeNull(); // one seat
    expect(parseRun({ ...j(), bb: 'x' })).toBeNull();
    expect(parseRun({ ...j(), seats: j().seats.map((x) => (x && x.id === 0 ? null : x)) })).toBeNull(); // no hero, not finished
    expect(parseRun({ ...j(), config: { ...st.config, speed: 'ultra' } })).toBeNull();
    expect(parseRun({ ...j(), settings: { ...st.settings, payouts: null } })).toBeNull();
    expect(parseRun('{"v":1}')).toBeNull();
  });

  it('parseRun rejects a run whose fields the UI reads are missing or malformed (trail, finish)', () => {
    // RunSide renders run.trail.map(...) and Finish renders finish.place: a stored run without them crashes the view on
    // every load (the error boundary shows "Đã xảy ra lỗi" until storage is cleared).
    const s = settingsOf(9);
    const st = startRun(s, cfg(s), 9);
    const j = () => JSON.parse(JSON.stringify(st)) as Record<string, unknown>;
    const noTrail = j(); delete noTrail.trail;
    expect(parseRun(noTrail)).toBeNull();
    expect(parseRun({ ...j(), finish: { place: 'x' } })).toBeNull();
  });

  it('runSummary of a finished run (hero busted) reports 0bb for the hero without throwing', () => {
    const s = settingsOf(9, 100);
    let st = startRun(s, cfg(s, { start: 'bubble' }), 3);
    while (!st.finish) st = playHand(st).next;
    const sum = runSummary(st);
    if (!st.finish.won && !st.finish.seat) expect(sum.heroBb).toBe(0);
    expect(Number.isFinite(sum.avgBb)).toBe(true);
  });
});
