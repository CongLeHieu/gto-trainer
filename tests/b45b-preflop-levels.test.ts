// B-45b: preflop drill levels, RNG mode with more than two actions, timeout, decision records, report and replay.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseModes } from '../src/components/ModeToggles';
import { rng } from '../src/lib/cards';
import { adaptStep, defaultLevelState, LevelState } from '../src/lib/drillLevel';
import { defaultPfdConfig, PFD_KINDS, drawUnit, pfdUnits, usableReport } from '../src/lib/drillPreflop';
import {
  icmPrint, joinPfdHistory, parsePfdHistory, pfdDecision, PfdDecision, PFD_DB_KEEP, pfdHistory, pfdReplay, pfdReport, readPfdDecision, sameSolution,
} from '../src/lib/drillPreflopHistory';
import {
  clearDealable, clearSides, dealClearPf, dealPfd, isMixedPf, mixedClassesPf, pfdLevelConfig, PFD_LEVELS, PFD_PROMOTE_MEDIAN_MS, pfdRngLine, rngActionPf, rngBands, scorePfd,
} from '../src/lib/drillPreflopLevel';
import { HAND_BY_LABEL } from '../src/lib/hands';
import type { PfAction } from '../src/lib/preflop';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { PreflopNode, preflopGameFromSettings } from '../src/lib/preflopStudy';
import { defaultSettings, TournamentSettings, withTableSize } from '../src/lib/tournament';
import { shippedTieMatrix } from './helpers';

const settings: TournamentSettings = { ...defaultSettings(), tableSize: 8 };
const gameAt = (bb: number) => preflopGameFromSettings(settings, bb);
const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined });
const at = async (node: PreflopNode, stackBb = 30) => {
  const res = await svc.get(gameAt(stackBb), node.opener);
  return usableReport(res, node, res.equities)!;
};
const BB_VS_BTN: PreflopNode = { kind: 'vsRaise', hero: 7, opener: 5 };

/** A one-class report (class 0) with these actions, frequencies and EVs vs fold. */
const mini = (actions: PfAction[], freq: number[], ev: number[]) => {
  const col = (x: number) => Array.from({ length: 169 }, () => x);
  return { actions, freq: freq.map(col), evVsFold: ev.map(col), best: col(ev.indexOf(Math.max(...ev))), reach: null } as unknown as Parameters<typeof scorePfd>[0] & Parameters<typeof mixedClassesPf>[0];
};

describe('levels', () => {
  it('a level sets the situations, stacks and hard share but keeps the EV model; Tự chọn is the config itself', () => {
    const c = { ...defaultPfdConfig(), model: 'icm' as const, stacks: [15] };
    expect(pfdLevelConfig(c, null)).toBe(c);
    expect(pfdLevelConfig(c, 1)).toEqual({ kinds: ['rfi', 'vsRaise'], stacks: [25, 30, 40], model: 'icm', hardShare: 0, natural: true, basic: true });
    expect(pfdLevelConfig(c, 4).kinds).toEqual(PFD_KINDS.map(([k]) => k).filter((k) => k !== 'vs5bet')); // too few nodes (realism-2)
    for (const l of [2, 3, 4] as const) expect(pfdLevelConfig(c, l).kinds.length).toBeGreaterThanOrEqual(pfdLevelConfig(c, (l - 1) as 1).kinds.length);
  });

  it('Cấp 1 has no pot opened by the SB, except heads-up; every seat behind an opener answers him', () => {
    const units = pfdUnits(8, pfdLevelConfig(defaultPfdConfig(), 1), gameAt);
    const facing = units.filter((u) => u.node.kind === 'vsRaise');
    expect(facing.length).toBe(3 * (28 - 1)); // stacks × (opener, responder) pairs without SB–BB
    expect(new Set(facing.map((u) => u.node.hero)).size).toBe(7);
    expect(units.some((u) => u.node.opener === 6)).toBe(false);
    const hu = (bb: number) => preflopGameFromSettings(withTableSize(settings, 2), bb);
    expect(pfdUnits(2, pfdLevelConfig(defaultPfdConfig(), 1), hu)).toHaveLength(3 * 2);
  });

  it('Cấp 1 deals clear hands of every side that has some, never a hard one', async () => {
    const { r } = await at(BB_VS_BTN);
    expect(clearDealable(r)).toBe(true);
    const sides = clearSides(r);
    const rand = rng(3);
    const seen = new Map<string, number>();
    for (let i = 0; i < 400; i++) {
      const d = dealClearPf(r, rand);
      expect(d.hard).toBe(false);
      const best = r.actions[r.best[d.cls]];
      const side = best === 'raise' || best === 'allin' ? 'aggressive' : best as 'fold' | 'call';
      expect(sides[side]).toContain(d.cls);
      expect(scorePfd(r, d.cls, r.best[d.cls]).score.grade).toBe('best');
      // Any other answer is a real mistake, but for the other aggressive one when it is as good.
      r.actions.forEach((x, k) => {
        const { lossBb, grade, callLow, soft } = scorePfd(r, d.cls, k).score;
        if (callLow) { expect([x, grade]).toEqual(['call', 'inaccuracy']); return; } // flatting a hand that should raise
        if (soft) { expect(grade).toBe('inaccuracy'); return; } // folding a hand near the edge
        if (lossBb < 0.3 - 1e-9) { expect(side === 'aggressive' ? ['raise', 'allin'] : [best]).toContain(x); expect(['best', 'correct']).toContain(grade); }
      });
      seen.set(side, (seen.get(side) ?? 0) + 1);
    }
    expect(seen.size).toBe(Object.values(sides).filter((x) => x.length).length);
    for (const k of seen.values()) expect(k).toBeGreaterThan(400 / seen.size / 1.4);
  });

  it('Cấp 1 deals the BB its premium 3-bets, split between raise and all-in at the same EV (QA P-1)', async () => {
    const { r } = await at({ kind: 'vsRaise', hero: 7, opener: 0 });
    const { aggressive } = clearSides(r);
    expect(aggressive).toContain(HAND_BY_LABEL.get('AA')!.index);
    expect(aggressive.length).toBeGreaterThanOrEqual(4);
  });

  it('Cấp 1 has one right side: no hand whose answer of another side costs nothing (AK facing a 3-bet)', () => {
    const label = (l: string) => HAND_BY_LABEL.get(l)!.index;
    const flat = (v: number) => new Array<number>(169).fill(v);
    const r = {
      node: { kind: 'vs3bet', hero: 5, opener: 5, responder: 7 }, stackBb: 40, labels: new Array<string>(8).fill(''), actions: ['fold', 'call', 'raise', 'allin'],
      reach: null, freq: [0, 1, 0, 0].map(flat), evVsFold: [0, 3, 2.5, 2.4].map(flat), best: flat(1),
    } as unknown as Parameters<typeof clearSides>[0];
    const { call } = clearSides(r);
    expect(call).toContain(label('AQs'));
    for (const l of ['AA', 'AKs', 'AKo']) expect(call).not.toContain(label(l));
  });

  it('a level draws the kinds by weight, and every seat faces opens (realism review P-4, B-47)', () => {
    const c = pfdLevelConfig(defaultPfdConfig(), 4);
    const units = pfdUnits(8, c, gameAt);
    const rand = rng(7), N = 4000;
    const drawn = Array.from({ length: N }, () => drawUnit(units, new Set(), rand, c.natural)!);
    const share = (k: string) => drawn.filter((u) => u.node.kind === k).length / N;
    expect(share('rfi')).toBeGreaterThan(share('vs3bet') * 1.5);
    expect(share('vs3bet')).toBeGreaterThan(share('vsSqueeze') * 1.4);
    const facing = drawn.filter((u) => u.node.kind === 'vsRaise');
    expect(new Set(facing.map((u) => u.node.hero)).size).toBe(7);
  });

  it('Cấp 3 → 4 uses the drill\'s own median time (60% of 15 s)', () => {
    const e = { g: 'best' as const, l: 0, s: 1, h: true, f: true, ms: 8500 };
    const state: LevelState = { ...defaultLevelState(), level: 3, window: Array.from({ length: 29 }, () => e) };
    const rec = { grade: 'best' as const, ev_loss_bb: 0, stake_bb: 1, spot: { level: 3, hard: true, rng: { mixed: true, followed: true }, ms: 8500 } };
    expect(PFD_PROMOTE_MEDIAN_MS).toBe(9000);
    expect(adaptStep(state, rec, PFD_PROMOTE_MEDIAN_MS).change).toEqual({ dir: 'up', to: 4 });
    expect(adaptStep(state, rec).change).toBeNull(); // the push/fold drill's 6 s
  });
});

describe('RNG with several actions', () => {
  it('rolls go to the most aggressive action first and cover 0–99; actions under 10% get none', () => {
    const r = mini(['fold', 'call', 'raise', 'allin'], [0.2, 0.45, 0.3, 0.05], [0, 0.1, 0.1, 0.05]);
    expect(rngBands(r, 0)).toEqual([{ action: 2, lo: 0, hi: 31 }, { action: 1, lo: 32, hi: 78 }, { action: 0, lo: 79, hi: 99 }]);
    expect([0, 31, 32, 78, 79, 99].map((x) => rngActionPf(r, 0, x))).toEqual([2, 2, 1, 1, 0, 0]);
    expect(isMixedPf(r, 0)).toBe(true);
  });
  it('a frequency with a real EV gap is not a mix, nor is a pure hand', () => {
    expect(isMixedPf(mini(['fold', 'call'], [0.15, 0.85], [0, 0.4]), 0)).toBe(false);
    expect(isMixedPf(mini(['fold', 'call'], [0.04, 0.96], [0, 0.1]), 0)).toBe(false);
  });
  it('a split with a real EV gap is not called a pure hand (QA P-5)', () => {
    const line = (f: number[]) => { const r = mini(['fold', 'call'], f, [0, 0.4]); return pfdRngLine(r, 0, scorePfd(r, 0, 1, 50).rng!, ['Fold', 'Call']); };
    expect(line([0.15, 0.85])).toContain('chênh EV');
    expect(line([0, 1])).toContain('Tay thuần');
  });
  it('the tag never changes the grade; a pure hand follows with the best action', () => {
    const r = mini(['fold', 'call'], [0.5, 0.5], [0, 0.02]);
    expect(scorePfd(r, 0, 0, 10)).toMatchObject({ score: { grade: 'correct' }, rng: { mixed: true, followed: false } });
    expect(scorePfd(r, 0, 1, 10).rng).toEqual({ roll: 10, mixed: true, followed: true });
    expect(pfdRngLine(r, 0, { roll: 10, mixed: true, followed: false }, ['Fold', 'Call'])).toBe('Sai tần suất: RNG 10 → nên Call');
    expect(scorePfd(mini(['fold', 'call'], [0, 1], [0, 2]), 0, 1, 99).rng).toMatchObject({ mixed: false, followed: true });
  });
  it('RNG mode deals more mixed hands', async () => {
    const { r, hard } = await at(BB_VS_BTN);
    const mixed = mixedClassesPf(r);
    expect(mixed.length).toBeGreaterThan(0);
    const share = (on: boolean) => {
      const rand = rng(5);
      return Array.from({ length: 1500 }, () => dealPfd(r, null, 0, on, hard, rand)).filter((d) => mixed.includes(d.cls)).length / 1500;
    };
    expect(share(true) - share(false)).toBeGreaterThan(0.1);
  });
});

describe('timeout', () => {
  it('folds the hand: its EV loss counts, the grade is at least Inaccuracy and the roll is not followed', () => {
    const good = mini(['fold', 'call'], [0, 1], [0, 2]);
    expect(scorePfd(good, 0, 'timeout').score).toMatchObject({ chosen: 0, lossBb: 2, grade: 'blunder' });
    const trash = mini(['fold', 'call'], [1, 0], [0, -2]);
    expect(scorePfd(trash, 0, 'timeout', 5)).toMatchObject({ score: { chosen: 0, lossBb: 0, grade: 'inaccuracy' }, rng: { followed: false } });
  });
});

const record = async (over: Partial<Parameters<typeof pfdDecision>[0]> = {}, at0 = '2026-12-24T10:00:00.000Z'): Promise<PfdDecision> => {
  const { r } = await at(BB_VS_BTN);
  const cls = HAND_BY_LABEL.get('72o')!.index;
  const { score } = scorePfd(r, cls, r.actions.indexOf('allin'));
  return pfdDecision({
    sessionId: 's1', node: BB_VS_BTN, stackBb: 30, model: 'chipEV', settings, cls, hard: false, actions: r.actions, labels: r.actions, title: 'BB vs BTN', score, level: 2, ...over,
  }, new Date(at0));
};

describe('history', () => {
  it('a record survives JSON and validation', async () => {
    const x = await record({ rng: { roll: 3, mixed: false, followed: false }, tb: 15, ms: 4200, timeout: true });
    expect(readPfdDecision(JSON.parse(JSON.stringify(x)))).toEqual(x);
    expect(x).toMatchObject({ node: 'vsRaise', action: 'allin', best: 'fold', hand: '72o', spot: { level: 2, ms: 4200, tb: 15, timeout: true } });
    expect(JSON.stringify(x.spot).length).toBeLessThan(1000);
  });
  it('rejects malformed rows', async () => {
    const x = await record();
    const bad: unknown[] = [
      null, { ...x, node: 'vsLimp' }, { ...x, stack_bb: 33 }, { ...x, hand: 'ZZ' }, { ...x, ev_loss_bb: 1e308 }, { ...x, ev_loss_bb: null }, { ...x, action: 'shove' },
      { ...x, spot: { ...x.spot, n: 5 } }, { ...x, spot: { ...x.spot, opener: 7 } }, { ...x, spot: { ...x.spot, hero: 5 } }, { ...x, spot: { ...x.spot, ante: { type: 'constructor', amount: 1 } } },
      { ...x, spot: { ...x.spot, openBb: 1 } }, { ...x, spot: { ...x.spot, title: { a: 1 } } }, { ...x, node: 'vs3bet' },
    ];
    for (const b of bad) expect(readPfdDecision(b)).toBeNull();
    expect(parsePfdHistory(JSON.stringify([x, ...bad]))).toEqual([x]);
    expect(parsePfdHistory('{oops')).toEqual([]);
    expect(parsePfdHistory('{}')).toEqual([]);
  });
  it('joins the rows of two tabs without doubles, oldest first (QA T-1)', async () => {
    const a = await record(), b = await record({ sessionId: 's2' }, '2026-12-24T12:00:00.000Z');
    expect(joinPfdHistory([b], [a, b])).toEqual([a, b]);
    expect(joinPfdHistory([], [])).toEqual([]);
  });
  it('summary and report: newest sessions first, replays apart, worst mistakes once per spot', async () => {
    const a = await record(), b = await record({ sessionId: 's2' }, '2026-12-24T12:00:00.000Z');
    const again = await record({ replay: true }, '2026-12-24T10:05:00.000Z');
    expect(again.spot.level).toBeUndefined();
    expect(pfdHistory([a, b, again]).sessions.map((s) => [s.id, s.stats.n])).toEqual([['s2', 1], ['s1', 2]]);
    expect(pfdHistory([a, b]).byKind.map((g) => [g.key, g.stats.n])).toEqual([['vsRaise', 2]]);
    const rep = pfdReport([again, a]);
    expect(rep).toMatchObject({ n: 2, minutes: 5, stats: { n: 1 }, replay: { n: 1 } });
    expect(rep.worst).toEqual([a]);
    expect(rep.byPosition.map((g) => g.label)).toEqual(['BB']);
    expect(rep.byLevel.map((g) => g.label)).toEqual(['Cấp 2']);
  });
});

describe('replay', () => {
  it('rebuilds the recorded table, ante, open and node whatever the current settings are', async () => {
    const x = await record({ rng: { roll: 3, mixed: false, followed: false } });
    const now: TournamentSettings = { ...withTableSize(settings, 6), ante: { type: 'none', amount: 0 }, open: { ...settings.open, openBb: 2.5 } };
    const it2 = pfdReplay(now, x);
    expect(preflopGameFromSettings(it2.settings, it2.stackBb)).toEqual(gameAt(30));
    expect(it2).toMatchObject({ node: BB_VS_BTN, model: 'chipEV', cls: HAND_BY_LABEL.get('72o')!.index, rng: true, changed: false });
    expect(sameSolution(it2.settings, now, 'chipEV', { opener: 0 })).toBe(false);
    expect(sameSolution(it2.settings, settings, 'chipEV', { opener: 0 })).toBe(true);
  });
  it('an ICM mistake says when the tournament situation changed', async () => {
    const x = await record({ model: 'icm' });
    expect(x.spot.icm).toBe(icmPrint(settings));
    expect(pfdReplay(settings, x).changed).toBe(false);
    expect(pfdReplay({ ...settings, playersLeft: settings.playersLeft - 1 }, x).changed).toBe(true);
    // The other tables' average stack is part of the ICM game, but not of a final table's.
    const deeper = { ...settings, avgStackBb: settings.avgStackBb + 10 };
    expect(settings.playersLeft).toBeGreaterThan(settings.tableSize);
    expect(pfdReplay(deeper, x).changed).toBe(true);
    expect(sameSolution(settings, deeper, 'icm', { opener: 0 })).toBe(false);
    expect(sameSolution(settings, deeper, 'chipEV', { opener: 0 })).toBe(true);
    const ft = { ...settings, playersLeft: settings.tableSize };
    expect(icmPrint({ ...ft, avgStackBb: ft.avgStackBb + 10 })).toBe(icmPrint(ft));
  });
});

describe('stored mode toggles (B-41)', () => {
  it('reads what it wrote and ignores malformed values', () => {
    expect(parseModes('{"rng":true,"speed":true,"secs":15}')).toEqual({ rng: true, speed: true, secs: 15 });
    for (const raw of [null, '{x', '[]', '{"rng":1,"secs":999}']) expect(parseModes(raw)).toEqual({ rng: false, speed: false, secs: 8 });
  });
});

describe('schema.sql: preflop_decisions', () => {
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  it('lists every node kind, has RLS, explicit grants and the retention limit', () => {
    const kinds = /preflop_decisions_node_v3_check', 'check \(node in \((.*?)\)\)'/.exec(sql)![1].split(', ');
    for (const [k] of PFD_KINDS) expect(kinds).toContain(`''${k}''`);
    expect(sql).toContain('alter table public.preflop_decisions enable row level security;');
    expect(sql).toContain('revoke all on public.preflop_decisions from anon;');
    expect(sql).toContain('grant select, insert, delete on public.preflop_decisions to authenticated;');
    expect(sql.split('function public.preflop_decisions_trim() returns trigger')[1]).toContain(`offset ${PFD_DB_KEEP - 1} limit 1`);
    expect(sql).toContain('revoke all on function public.preflop_decisions_trim() from public, anon, authenticated;');
  });
});
