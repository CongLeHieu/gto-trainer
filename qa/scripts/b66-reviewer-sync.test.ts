// B-66 reviewer repro: an unsynced local `on` change (debounce not elapsed, or write failed) is reverted at the next
// sign-in / reload by the (stale) account copy, because mergePrefs gives the account `on` priority unconditionally.
// Run: npx vitest run qa/scripts/b66-reviewer-sync.test.ts --dir qa/scripts
import { afterEach, describe, expect, it, vi } from 'vitest';

const { updateUser } = vi.hoisted(() => ({ updateUser: vi.fn(async () => ({ error: null as unknown })) }));
vi.mock('../../src/lib/db', () => ({ supabase: { auth: { updateUser } } }));

import { startSync } from '../../src/components/beginnerSync';
import type { BeginnerPrefs } from '../../src/lib/beginner';

describe('B-66 reviewer: account copy overrides an unsynced device change', () => {
  afterEach(() => { vi.useRealTimers(); updateUser.mockClear(); });

  it('toggle off, page closed < 1 s later: next load turns beginner mode back on', async () => {
    vi.useFakeTimers();
    const user = { id: 'u1', user_metadata: { gto_beginner: { on: true, seen: [] } } } as never;
    // Load 1: device and account agree (on).
    let device: BeginnerPrefs = { on: true, seen: [] };
    const save = (p: BeginnerPrefs) => { device = p; };
    const s1 = startSync(user, device, save);
    // User clicks "Tắt chế độ người mới": save() writes the device copy and pushes (debounced 1 s).
    device = { on: false, seen: ['trainer'] };
    s1.push(device);
    await vi.advanceTimersByTimeAsync(400);
    s1.cancel(); // tab closed / reload / sign-out (cleanup cancels the timer)
    expect(updateUser).not.toHaveBeenCalled();
    // Load 2: the stored session still carries the old metadata (on: true).
    startSync(user, device, save);
    expect(device.on).toBe(true); // the user's "off" is lost
  });

  it('write failed (offline): next load reverts it as well', async () => {
    vi.useFakeTimers();
    updateUser.mockResolvedValueOnce({ error: new Error('offline') } as never);
    const user = { id: 'u1', user_metadata: { gto_beginner: { on: true, seen: [] } } } as never;
    let device: BeginnerPrefs = { on: true, seen: [] };
    const save = (p: BeginnerPrefs) => { device = p; };
    const s1 = startSync(user, device, save);
    device = { on: false, seen: [] };
    s1.push(device);
    await vi.advanceTimersByTimeAsync(1000);
    expect(updateUser).toHaveBeenCalledTimes(1);
    startSync(user, device, save);
    expect(device.on).toBe(true);
  });
});
