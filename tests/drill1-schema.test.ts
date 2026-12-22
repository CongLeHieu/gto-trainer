// DRILL-1 (B-59 / B-24): the idempotent migration in supabase/schema.sql — 'mid' stage check, drop-if-differs block,
// retention trigger (search_path, revoke) and the unchanged drill_decisions grants. The live check (apply twice, two
// impersonated users, the trim) is qa/scripts/schema-rls-check.sh.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DRILL_DB_KEEP, DRILL_STAGES } from '../src/lib/drill';

const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');

describe('schema.sql: DRILL-1 migration', () => {
  it('stage check lists every drill stage, mid included', () => {
    const list = DRILL_STAGES.map((s) => `''${s}''`).join(', ');
    expect(sql).toContain(`('drill_decisions_stage_check', 'check (stage in (${list}))')`);
  });
  it('the old stage check is dropped only when it lacks mid, before the constraint loop', () => {
    const drop = sql.indexOf("and conname = 'drill_decisions_stage_check' and pg_get_constraintdef(oid) not like '%''mid''%'");
    expect(drop).toBeGreaterThan(0);
    expect(sql.indexOf('alter table public.drill_decisions drop constraint drill_decisions_stage_check;')).toBeGreaterThan(drop);
    expect(sql.indexOf("('drill_decisions_stage_check'")).toBeGreaterThan(drop);
  });
  it('retention trigger: fixed search_path, offset = DRILL_DB_KEEP − 1, not executable by API roles, recreated idempotently', () => {
    expect(sql).toContain("create or replace function public.drill_decisions_trim() returns trigger\nlanguage plpgsql set search_path = '' as $$");
    expect(sql).toContain(`offset ${DRILL_DB_KEEP - 1} limit 1`);
    expect(sql).toContain('revoke all on function public.drill_decisions_trim() from public, anon, authenticated;');
    expect(sql).toContain('drop trigger if exists drill_decisions_trim on public.drill_decisions;');
    expect(sql).toContain('create trigger drill_decisions_trim after insert on public.drill_decisions');
    expect(sql).not.toMatch(/drill_decisions_trim\(\)[^;]*security definer/);
  });
  it('drill_decisions grants stay explicit and unchanged', () => {
    expect(sql).toContain('revoke all on public.drill_decisions from anon;');
    expect(sql).toContain('revoke all on public.drill_decisions from authenticated;');
    expect(sql).toContain('grant select, insert, delete on public.drill_decisions to authenticated;');
    expect(sql).not.toMatch(/grant [^;]* on public\.drill_decisions to anon/);
  });
});
