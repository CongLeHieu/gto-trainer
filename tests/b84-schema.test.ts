import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// B-84: the cash RFI trainer's drill_results table / drill_stats view are dropped, idempotently.
const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');

describe('B-84 schema cleanup', () => {
  it('drops drill_stats before drill_results, both with if exists', () => {
    const v = sql.indexOf('drop view if exists public.drill_stats;');
    const t = sql.indexOf('drop table if exists public.drill_results;');
    expect(v).toBeGreaterThanOrEqual(0);
    expect(t).toBeGreaterThan(v);
  });

  it('no longer creates, grants or constrains them', () => {
    const rest = sql.replace(/drop (view|table) if exists public\.drill_(stats|results);/g, '');
    expect(rest).not.toMatch(/public\.drill_results\b|public\.drill_stats\b|'drill_results'/);
  });
});
