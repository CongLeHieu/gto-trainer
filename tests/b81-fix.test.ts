// B-81 fix round (qa/reports/B-81): regression tests for the reviewer (R-2..R-7), tester (T-2..T-4) and poker-critic
// (P-1..P-6) findings. The R-2..R-5 cases were qa/scripts/b81-reviewer-repro.test.ts (which asserted the old behaviour).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shippedChart } from './helpers';
import {
  beginImport, cancelImport, confirmImport, currentPending, deliverImport, dropIfSettingsChanged, finishImport, importStatus, importWork, loadedImport,
  settleEmptyPending,
} from '../src/components/RangeImport';
import { claimRangesWork, emptyWork, rangesWork } from '../src/components/RangesTab';
import { emptyRange, HAND_CLASSES } from '../src/lib/hands';
import { CHART_GRID } from '../src/lib/nashChart';
import { PreflopGame } from '../src/lib/preflop';
import { PF_SB_LIMP_NOTICE } from '../src/lib/preflopStudy';
import {
  effectiveStackBb, importDefaults, importSettingsKey, nashEdgeNote, noFlatNote, optionIndex, preflopCaption, preflopImportActions,
} from '../src/lib/rangeImport';
import { defaultSettings, TournamentSettings } from '../src/lib/tournament';

const shown = vi.hoisted(() => ({ settings: null as unknown }));
vi.mock('../src/components/TournamentSettings', async (original) => ({ ...await original<object>(), currentSettings: () => shown.settings }));

const res = (name: string) => { const r = emptyRange(); r[0] = 1; return { range: r, caption: 'cap', note: null, name }; };
const painted = () => { const r = emptyRange(); r[5] = 1; return r; };
const status = (source: 'preflop' | 'nash' = 'preflop') => importStatus(importWork.get(), rangesWork.get(), source);

beforeEach(() => {
  shown.settings = null;
  cancelImport();
  rangesWork.set({ ...emptyWork(), owner: null });
  importWork.set({ pending: null, loaded: null, running: null, error: '', status: '', suggested: '', owner: null, settingsKey: '' });
});

describe('B-81 fix: import store', () => {
  it('R-2: the status "Đã nạp" goes with the caption when the grid changes', () => {
    deliverImport(res('8-max BTN open 25bb'));
    expect(status()).toMatch(/^Đã nạp 8-max BTN open 25bb \([\d.]+% combos\)$/);
    rangesWork.set({ range: emptyRange() }); // Xoá lưới
    expect(loadedImport()).toBeNull();
    expect(status()).toBe('');
  });

  it('R-3: work wiped by a sign-out: no caption and no "Đã nạp" status for the lost import', () => {
    claimRangesWork('user-a');
    deliverImport(res('8-max BTN open 25bb'));
    claimRangesWork(null);
    expect(rangesWork.get().range.every((x) => x === 0)).toBe(true);
    expect(loadedImport()).toBeNull();
    expect(status()).toBe('');
  });

  it('R-3: an import started by one account is not delivered into another account\'s work', () => {
    claimRangesWork('user-a');
    const t = beginImport('nash', false);
    claimRangesWork('user-b');
    finishImport(t, { result: res('8-max BTN open 25bb') });
    expect(rangesWork.get().range.every((x) => x === 0)).toBe(true);
    expect(importWork.get().pending).toBeNull();
  });

  it('R-4: signing in keeps the pending import (the work is kept too); another account drops it', () => {
    rangesWork.set({ range: painted() });
    deliverImport(res('8-max BTN open 25bb'));
    claimRangesWork('user-a');
    expect(rangesWork.get().range[5]).toBe(1);
    expect(currentPending()?.name).toBe('8-max BTN open 25bb');
    confirmImport();
    expect(rangesWork.get().range[0]).toBe(1);

    rangesWork.set({ range: painted() });
    deliverImport(res('x'));
    claimRangesWork('user-b');
    expect(currentPending()).toBeNull();
  });

  it('R-5: the suggested name follows later imports until the user edits it', () => {
    claimRangesWork('user-a');
    deliverImport(res('8-max BTN open 25bb'));
    expect(rangesWork.get().name).toBe('8-max BTN open 25bb');
    rangesWork.set({ range: emptyRange() });
    deliverImport(res('8-max BB defend vs BTN open 25bb'));
    expect(rangesWork.get().name).toBe('8-max BB defend vs BTN open 25bb');
    rangesWork.set({ range: emptyRange(), name: 'của tôi' });
    deliverImport(res('8-max CO open 25bb'));
    expect(rangesWork.get().name).toBe('của tôi');
  });

  it('R-6: a preflop import waiting behind a cancelled solve says so until it starts', () => {
    beginImport('preflop', true);
    expect(status()).toBe('Đang chờ lời giải trước…');
    importWork.set({ running: { ...importWork.get().running!, started: true } });
    expect(status()).toBe('Đang tải dữ liệu tính sẵn…');
  });

  it('T-4: the other form names the import that is running instead of its progress', () => {
    beginImport('preflop', false);
    importWork.set({ running: { ...importWork.get().running!, started: true, progress: [40, 2000] } });
    expect(status('preflop')).toBe('Đang giải… 40/2000 vòng lặp');
    expect(status('nash')).toBe('Đang nạp range từ Preflop 15–60bb…');
  });

  it('B-81a: a result for old settings is dropped even while the Ranges tab is closed (no effect watches them)', () => {
    const old = defaultSettings();
    shown.settings = old;
    const same = beginImport('preflop', false, importSettingsKey(old));
    finishImport(same, { result: res('same settings') });
    expect(loadedImport()?.name).toBe('same settings');

    rangesWork.set({ range: emptyRange() });
    const t = beginImport('preflop', false, importSettingsKey(old));
    shown.settings = { ...old, tableSize: 6 };
    finishImport(t, { result: res('old settings') });
    expect(rangesWork.get().range[0]).toBe(0);
    expect(currentPending()).toBeNull();
    expect(importWork.get().running).toBeNull();
    expect(status()).toMatch(/^Thiết lập giải đã đổi/);
  });

  it('R-1: a pending result is announced in the status line', () => {
    rangesWork.set({ range: painted() });
    deliverImport(res('8-max BTN open 25bb'));
    expect(status()).toMatch(/^Có range mới chờ xác nhận/);
  });

  it('T-2: a settings change drops a pending or running import, with a note', () => {
    rangesWork.set({ range: painted() });
    const t = beginImport('nash', false, 'k1');
    finishImport(t, { result: res('8-max HJ open 15bb') });
    expect(currentPending()).not.toBeNull();
    dropIfSettingsChanged('k1');
    expect(currentPending()).not.toBeNull(); // same settings: kept
    dropIfSettingsChanged('k2');
    expect(currentPending()).toBeNull();
    expect(status()).toMatch(/^Thiết lập giải đã đổi/);

    const t2 = beginImport('preflop', false, 'k2');
    dropIfSettingsChanged('k3');
    expect(importWork.get().running).toBeNull();
    finishImport(t2, { result: res('late') }); // the old result never lands
    expect(currentPending()).toBeNull();
    expect(rangesWork.get().range[0]).toBe(0);
  });

  it('T-2: the settings key follows the import-relevant settings only', () => {
    const s = defaultSettings();
    const k = importSettingsKey(s);
    expect(importSettingsKey({ ...s, stage: 'bubble' } as typeof s)).toBe(k);
    expect(importSettingsKey({ ...s, tableSize: 6 })).not.toBe(k);
    expect(importSettingsKey({ ...s, ante: { type: 'none', amount: 0 } })).not.toBe(k);
    expect(importSettingsKey({ ...s, open: { ...s.open, openBb: 2.3 } })).not.toBe(k);
  });

  it('T-3: the grid emptied while the confirmation is open: the import is applied', () => {
    rangesWork.set({ range: painted() });
    deliverImport(res('8-max BTN open 25bb'));
    expect(settleEmptyPending()).toBe(false); // grid still painted
    rangesWork.set({ range: emptyRange() });
    expect(settleEmptyPending()).toBe(true);
    expect(currentPending()).toBeNull();
    expect(loadedImport()?.name).toBe('8-max BTN open 25bb');
  });

  it('progress of a cancelled import does not mark the new one as running (token guard)', () => {
    beginImport('preflop', false);
    cancelImport();
    expect(importWork.get().running).toBeNull();
    expect(status()).toBe('');
  });

  it('a Nash error (missing row) names the button', () => {
    const t = beginImport('nash', false);
    finishImport(t, { error: 'Chart không có vị trí này' });
    expect(importWork.get().error).toContain('"Nạp vào lưới"');
  });
});

const game = (n: number, stackBb: number): PreflopGame => ({ n, stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2.2 });

describe('B-81 fix: options and texts', () => {
  it('R-7: options carry stable keys; a gone key falls back to the first option', () => {
    const deep = preflopImportActions(game(8, 40), { kind: 'vsRaise', hero: 7, opener: 5 });
    expect(deep.map((o) => o.key)).toEqual(['defend', 'call', 'raise', 'allin']);
    expect(optionIndex(deep, 'raise')).toBe(2);
    const shallow = preflopImportActions(game(8, 15), { kind: 'vsRaise', hero: 7, opener: 5 });
    expect(shallow.some((o) => o.key === 'raise')).toBe(false);
    expect(optionIndex(shallow, 'raise')).toBe(0); // "3-bet" gone: Defend, never silently "All-in"
    expect(optionIndex(shallow, 'allin')).toBe(shallow.findIndex((o) => o.key === 'allin'));
    expect(optionIndex(shallow, '')).toBe(0);
  });

  it('P-1: a non-BB hero facing a raise gets the no-flat note; the BB does not', () => {
    const g = game(8, 25);
    const btn = { kind: 'vsRaise' as const, hero: 5, opener: 4 };
    expect(noFlatNote(8, btn, preflopImportActions(g, btn)[0])).toBe('Mô hình chỉ cho BB call (flat): với BTN, Defend = 3-bet + All-in.');
    const sb15 = { kind: 'vsRaise' as const, hero: 6, opener: 5 };
    expect(noFlatNote(8, sb15, preflopImportActions(game(8, 15), sb15)[0])).toBe('Mô hình chỉ cho BB call (flat): với SB, Defend = All-in.');
    const bb = { kind: 'vsRaise' as const, hero: 7, opener: 5 };
    expect(noFlatNote(8, bb, preflopImportActions(g, bb)[0])).toBeNull();
    expect(noFlatNote(8, { kind: 'rfi', hero: 5, opener: 5 }, preflopImportActions(g, { kind: 'rfi', hero: 5, opener: 5 })[0])).toBeNull();
  });

  it('P-2: the SB RFI caption states its open size; the SB-limp notice is shared', () => {
    const labels = ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
    expect(preflopCaption({ node: { kind: 'rfi', hero: 6, opener: 6 }, labels, stackBb: 25, openSize: 3 }, 'Open (Raise + All-in)', 'grid'))
      .toBe('SB open 3bb (RFI) — 25bb — chipEV · Open (Raise + All-in) · Dữ liệu tính sẵn');
    expect(preflopCaption({ node: { kind: 'rfi', hero: 5, opener: 5 }, labels, stackBb: 25, openSize: 2 }, 'Raise', 'grid')).toMatch(/^BTN open \(RFI\)/);
    expect(PF_SB_LIMP_NOTICE).toBe('SB chỉ raise trong đợt này (limp sẽ có sau).');
  });

  it('P-3: the default stack is the effective stack (capped by the largest other stack)', () => {
    const s: TournamentSettings = { ...defaultSettings(), tableSize: 8, heroSeat: 1, avgStackBb: 40, stacks: [60, 12, 15, 14, 18, 20, 16, 13] };
    expect(effectiveStackBb(s)).toBe(20);
    const d = importDefaults(s);
    expect(d.preflop.stackBb).toBe(20);
    expect(d.nash.stack).toBe(20);
    expect(d.notes.deep).toBe(false);
    expect(effectiveStackBb({ ...s, heroSeat: 2 })).toBe(12); // the short stack is covered
    expect(effectiveStackBb({ ...s, stacks: undefined })).toBe(40);
    expect(effectiveStackBb({ ...s, stacks: [60, 0, NaN] })).toBe(60); // no valid other stack: the hero's own
  });

  it('P-6: Nash hands in only through an island are listed (capped)', () => {
    const row = shippedChart('9|bb|1').push[0];
    const h = Number(Object.keys(row.islands).find((c) => row.islands[+c][0][0] - row.values[+c] >= 1));
    const at = row.islands[h][0][0];
    expect(CHART_GRID).toContain(at);
    const note = nashEdgeNote(row, at)!;
    expect(note).toMatch(/^Gần ngưỡng \/ không đơn điệu ở [\d.]+bb: /);
    expect(note).toContain(HAND_CLASSES[h].label);
    const capped = nashEdgeNote(row, at, 0)!;
    expect(capped).toMatch(/… \(\+\d+\)/);
    const none = { values: Array(169).fill(20), mixed: [], islands: {} };
    expect(nashEdgeNote(none, 10)).toBeNull();
  });
});
