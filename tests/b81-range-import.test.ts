// B-81: one-click import of a tournament range into the Ranges editor (docs/specs/B-81.md).
import { beforeEach, describe, expect, it } from 'vitest';
import { shippedChart } from './helpers';
import {
  beginImport, cancelImport, confirmImport, currentPending, deliverImport, finishImport, importStatus, importWork, keepCurrentRange, loadedImport,
} from '../src/components/RangeImport';
import { claimRangesWork, emptyWork, rangesWork } from '../src/components/RangesTab';
import { emptyRange, HAND_BY_LABEL, parseRange, rangeToString } from '../src/lib/hands';
import { CHART_PLUS, chartRangeAt, formatRanges } from '../src/lib/nashChart';
import { PfAction, PreflopGame } from '../src/lib/preflop';
import { PF_NODE_LABELS, preflopNode, settingsHeroPosition } from '../src/lib/preflopStudy';
import {
  heroStackBb, importDefaults, importName, nashCaption, nashSeats, preflopCaption, preflopImportActions, preflopImportNote, preflopImportWeights,
} from '../src/lib/rangeImport';
import { defaultSettings, TournamentSettings } from '../src/lib/tournament';

const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
const game = (n: number, stackBb: number): PreflopGame => ({ n, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2.2 });
const labelsOf = (g: PreflopGame, kind: 'rfi' | 'vsRaise' | 'vsJam', hero: number, opener: number) =>
  preflopImportActions(g, { kind, hero, opener }).map((o) => o.label);

describe('B-81 preflopImportWeights', () => {
  const freq = (rows: [number, number, number][]) => [0, 1, 2].map((a) => Array.from({ length: 169 }, (_, h) => rows[h % rows.length][a]));
  const r = { actions: ['fold', 'raise', 'allin'] as const, freq: freq([[0.4, 0.35, 0.25], [1, 0, 0], [0.996, 0.004, 0], [0, 0.995, 0.005], [0.123, 0.5, 0.377]]) };
  const report = { actions: [...r.actions], freq: r.freq };

  it('RFI Open = raise + all-in, rounded to 0.01, < 0.005 → 0, within [0, 1]', () => {
    const w = preflopImportWeights(report, ['raise', 'allin']);
    expect(w[0]).toBe(0.6); // fully mixed row 0.4 / 0.35 / 0.25
    expect(w[1]).toBe(0);
    expect(w[2]).toBe(0); // 0.4% → 0
    expect(w[3]).toBe(1);
    expect(w[4]).toBe(0.88);
    expect(w.every((x) => x >= 0 && x <= 1)).toBe(true);
    expect(preflopImportWeights(report, ['raise'])[0]).toBe(0.35);
    expect(preflopImportWeights(report, ['call'])).toEqual(emptyRange()); // an action the node does not have adds nothing
  });

  it('round-trips through Lưới → text → lưới exactly', () => {
    const w = preflopImportWeights(report, ['raise', 'allin']);
    expect(parseRange(rangeToString(w))).toEqual(w);
  });
});

describe('B-81 preflopImportActions', () => {
  it('8-max 15bb BTN vs CO: no 3-bet (does not fit the stack)', () => {
    expect(labelsOf(game(8, 15), 'vsRaise', 5, 4)).toEqual(['Defend (Call + All-in)', 'Call', 'All-in']);
  });
  it('40bb has 3-bet', () => {
    expect(labelsOf(game(8, 40), 'vsRaise', 5, 4)).toEqual(['Defend (Call + 3-bet + All-in)', 'Call', '3-bet', 'All-in']);
  });
  it('the BB has Call', () => {
    const o = preflopImportActions(game(8, 40), { kind: 'vsRaise', hero: 7, opener: 5 });
    expect(o.map((x) => x.label)).toEqual(['Defend (Call + 3-bet + All-in)', 'Call', '3-bet', 'All-in']);
    expect(o[0].picks).toEqual(['call', 'raise', 'allin']);
  });
  it('vsJam has [Call] only; RFI has Open / Raise / All-in', () => {
    expect(labelsOf(game(8, 25), 'vsJam', 7, 6)).toEqual(['Call']);
    expect(labelsOf(game(8, 25), 'rfi', 5, 5)).toEqual(['Open (Raise + All-in)', 'Raise', 'All-in']);
  });
  it('heads-up works', () => {
    expect(labelsOf(game(2, 25), 'vsRaise', 1, 0)[0]).toMatch(/^Defend \(Call/);
    expect(labelsOf(game(2, 25), 'vsJam', 1, 0)).toEqual(['Call']);
  });
});

describe('B-81 chartRangeAt', () => {
  const row = shippedChart('9|bb|1').push[0]; // UTG, 9-max, BB ante 1bb

  it('AA = 1 and 72o = 0 at 10bb; weights are 0 / 1', () => {
    const w = chartRangeAt(row, 10);
    expect(w[idx('AA')]).toBe(1);
    expect(w[idx('72o')]).toBe(0);
    expect(w.every((x) => x === 0 || x === 1)).toBe(true);
  });
  it('a class with islands is 1 inside an island and 0 in the gap (agrees with formatRanges)', () => {
    const h = Object.keys(row.islands).map(Number).find((c) => row.islands[c][0][0] - row.values[c] >= 1)!;
    const [a] = row.islands[h][0];
    const gap = a - 0.5;
    expect(gap).toBeGreaterThan(row.values[h]);
    expect(chartRangeAt(row, a)[h]).toBe(1);
    expect(chartRangeAt(row, gap)[h]).toBe(0);
    expect(formatRanges(row.values[h], row.islands[h])).toContain(String(a));
  });
  it('a CHART_PLUS class (or an island through 20+) is 1 at 20', () => {
    const plus = row.values.findIndex((v) => v === CHART_PLUS);
    expect(chartRangeAt(row, 20)[plus]).toBe(1);
    const through = Object.keys(row.islands).map(Number).find((c) => row.islands[c].some(([, b]) => b === CHART_PLUS));
    if (through !== undefined) expect(chartRangeAt(row, 20)[through]).toBe(1);
  });
  it('throws for a non-grid stack', () => {
    expect(() => chartRangeAt(row, 10.25)).toThrow();
  });
});

/** Settings with the hero at position `pos` (action order) of the table. */
const withHeroAt = (s: TournamentSettings, pos: number): TournamentSettings => {
  for (let seat = 1; seat <= s.tableSize; seat++) {
    const t = { ...s, heroSeat: seat };
    if (settingsHeroPosition(t, s.tableSize) === pos) return t;
  }
  throw new Error('no seat');
};

describe('B-81 importDefaults', () => {
  const base = withHeroAt(defaultSettings(), 5); // 8-max BTN

  it('early stage, avg 80bb: preflop 60, nash 20, deep note', () => {
    const d = importDefaults({ ...base, stage: 'early', avgStackBb: 80 });
    expect(d.preflop).toMatchObject({ stackBb: 60, kind: 'rfi', action: '' });
    expect(d.nash).toMatchObject({ kind: 'push', opener: 5, stack: 20 });
    expect(d.notes).toEqual({ short: false, deep: true });
  });
  it('bubble, avg 28bb: preflop 30', () => {
    expect(importDefaults({ ...base, stage: 'bubble', avgStackBb: 28 }).preflop.stackBb).toBe(30);
  });
  it('stacks with the hero at 12bb: preflop 15, short note, nash 12', () => {
    const s = { ...base, avgStackBb: 40, stacks: Array.from({ length: 8 }, (_, i) => (i === base.heroSeat - 1 ? 12 : 40)) };
    expect(heroStackBb(s)).toBe(12);
    const d = importDefaults(s);
    expect(d.preflop.stackBb).toBe(15);
    expect(d.notes.short).toBe(true);
    expect(d.nash.stack).toBe(12);
  });
  it('BB hero: preflop vsRaise BB vs BTN, nash call BB vs SB', () => {
    const d = importDefaults(withHeroAt(defaultSettings(), 7));
    expect(d.preflop).toMatchObject({ kind: 'vsRaise', heroFromBb: 0, openerFromBb: 2 });
    expect(preflopNode(8, d.preflop, 7)).toEqual({ kind: 'vsRaise', hero: 7, opener: 5 });
    expect(d.nash).toMatchObject({ kind: 'call', opener: 6, caller: 7 });
  });
  it('UTG hero on the call chart: BB (vs the SB)', () => {
    expect(nashSeats(8, 'call', 0)).toEqual({ opener: 6, caller: 7 });
    expect(nashSeats(8, 'push', 7)).toMatchObject({ opener: 6 });
  });
  it('the preflop node labels are shared with Preflop Study', () => {
    expect(PF_NODE_LABELS.map(([, l]) => l)).toEqual(['Open (RFI)', 'Gặp open raise', 'Gặp open shove']);
  });
});

describe('B-81 captions and names', () => {
  const labels = ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
  it('preflop caption, with a grid note', () => {
    const r = { node: { kind: 'rfi' as const, hero: 5, opener: 5 }, labels, stackBb: 25, openSize: 2.2 };
    expect(preflopCaption(r, 'Open (Raise + All-in)', 'grid')).toBe('BTN open (RFI) — 25bb — chipEV · Open (Raise + All-in) · Dữ liệu tính sẵn');
    expect(preflopCaption(r, 'Raise', 'solve', 'fetch')).toBe('BTN open (RFI) — 25bb — chipEV · Raise · Giải trực tiếp · Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp.');
  });
  it('rare / narrow facing-node lines', () => {
    const base = { node: { kind: 'vsJam' as const, hero: 7, opener: 0 }, labels, stackBb: 60, openerFreq: 0.0004 };
    expect(preflopImportNote({ ...base, rare: true, narrow: false })).toBe('UTG gần như không shove ở 60bb (< 0.1% tay) — range này hiếm khi dùng tới.');
    expect(preflopImportNote({ ...base, node: { ...base.node, kind: 'vsRaise' }, rare: true, narrow: false })).toMatch(/^UTG gần như không open raise ở 60bb/);
    expect(preflopImportNote({ ...base, openerFreq: 0.012, rare: false, narrow: true })).toBe('Range của UTG rất hẹp (1.2% tay).');
    expect(preflopImportNote({ ...base, rare: false, narrow: false })).toBeNull();
  });
  it('Nash captions', () => {
    const setup = { n: 9, ante: { type: 'bb' as const, amount: 1 } };
    expect(nashCaption(setup, { kind: 'push', opener: 0, caller: 8, stack: 10 })).toBe('Nash chart 9-max · BB ante 1bb — UTG shove khi được fold tới — 10bb — chipEV');
    expect(nashCaption(setup, { kind: 'call', opener: 7, caller: 8, stack: 12.5 })).toBe('Nash chart 9-max · BB ante 1bb — BB call vs SB shove — 12.5bb — chipEV');
    // QA B-81 P-5: players between the shover and the caller folded, as the chart title says.
    expect(nashCaption(setup, { kind: 'call', opener: 0, caller: 8, stack: 10 })).toBe('Nash chart 9-max · BB ante 1bb — BB call vs UTG shove (người giữa đã fold) — 10bb — chipEV');
  });
  it('save names (with the table size; QA B-81 P-1 / P-4)', () => {
    const pf = (kind: 'rfi' | 'vsRaise' | 'vsJam', hero: number, opener: number, picks: PfAction[], stackBb = 25) =>
      importName({ source: 'preflop', n: 8, node: { kind, hero, opener }, stackBb, picks });
    expect(pf('rfi', 5, 5, ['raise', 'allin'])).toBe('8-max BTN open 25bb');
    expect(pf('rfi', 5, 5, ['allin'])).toBe('8-max BTN open shove 25bb');
    expect(pf('vsRaise', 7, 5, ['call', 'raise', 'allin'])).toBe('8-max BB defend vs BTN open 25bb');
    expect(pf('vsRaise', 7, 5, ['call'])).toBe('8-max BB call vs BTN open 25bb');
    expect(pf('vsRaise', 7, 5, ['raise'])).toBe('8-max BB 3-bet vs BTN open 25bb');
    expect(pf('vsRaise', 5, 4, ['raise', 'allin'])).toBe('8-max BTN 3-bet/shove vs CO open 25bb'); // non-BB "Defend" (no flat in the model)
    expect(pf('vsRaise', 6, 5, ['allin'], 15)).toBe('8-max SB shove vs BTN open 15bb');
    expect(pf('vsJam', 7, 6, ['call'])).toBe('8-max BB call vs SB shove 25bb');
    expect(importName({ source: 'nash', n: 8, choice: { kind: 'push', opener: 5, caller: 7, stack: 12 } })).toBe('8-max BTN open shove 12bb (Nash)');
    expect(importName({ source: 'nash', n: 8, choice: { kind: 'call', opener: 6, caller: 7, stack: 10 } })).toBe('8-max BB call vs SB shove 10bb (Nash)');
    expect(importName({ source: 'nash', n: 2, choice: { kind: 'call', opener: 0, caller: 1, stack: 10 } })).toBe('HU BB call vs SB shove 10bb (Nash)');
  });
});

describe('B-81 import store flow', () => {
  const result = (name = 'BTN open 25bb') => { const range = emptyRange(); range[0] = 1; range[1] = 0.5; return { range, caption: 'cap', note: null, name }; };
  const painted = () => { const r = emptyRange(); r[idx('72o')] = 1; return r; };
  beforeEach(() => {
    rangesWork.set({ ...emptyWork(), owner: null });
    importWork.set({ pending: null, loaded: null, running: null, error: '', status: '' });
  });

  it('an empty grid gets the result directly, and the status names it', () => {
    const r = result();
    deliverImport(r);
    expect(rangesWork.get().range).toBe(r.range);
    expect(loadedImport()?.caption).toBe('cap');
    expect(importStatus(importWork.get(), rangesWork.get(), 'preflop')).toMatch(/^Đã nạp BTN open 25bb \([\d.]+% combos\)$/);
    expect(rangesWork.get().name).toBe(''); // signed out: no name suggestion
  });

  it('a non-empty grid goes to pending; confirm applies it, keep discards it', () => {
    const mine = painted();
    rangesWork.set({ range: mine });
    deliverImport(result());
    expect(rangesWork.get().range).toBe(mine);
    expect(currentPending()?.name).toBe('BTN open 25bb');
    keepCurrentRange();
    expect(currentPending()).toBeNull();
    expect(rangesWork.get().range).toBe(mine);
    const r = result();
    deliverImport(r);
    confirmImport();
    expect(rangesWork.get().range).toEqual(r.range);
    expect(currentPending()).toBeNull();
    expect(loadedImport()).not.toBeNull();
  });

  it('signed in with an empty name: the import suggests its name; a typed name stays', () => {
    claimRangesWork('user-a');
    deliverImport(result());
    expect(rangesWork.get().name).toBe('BTN open 25bb');
    rangesWork.set({ range: emptyRange(), name: 'mine' });
    deliverImport(result('BB defend vs BTN 25bb'));
    expect(rangesWork.get().name).toBe('mine');
  });

  it('pending is dropped on an owner change, and when a new import starts', () => {
    claimRangesWork('user-a');
    rangesWork.set({ range: painted() });
    deliverImport(result());
    claimRangesWork('user-b');
    expect(currentPending()).toBeNull();
    expect(importWork.get().pending).toBeNull();
    rangesWork.set({ range: painted() });
    deliverImport(result());
    expect(currentPending()).not.toBeNull();
    beginImport('nash', false);
    expect(importWork.get().pending).toBeNull();
  });

  it('the caption hides after a paint', () => {
    deliverImport(result());
    expect(loadedImport()).not.toBeNull();
    const n = [...rangesWork.get().range];
    n[idx('72o')] = 1;
    rangesWork.set({ range: n });
    expect(loadedImport()).toBeNull();
  });

  it('a cancelled import drops its result; a worker error names "Nạp vào lưới"', () => {
    const t = beginImport('preflop', true);
    cancelImport();
    finishImport(t, { result: result() });
    expect(rangesWork.get().range).toEqual(emptyRange());
    expect(importWork.get().running).toBeNull();
    const t2 = beginImport('preflop', true);
    finishImport(t2, { error: 'boom' });
    expect(importWork.get().error).toBe('Lỗi khi giải: boom. Bấm "Nạp vào lưới".');
  });
});
