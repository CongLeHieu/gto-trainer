// T-4 AC 7: a past session's report, signed in, loads its rows with loadDrillSession (mocked Supabase client).
import { describe, expect, it, vi } from 'vitest';
import { readRecord } from '../src/lib/drill';

const calls: [string, unknown[]][] = [];
let rows: unknown[] = [];
vi.mock('@supabase/supabase-js', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['from', 'select', 'eq', 'order']) q[m] = (...a: unknown[]) => { calls.push([m, a]); return q; };
  q.limit = (...a: unknown[]) => { calls.push(['limit', a]); return Promise.resolve({ data: rows, error: null }); };
  return { createClient: () => q };
});

describe('loadDrillSession', () => {
  it('selects the session\'s rows oldest first (limit 1000) and validates every row with readRecord', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.invalid');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    const { loadDrillSession } = await import('../src/lib/db');
    const good = {
      id: 7, session_id: 's1', stage: 'early', node: 'open', hand: 'AA', action: 'fold', grade: 'blunder', ev_loss_bb: 3, stake_bb: 3, ev_loss_icm: null,
      spot: { n: 8, stacks: [10, 10, 10, 10, 10, 10, 10, 10], hero: 0, opener: 0, mode: 'chipEV', ante: { type: 'bb', amount: 1 }, playersLeft: 900, fieldSize: 1000 },
      created_at: '2026-12-03T00:00:00Z',
    };
    rows = [good, { ...good, grade: 'perfect' }, { ...good, spot: null }, null];
    const out = await loadDrillSession('s1', readRecord);
    expect(out).toEqual([good]);
    expect(calls).toEqual([
      ['from', ['drill_decisions']],
      ['select', ['id,session_id,stage,node,hand,action,grade,ev_loss_bb,stake_bb,ev_loss_icm,spot,created_at']],
      ['eq', ['session_id', 's1']],
      ['order', ['created_at', { ascending: true }]],
      ['limit', [1000]],
    ]);
    vi.unstubAllEnvs();
  });
});
