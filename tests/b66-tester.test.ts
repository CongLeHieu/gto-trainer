// B-66 QA (tester): edge cases not covered by tests/b66.test.ts — the sign-in merge (startSync with a fake Supabase
// client), readPrefs boundaries, glossary completeness / self-search, and the tab intro copy limits.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { updateUser } = vi.hoisted(() => ({ updateUser: vi.fn(async (_a: unknown) => ({ error: null as unknown })) }));
vi.mock('../src/lib/db', () => ({ supabaseConfigured: true, loadedSupabase: () => ({ auth: { updateUser } }) }));

import { startSync } from '../src/components/beginnerSync';
import { glossaryDialog, isGlossaryOpen, termStore } from '../src/components/beginner';
import { BeginnerPrefs, defaultOn, INTRO_TABS, MAX_PREFS_BYTES, mergePrefs, META_KEY, readPrefs, serializePrefs } from '../src/lib/beginner';
import { fold, GLOSSARY, searchGlossary } from '../src/lib/glossary';

const ROOT = join(__dirname, '..');
const userWith = (meta: unknown) => ({ id: 'u1', user_metadata: meta === undefined ? {} : { [META_KEY]: meta, other: 'kept' } }) as never;

describe('B-66 startSync (sign-in merge, fake updateUser)', () => {
  afterEach(() => { vi.useRealTimers(); updateUser.mockClear(); });

  it('no account copy: the device prefs are saved and written to the account once, after the debounce', async () => {
    vi.useFakeTimers();
    const saved: BeginnerPrefs[] = [];
    startSync(userWith(undefined), { on: true, seen: ['trainer'], chosen: true }, (p) => saved.push(p));
    expect(saved).toEqual([{ on: true, seen: ['trainer'], chosen: true }]);
    await vi.advanceTimersByTimeAsync(999);
    expect(updateUser).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(updateUser).toHaveBeenCalledTimes(1);
    // Only our key is sent (GoTrue merges top-level metadata keys, so other keys are kept server-side).
    expect(updateUser).toHaveBeenLastCalledWith({ data: { [META_KEY]: { on: true, seen: ['trainer'] } } });
  });

  it('a device default `on` (not chosen) is never written to the account as a choice (QA B-66 R-5)', async () => {
    vi.useFakeTimers();
    startSync(userWith(undefined), { on: true, seen: ['trainer'] }, () => {});
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenLastCalledWith({ data: { [META_KEY]: { seen: ['trainer'] } } });
    // The laptop of a returning user (default off) then signs in: its own default is kept, not the phone's.
    const saved: BeginnerPrefs[] = [];
    startSync(userWith({ seen: ['trainer'] }), { on: false, seen: [] }, (p) => saved.push(p));
    expect(saved[0].on).toBe(false);
  });

  it('sign-in on a new device: the account copy wins and is not written back', async () => {
    vi.useFakeTimers();
    const saved: BeginnerPrefs[] = [];
    const device = mergePrefs(null, null, defaultOn([])); // fresh device: on (default), nothing seen
    startSync(userWith({ on: false, seen: ['study'] }), device, (p) => saved.push(p));
    expect(saved).toEqual([{ on: false, seen: ['study'], chosen: true }]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('junk account metadata is ignored (treated as no copy) and overwritten with valid prefs', async () => {
    vi.useFakeTimers();
    const saved: BeginnerPrefs[] = [];
    startSync(userWith({ on: 'yes', seen: ['<img src=x>'] }), { on: false, seen: [], chosen: true }, (p) => saved.push(p));
    expect(saved).toEqual([{ on: false, seen: [], chosen: true }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenCalledTimes(1);
    expect(updateUser).toHaveBeenLastCalledWith({ data: { [META_KEY]: { on: false, seen: [] } } });
  });

  it('partial account copy (seen only): device `on` kept, seen = union in tab order, written back', async () => {
    vi.useFakeTimers();
    const saved: BeginnerPrefs[] = [];
    startSync(userWith({ seen: ['icm'] }), { on: true, seen: ['trainer'] }, (p) => saved.push(p));
    expect(saved).toEqual([{ on: true, seen: ['trainer', 'icm'] }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenCalledTimes(1);
  });

  it('account copy equal to the merged prefs (any tab order): nothing is written', async () => {
    vi.useFakeTimers();
    startSync(userWith({ on: true, seen: ['icm', 'trainer'] }), { on: true, seen: ['trainer'] }, () => {});
    await vi.advanceTimersByTimeAsync(3000);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('a later change is written by the returned push; cancel (sign-out) drops a pending write', async () => {
    vi.useFakeTimers();
    const s = startSync(userWith({ on: true, seen: [] }), { on: true, seen: [] }, () => {});
    s.push({ on: false, seen: [], chosen: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenCalledTimes(1);
    s.push({ on: true, seen: [], chosen: true });
    s.cancel();
    await vi.advanceTimersByTimeAsync(3000);
    expect(updateUser).toHaveBeenCalledTimes(1);
  });

  it('updateUser throwing synchronously is swallowed (device copy holds)', async () => {
    vi.useFakeTimers();
    updateUser.mockImplementationOnce(() => { throw new Error('no session'); });
    const s = startSync(userWith(undefined), { on: true, seen: [] }, () => {});
    await expect(vi.advanceTimersByTimeAsync(1000)).resolves.not.toThrow();
    s.push({ on: true, seen: [] }); // retried by the next push (last copy reset on failure)
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenCalledTimes(2);
  });
});

describe('B-66 startSync: unsynced device changes are not undone (QA B-66 R-2, reviewer repro)', () => {
  afterEach(() => { vi.useRealTimers(); updateUser.mockClear(); });
  const user = { id: 'u1', user_metadata: { [META_KEY]: { on: true, seen: [] } } } as never;
  // components/beginner.ts save(): a user change is stored pending, then pushed.
  const change = (p: BeginnerPrefs): BeginnerPrefs => ({ ...p, pending: true });

  it('toggled off, page closed < 1 s later (sign-out / reload cancel the timer): the next load keeps it off and writes it', async () => {
    vi.useFakeTimers();
    let device: BeginnerPrefs = { on: true, seen: [] };
    const save = (p: BeginnerPrefs) => { device = p; };
    const s1 = startSync(user, device, save);
    device = change({ on: false, seen: ['trainer'], chosen: true });
    s1.push(device);
    await vi.advanceTimersByTimeAsync(400);
    s1.cancel();
    expect(updateUser).not.toHaveBeenCalled();
    // Load 2: the stored session still carries the old metadata (on: true).
    startSync(user, device, save);
    expect(device.on).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenLastCalledWith({ data: { [META_KEY]: { on: false, seen: ['trainer'] } } });
  });

  it('write failed (offline): the change stays pending and wins at the next load', async () => {
    vi.useFakeTimers();
    updateUser.mockResolvedValueOnce({ error: new Error('offline') });
    let device: BeginnerPrefs = { on: true, seen: [] };
    const save = (p: BeginnerPrefs) => { device = p; };
    const synced = vi.fn();
    const s1 = startSync(user, device, save, synced);
    synced.mockClear();
    device = change({ on: false, seen: [], chosen: true });
    s1.push(device);
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenCalledTimes(1);
    expect(synced).not.toHaveBeenCalled(); // not confirmed: the device keeps `pending`
    startSync(user, device, save);
    expect(device.on).toBe(false);
  });

  it('a written change is confirmed (synced), so the device drops `pending`; flush() writes without the debounce', async () => {
    vi.useFakeTimers();
    const synced = vi.fn();
    const s = startSync(user, { on: true, seen: [] }, () => {}, synced);
    const p = change({ on: false, seen: [], chosen: true });
    s.push(p);
    s.flush(); // pagehide / visibilitychange hidden / sign-out
    expect(updateUser).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(synced).toHaveBeenLastCalledWith(p);
  });

  it('a pending device copy equal to the account is confirmed at sign-in without a write', async () => {
    vi.useFakeTimers();
    const synced = vi.fn();
    startSync(user, change({ on: true, seen: [], chosen: true }), () => {}, synced);
    expect(synced).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(updateUser).not.toHaveBeenCalled();
  });
});

describe('B-66 glossary-open store (drill clock pause, QA B-66 R-1 / T-2)', () => {
  it('is true while the dialog or a term popover is open', () => {
    expect(isGlossaryOpen()).toBe(false);
    glossaryDialog.set({ open: true });
    expect(isGlossaryOpen()).toBe(true);
    glossaryDialog.set({ open: false });
    termStore.set({ open: { key: 'k', id: 'accuracy', trigger: {} as HTMLElement, label: 'Accuracy' } });
    expect(isGlossaryOpen()).toBe(true);
    termStore.set({ open: null });
    expect(isGlossaryOpen()).toBe(false);
  });
});

describe('B-66 readPrefs boundaries', () => {
  it('JSON string length limit: 4 × MAX_PREFS_BYTES accepted, one more rejected', () => {
    const base = '{"on":true,"seen":[]';
    const pad = (n: number) => `${base},"x":"${'a'.repeat(n - base.length - 8)}"}`;
    expect(pad(4 * MAX_PREFS_BYTES).length).toBe(4 * MAX_PREFS_BYTES);
    expect(readPrefs(pad(4 * MAX_PREFS_BYTES))).toEqual({ on: true, seen: [] });
    expect(readPrefs(pad(4 * MAX_PREFS_BYTES + 1))).toBeNull();
  });

  it('a "__proto__" key in stored JSON does not change the result', () => {
    expect(readPrefs('{"__proto__":{"on":false},"on":true}')).toEqual({ on: true });
    expect(readPrefs('{"__proto__":{"on":true}}')).toBeNull();
  });

  it('all six tabs in any order are accepted; serialization is canonical and stays under budget', () => {
    const rev = [...INTRO_TABS].reverse();
    expect(readPrefs({ on: false, seen: rev })).toEqual({ on: false, seen: rev });
    expect(serializePrefs({ on: false, seen: rev })).toBe(serializePrefs({ on: false, seen: [...INTRO_TABS] }));
    expect(new TextEncoder().encode(serializePrefs({ on: false, seen: rev })).length).toBeLessThanOrEqual(MAX_PREFS_BYTES);
  });
});

describe('B-66 glossary completeness and search', () => {
  it('every GlossaryId in the type union has exactly one entry', () => {
    const src = readFileSync(join(ROOT, 'src/lib/glossary.ts'), 'utf8');
    const union = src.match(/export type GlossaryId =([\s\S]*?);/)![1];
    const ids = [...union.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort();
    expect(GLOSSARY.map((x) => x.id).sort()).toEqual(ids);
  });

  it('each entry is found by its own term, with and without diacritics, and by each alias', () => {
    for (const x of GLOSSARY) {
      expect(searchGlossary(x.term).map((h) => h.id), x.term).toContain(x.id);
      expect(searchGlossary(fold(x.term)).map((h) => h.id), fold(x.term)).toContain(x.id);
      expect(searchGlossary(x.term.toUpperCase()).map((h) => h.id), x.term.toUpperCase()).toContain(x.id);
      for (const a of x.aliases) expect(searchGlossary(a).map((h) => h.id), a).toContain(x.id);
    }
  });

  it('a whitespace-only query returns everything; leading / inner spaces are normalized', () => {
    expect(searchGlossary('   ').length).toBe(GLOSSARY.length);
    expect(searchGlossary('  bubble    factor ').map((x) => x.id)).toContain('bubble-factor');
    expect(searchGlossary('Đ').length).toBe(searchGlossary('d').length);
  });
});

describe('B-66 tab intro copy (TabIntro.tsx)', () => {
  const src = readFileSync(join(ROOT, 'src/components/TabIntro.tsx'), 'utf8');
  const intros = Object.fromEntries([...src.matchAll(/^ {2}([a-z]+): <>(.*)<\/>,$/gm)].map((m) => [m[1], m[2].split(/<[^>]*>/).join('')]));

  it('one intro per tab', () => {
    expect(Object.keys(intros).sort()).toEqual([...INTRO_TABS].sort());
  });

  it.each([...INTRO_TABS])('%s: ≤ 220 characters, no "xấp xỉ", never "GTO"', (t) => {
    const s = intros[t];
    expect([...s].length).toBeLessThanOrEqual(220);
    expect(s).not.toMatch(/xấp xỉ/);
    expect(s).not.toMatch(/GTO/);
  });
});
