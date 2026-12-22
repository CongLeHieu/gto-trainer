// B-66 beginner mode: glossary data and search, <Term> usage in the sources, beginner prefs and the account sync.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GLOSSARY, GLOSSARY_GROUPS, glossaryEntry, searchGlossary } from '../src/lib/glossary';
import {
  accountSync, BEGINNER_KEY, BeginnerPrefs, defaultOn, INTRO_TABS, MAX_PREFS_BYTES, mergePrefs, readPrefs, serializePrefs,
} from '../src/lib/beginner';
import { GRADE_LIMITS } from '../src/lib/drill';

const ROOT = join(__dirname, '..');
const sentences = (s: string) => s.split(/[.!?](?:\s|$)/).filter((x) => x.trim()).length;

describe('B-66 glossary', () => {
  it('ids and terms are unique; groups in order', () => {
    expect(new Set(GLOSSARY.map((x) => x.id)).size).toBe(GLOSSARY.length);
    expect(new Set(GLOSSARY.map((x) => x.term.toLowerCase())).size).toBe(GLOSSARY.length);
    const order = GLOSSARY.map((x) => GLOSSARY_GROUPS.indexOf(x.group));
    expect(order.every((g, i) => g >= 0 && (i === 0 || g >= order[i - 1]))).toBe(true);
  });

  it('has the ten B-66 terms', () => {
    for (const id of ['accuracy', 'grades', 'bb-equiv', 'pool', 'bubble-factor', 'exploitability', 'node', 'cover', 'fgs', 'malmuth-harville'] as const)
      expect(glossaryEntry(id)?.def).toBeTruthy();
  });

  it.each(GLOSSARY.map((x) => [x.id, x] as const))('%s: short, ≤ 2 sentences, honest copy', (id, x) => {
    expect(x.def.length).toBeGreaterThan(0);
    expect(x.def.length).toBeLessThanOrEqual(280);
    if (id !== 'grades') expect(sentences(x.def)).toBeLessThanOrEqual(2);
    for (const bad of ['GTO chính xác', 'exact', 'Facing shove', 'Call vs shove', 'Gặp open all-in', 'tất tay', '8–9 người', 'xấp xỉ'])
      expect(`${x.term} ${x.def}`).not.toContain(bad);
  });

  it('grades quotes the GRADE_LIMITS thresholds', () => {
    const d = glossaryEntry('grades').def;
    expect(d).toContain(`dưới ${GRADE_LIMITS.correct}bb`);
    expect(d).toContain(`dưới ${GRADE_LIMITS.inaccuracy}bb`);
    expect(d).toContain(`dưới ${GRADE_LIMITS.mistake}bb`);
    for (const g of ['Best', 'Correct', 'Inaccuracy', 'Mistake', 'Blunder']) expect(d).toContain(g);
  });

  it('risk premium example matches BF / (1 + BF)', () => {
    const d = glossaryEntry('risk-premium').def;
    const [, bf, need, prem] = d.match(/bubble factor ([\d.]+) → cần (\d+)% equity, tức risk premium (\d+)%/)!.map(Number);
    expect(Math.round((100 * bf) / (1 + bf))).toBe(need);
    expect(need - 50).toBe(prem);
    expect(glossaryEntry('bubble-factor').def).toContain(`Bubble factor ${bf}`);
  });

  it('search is diacritics- and case-insensitive', () => {
    const ids = (q: string) => searchGlossary(q).map((x) => x.id);
    expect(ids('bubble')).toEqual(expect.arrayContaining(['bubble', 'bubble-factor', 'risk-premium']));
    expect(ids('BUBBLE')).toEqual(ids('bubble'));
    const apLuc = GLOSSARY.filter((x) => x.def.includes('áp lực')).map((x) => x.id);
    expect(apLuc.length).toBeGreaterThan(0);
    expect(ids('ap luc')).toEqual(expect.arrayContaining(apLuc));
    expect(ids('dead money')).toContain('risk-premium');
    expect(ids('Đơn giản hoá')).toEqual(ids('don gian hoa'));
    expect(ids('zzz-no-match')).toEqual([]);
  });

  it('an empty query returns every entry in group order', () => {
    expect(searchGlossary('')).toEqual([...GLOSSARY]);
    expect(searchGlossary('   ')).toEqual([...GLOSSARY]);
  });
});

describe('B-66 <Term> usage in the sources', () => {
  const files = [...readdirSync(join(ROOT, 'src/components')).filter((f) => f.endsWith('.tsx')).map((f) => join(ROOT, 'src/components', f)), join(ROOT, 'src/App.tsx')];
  const src = files.map((f) => [f, readFileSync(f, 'utf8')] as const);
  const ids = new Set(GLOSSARY.map((x) => x.id));

  it('every <Term id> names a glossary entry', () => {
    const used = src.flatMap(([, s]) => [...s.matchAll(/<Term id="([^"]+)"/g)].map((m) => m[1]));
    expect(used.length).toBeGreaterThan(20);
    expect(used.filter((id) => !ids.has(id as never))).toEqual([]);
  });

  it('no <Term> inside <button>, <option> or <summary>', () => {
    const bad = src.filter(([, s]) => /<(button|option|summary)\b[^>]*>(?:(?!<\/\1>)[\s\S])*<Term\b/.test(s)).map(([f]) => f);
    expect(bad).toEqual([]);
  });

  it('every §6 term is marked in its file', () => {
    const want: Record<string, string[]> = {
      'DrillStatsLine.tsx': ['accuracy', 'grades', 'pool'], 'DrillFeedback.tsx': ['bb-equiv'],
      'StudyTab.tsx': ['malmuth-harville', 'cover', 'exploitability', 'bb-equiv', 'bubble-factor', 'risk-premium'],
      'MultiPushFold.tsx': ['cover', 'exploitability', 'p-fold-to', 'malmuth-harville'],
      'IcmTab.tsx': ['malmuth-harville', 'pool', 'bubble-factor', 'fgs'], 'PreflopStudy.tsx': ['exploitability'], 'SolverTab.tsx': ['effective-stack'],
    };
    for (const [f, list] of Object.entries(want)) {
      const s = readFileSync(join(ROOT, 'src/components', f), 'utf8');
      for (const id of list) expect(s, `${f} ${id}`).toContain(`<Term id="${id}">`);
    }
  });
});

describe('B-66 beginner prefs', () => {
  it('readPrefs accepts valid prefs (object or JSON string)', () => {
    expect(readPrefs({ on: true, seen: ['icm', 'trainer'] })).toEqual({ on: true, seen: ['icm', 'trainer'] });
    expect(readPrefs('{"on":false}')).toEqual({ on: false });
    expect(readPrefs({ seen: [] })).toEqual({ seen: [] });
    expect(readPrefs({ on: true, extra: 1 })).toEqual({ on: true });
  });

  it.each([
    null, undefined, 1, 'x', '{bad json', '[]', [], {}, { on: 'true' }, { on: 1 }, { seen: 'icm' }, { seen: ['icm', 'icm'] },
    { seen: ['cash'] }, { seen: [1] }, { on: true, seen: null }, { seen: [...INTRO_TABS, 'trainer'] }, 'x'.repeat(10000),
  ])('readPrefs rejects junk %#', (raw) => {
    expect(readPrefs(raw)).toBeNull();
  });

  it('defaultOn: on unless the device has another gto.* key', () => {
    expect(defaultOn([])).toBe(true);
    expect(defaultOn([BEGINNER_KEY, 'sb-auth-token', 'other'])).toBe(true);
    expect(defaultOn(['gto.tournamentSettings:anon'])).toBe(false);
    expect(defaultOn(['gto.drillHistory:anon', BEGINNER_KEY])).toBe(false);
  });

  it('mergePrefs: account on first, union of seen in tab order', () => {
    expect(mergePrefs({ on: true, seen: ['icm'] }, { on: false, seen: ['trainer', 'icm'] }, true)).toEqual({ on: false, seen: ['trainer', 'icm'] });
    expect(mergePrefs({ on: false, seen: [] }, { seen: ['study'] }, true)).toEqual({ on: false, seen: ['study'] });
    expect(mergePrefs(null, null, true)).toEqual({ on: true, seen: [] });
    expect(mergePrefs(null, null, false)).toEqual({ on: false, seen: [] });
  });

  it('serialized prefs fit the metadata budget', () => {
    const all: BeginnerPrefs = { on: true, seen: [...INTRO_TABS] };
    expect(new TextEncoder().encode(serializePrefs(all)).length).toBeLessThanOrEqual(MAX_PREFS_BYTES);
    expect(serializePrefs({ on: false, seen: ['icm', 'trainer'] })).toBe(serializePrefs({ on: false, seen: ['trainer', 'icm'] }));
    expect(readPrefs(serializePrefs(all))).toEqual(all);
  });
});

describe('B-66 account sync (AC 4, fake updateUser)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('writes a change once, debounced, and skips the copy already in the account', async () => {
    vi.useFakeTimers();
    const write = vi.fn(async (_p: BeginnerPrefs) => ({ error: null }));
    const s = accountSync(write, 1000);
    s.known({ on: true, seen: ['trainer'] });
    s.push({ on: true, seen: ['trainer'] }); // same as the account: nothing to write
    await vi.advanceTimersByTimeAsync(1500);
    expect(write).not.toHaveBeenCalled();
    s.push({ on: false, seen: ['trainer'] });
    s.push({ on: false, seen: ['trainer', 'icm'] });
    await vi.advanceTimersByTimeAsync(999);
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenLastCalledWith({ on: false, seen: ['trainer', 'icm'] });
    s.push({ on: false, seen: ['icm', 'trainer'] }); // equal to what was written
    await vi.advanceTimersByTimeAsync(1500);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('a failed write (rejected or {error}) is ignored and retried by the next push', async () => {
    vi.useFakeTimers();
    const write = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ error: new Error('401') }).mockResolvedValue({ error: null });
    const s = accountSync(write, 1000);
    s.known(null);
    const p: BeginnerPrefs = { on: true, seen: [] };
    s.push(p);
    await vi.advanceTimersByTimeAsync(1000);
    s.push(p);
    await vi.advanceTimersByTimeAsync(1000);
    s.push(p);
    await vi.advanceTimersByTimeAsync(1000);
    s.push(p);
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).toHaveBeenCalledTimes(3);
  });

  it('sign-in on a new device: the account copy wins and is not written back', async () => {
    vi.useFakeTimers();
    const write = vi.fn(async () => ({}));
    const s = accountSync(write, 1000);
    const account = readPrefs({ on: false, seen: ['study'] });
    const device = mergePrefs(null, null, defaultOn([])); // fresh device: on, nothing seen
    s.known(account);
    const merged = mergePrefs(device, account, device.on);
    expect(merged).toEqual({ on: false, seen: ['study'] });
    s.push(merged);
    await vi.advanceTimersByTimeAsync(2000);
    expect(write).not.toHaveBeenCalled();
  });
});
