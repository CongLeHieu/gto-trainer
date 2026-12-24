import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CustomDrill, customDrillErrors, decodeLink, DrillContent, drillSummary, encodeLink, HANDS_MAX, handsError, kindOf, LINK_MAX, LINK_PREFIX, newSpot, newSpotConfig,
  defaultVillain, parseLocalDrills, readConfig, readDrill, resizeSpot, spotConfig, SpotForm, spotOf, spotSettings, restageSpot, stageDefaults, stageMismatch, stringifyDrills, toPayload,
} from '../src/lib/customDrill';
import { DealtHand, defaultDrillConfig, DrillConfig, drillRecord, DrillSetupError, drillStageSettings, generateSpot, hardClasses, scoreDecision } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { dealFiltered, drawAtPos, handClasses, nodesAtPos } from '../src/lib/drillFilter';
import { tablePlan } from '../src/lib/drillTable';
import { generateTableSpot } from '../src/lib/drillTableSpot';
import { rng } from '../src/lib/cards';
import { positionLabels, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { defaultSettings, STAGES, TournamentSettings, withCustomPayouts, withEventType, withFieldSize } from '../src/lib/tournament';
import { idx, shippedTieMatrix } from './helpers';

const base = defaultSettings();
/** BTN 8bb shoves into the BB with 12bb, 6 seats, bubble. */
const form: SpotForm = { ...stageDefaults(base, 'bubble', 6), stacks: [30, 25, 22, 8, 14, 12], hero: 5, villain: 3 };
const spotDrill = (f: SpotForm = form, c: Partial<DrillConfig> = {}, s: TournamentSettings = base): DrillContent =>
  ({ name: 'BB gặp BTN', note: 'ghi chú', settings: spotSettings(s, f), config: spotConfig({ ...newSpotConfig(s), ...c }, f) });
const randomDrill = (c: Partial<DrillConfig> = {}): DrillContent => ({ name: 'Bubble', note: '', settings: base, config: { ...defaultDrillConfig(base), ...c } });
const raw = (x: unknown) => LINK_PREFIX + Buffer.from(JSON.stringify(x)).toString('base64url');

describe('T-9 spot builder', () => {
  it('deals exactly the built decision, stacks in action order', () => {
    const d = spotDrill();
    expect(customDrillErrors(d)).toEqual([]);
    expect(kindOf(d.config)).toBe('spot');
    for (let i = 0; i < 5; i++) {
      const s = generateTableSpot(d.settings, d.config, 0, rng(i));
      expect(s.game.stacks).toEqual(form.stacks);
      expect(s.candidates).toEqual([{ action: 'call', hero: 5, opener: 3 }]);
      expect(s.settings.playersLeft).toBe(form.playersLeft);
    }
  });

  it('round-trips the form for every table size, hero and shover', () => {
    for (let n = 2; n <= 9; n++) for (let hero = 0; hero < n; hero++) for (const villain of [null, ...Array(hero).keys()]) {
      const f: SpotForm = { ...stageDefaults(base, 'mid', n), stacks: Array.from({ length: n }, (_, i) => 6 + i), bounties: Array.from({ length: n }, (_, i) => 1 + i), hero, villain };
      const s = spotSettings(base, f);
      expect(spotOf(s, spotConfig(newSpotConfig(base), f))).toEqual(f);
      const nodes = tablePlan(s, spotConfig(newSpotConfig(base), f)).nodes;
      expect(nodes).toEqual(villain === null ? (hero < n - 1 ? [{ action: 'open', hero, opener: hero }] : []) : [{ action: 'call', hero, opener: villain }]);
    }
  });

  it('explains spots without a push/fold decision', () => {
    const err = (f: Partial<SpotForm>) => customDrillErrors(spotDrill({ ...form, ...f }))[0];
    expect(err({ hero: 5, villain: null })).toMatch(/BB không có lượt open shove/);
    expect(err({ hero: 0, villain: null })).toMatch(/UTG quá sâu/);
    expect(err({ hero: 5, villain: 0 })).toMatch(/UTG shove 30bb là quá sâu/);
    expect(err({ hero: 1, villain: 3 })).toMatch(/ngồi trước bạn/);
    expect(err({ stacks: [30, 25, 22, 0, 14, 12] })).toMatch(/lớn hơn 0/);
    expect(err({ playersLeft: 3 })).toMatch(/nhiều hơn số người còn lại/);
  });

  it('final table: the average is the table’s, and resizing keeps hero and shover', () => {
    const f = { ...form, ...stageDefaults(base, 'finalTable', 6) };
    expect(f.playersLeft).toBe(6);
    expect(spotSettings(base, f).avgStackBb).toBeCloseTo(111 / 6, 9);
    const up = resizeSpot(base, f, 9);
    expect([positionLabels(9)[up.hero], positionLabels(9)[up.villain!], up.stacks.slice(3), up.playersLeft]).toEqual(['BB', 'BTN', form.stacks, 9]);
    const down = resizeSpot(base, f, 2);
    expect([down.stacks, down.hero, down.villain]).toEqual([[14, 12], 1, 0]);
  });

  it('a BB hero starts facing the closest push/fold shove, not a 28bb SB', () => {
    expect([defaultVillain([32, 24, 12.5, 28, 44]), defaultVillain([32, 24, 12.5, 28, 14]), defaultVillain([30, 30, 28, 44])]).toEqual([2, 3, 2]);
  });

  it('QA P-2: a deep SB shoving into a short BB is a spot, a deep UTG is not', () => {
    expect(customDrillErrors(spotDrill({ ...form, stacks: [30, 25, 22, 8, 40, 10], villain: 4 }))).toEqual([]);
    expect(customDrillErrors(spotDrill({ ...form, stacks: [30, 25, 22, 8, 40, 30], villain: 4 }))[0]).toMatch(/quá sâu/);
    // "Bàn của tôi" keeps its rule (no villain asked).
    const d = spotDrill({ ...form, stacks: [30, 25, 22, 8, 40, 10], villain: 4 });
    expect(tablePlan(d.settings, { ...d.config, villain: undefined }).nodes.map((x) => x.opener)).toEqual([3]);
  });

  it('QA P-3 / P-5: a Sit & Go bubble is 4-handed, bounties follow the stage', () => {
    const sng = withFieldSize(withEventType({ ...base, tableSize: 9 }, 'sng'), 9);
    const f = restageSpot(sng, { ...stageDefaults(sng, 'early', 9), stacks: Array<number>(9).fill(12), hero: 8, villain: 7 }, 'bubble');
    expect([f.stacks.length, f.playersLeft, f.hero, f.villain]).toEqual([4, 4, 3, 2]);
    expect(stageMismatch(sng, f)).toBeNull();
    const ft = restageSpot(base, { ...form, bounties: [1, 1, 1, 1, 1, 1] }, 'finalTable');
    expect(ft.bounties![0]).toBeGreaterThan(10);
  });

  it('QA P-4: warns when the players left contradict the stage', () => {
    const at = (stage: SpotForm['stage'], playersLeft: number) => stageMismatch(base, { ...form, stage, playersLeft });
    expect(at('bubble', 151)).toBeNull();
    expect(at('bubble', 600)).toMatch(/chưa tới bubble/);
    expect(at('early', 151)).toMatch(/gần bubble/);
    expect(at('mid', 100)).toMatch(/đã vào tiền/);
    expect(at('itm', 200)).toMatch(/chưa vào tiền/);
    for (const s of STAGES) expect(stageMismatch(base, restageSpot(base, form, s))).toBeNull();
  });

  it('a Sit & Go can have a short-handed or heads-up spot', () => {
    const sng = withFieldSize(withEventType({ ...base, tableSize: 9 }, 'sng'), 18);
    for (const n of [2, 3, 6, 9]) {
      const f: SpotForm = { ...stageDefaults(sng, 'finalTable', n), stacks: Array<number>(n).fill(10), hero: n - 2, villain: null };
      const d = spotDrill(f, {}, sng);
      expect(customDrillErrors(d)).toEqual([]);
      expect(decodeLink(encodeLink(d)!)).toEqual({ kind: 'ok', drill: d });
    }
  });

  it('a new spot is valid for the default settings', () => {
    const f = newSpot(base);
    expect(customDrillErrors({ settings: spotSettings(base, f), config: spotConfig(newSpotConfig(base), f) })).toEqual([]);
  });
});

describe('T-9 links and storage', () => {
  it('round-trips spot, random and Vietnamese text', () => {
    for (const d of [spotDrill(), spotDrill({ ...form, bounties: [1, 1.5, 2, 1, 3, 1] }, { hands: '22+, AKo' }), randomDrill({ heroPos: ['CO', 'BTN'] })]) {
      const r = decodeLink(encodeLink(d)!);
      expect(r).toEqual({ kind: 'ok', drill: d });
    }
  });

  it('a typical link is short, a long pasted payout table cannot be shared', () => {
    expect(encodeLink(spotDrill())!.length).toBeLessThan(1500);
    const payouts = Array.from({ length: 3000 }, (_, i) => 1 / (i + 5));
    const total = payouts.reduce((a, b) => a + b, 0);
    const s = withCustomPayouts(withFieldSize(base, 20000), payouts.map((x) => x / total));
    expect(encodeLink({ ...randomDrill(), settings: s })).toBeNull();
    expect(decodeLink(LINK_PREFIX + 'A'.repeat(LINK_MAX + 1)).kind).toBe('invalid');
  });

  it('rejects damaged or hostile payloads without throwing', () => {
    const good = JSON.parse(JSON.stringify(toPayload(spotDrill())));
    const link = encodeLink(spotDrill())!;
    for (const h of ['', '#bai=', '#x', '#bai=%%%', link.slice(0, -40), raw(null), raw([]), raw({ v: 1 }), raw({ ...good, name: '  ' }), raw({ ...good, config: { ...good.config, villain: 1e9 } }),
      raw({ ...good, config: { ...good.config, minBb: 'x' } }), raw({ ...good, config: { ...good.config, hands: 'A'.repeat(HANDS_MAX + 1) } }), raw({ ...good, config: { ...good.config, hands: 'ZZ' } }),
      raw({ ...good, settings: { ...good.settings, settings: { ...good.settings.settings, stacks: [1e9, 5] } } })]) expect(decodeLink(h).kind).toBe('invalid');
    expect(decodeLink(raw({ ...good, v: 2 })).kind).toBe('future');
  });

  it('keeps known fields only and cleans the text', () => {
    const p = JSON.parse(JSON.stringify(toPayload(spotDrill())));
    p.name = `  a\u202Eb\n${'x'.repeat(100)}`;
    p.config.evil = 1;
    p.settings.settings.evil = 1;
    const r = readDrill(p);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.drill.name).toBe(`a b ${'x'.repeat(56)}`);
    expect('evil' in r.drill.config || 'evil' in r.drill.settings).toBe(false);
  });

  it('a random-table drill does not carry the per-seat stacks of its author', () => {
    const d = { ...randomDrill(), settings: { ...spotSettings(base, form) } };
    const r = decodeLink(encodeLink(d)!);
    expect(r.kind === 'ok' && r.drill.settings.stacks).toBeUndefined();
  });

  it('device copy: unreadable entries are dropped', () => {
    const d: CustomDrill = { id: '00000000-0000-4000-8000-000000000001', ...spotDrill(), updatedAt: 5 };
    const text = stringifyDrills([d]);
    expect(parseLocalDrills(text)).toEqual([d]);
    expect(parseLocalDrills(JSON.stringify([...JSON.parse(text), { id: 'x' }, null, 3]))).toEqual([d]);
    for (const x of [null, '{', '{}', 'null']) expect(parseLocalDrills(x)).toEqual([]);
  });

  it('the prefix the first-load bundle looks for is the link prefix', () => {
    const src = readFileSync(new URL('../src/components/sharedDrill.ts', import.meta.url), 'utf8');
    expect(src).toContain(`SHARED_PREFIX = '${LINK_PREFIX}'`);
  });
});

describe('T-9 filters', () => {
  it('hero positions: every candidate sits at an asked position, on field and uniform tables', () => {
    const c = { ...defaultDrillConfig(base), heroPos: ['CO', 'BTN'] };
    const stage = drillStageSettings(base, c);
    const rand = rng(3);
    for (let i = 0; i < 30; i++) {
      for (const draw of [() => fieldSpot(base, c, stage, rand), () => generateSpot(base, { ...c, stacks: 'random' }, rand)]) {
        const s = drawAtPos(c.heroPos, draw);
        expect(s.candidates.length).toBeGreaterThan(0);
        expect(s.candidates.every((x) => c.heroPos.includes(s.labels[x.hero]))).toBe(true);
      }
    }
  });

  it('impossible positions: checked up front, or a retryable error', () => {
    expect(customDrillErrors(randomDrill({ heroPos: ['BB'], nodes: ['open'] }))[0]).toMatch(/BB không có lượt open shove/);
    expect(customDrillErrors(randomDrill({ heroPos: ['UTG'], nodes: ['call'] }))[0]).toMatch(/không bao giờ gặp shove/);
    expect(customDrillErrors(randomDrill({ heroPos: ['BB'] }))).toEqual([]);
    const sng = withFieldSize(withEventType(base, 'sng'), 8); // QA T-3: its bubble is 4-handed
    expect(customDrillErrors({ settings: sng, config: { ...defaultDrillConfig(sng), stage: 'bubble', heroPos: ['UTG'] } })[0]).toMatch(/không có vị trí UTG/);
    const c = { ...defaultDrillConfig(base), nodes: ['open' as const] };
    expect(() => drawAtPos(['BB'], () => generateSpot(base, { ...c, stacks: 'random' }))).toThrow(DrillSetupError);
  });

  it('both node types on: a position never waits for a type it cannot have', () => {
    const c = defaultDrillConfig(base);
    expect(nodesAtPos({ ...c, heroPos: ['BB'] })).toEqual(['call']);
    expect(nodesAtPos({ ...c, heroPos: ['UTG'] })).toEqual(['open']);
    expect(nodesAtPos({ ...c, heroPos: ['UTG', 'BB'] })).toEqual(['open', 'call']);
    expect(nodesAtPos(c)).toEqual(['open', 'call']);
    // CO opens stop at 12bb: at 14–15bb the draw falls back to the other type.
    const deep = { ...c, stacks: 'equal' as const, minBb: 14, maxBb: 15, heroPos: ['CO'] };
    const s = drawAtPos(deep.heroPos, (anyNode) => generateSpot(base, { ...deep, nodes: anyNode ? nodesAtPos(deep) : ['open'] }));
    expect(s.candidates[0].action).toBe('call');
  });

  it('hand filter: only its hands are dealt, hard ones by the share', () => {
    expect(handsError('22+, AKo')).toBeNull();
    expect(handsError('77–99')).toBeNull();
    expect(handsError('')).toBeNull();
    expect(handsError('XX')).toMatch(/Chỉ chia các tay/);
    expect(handsError('AA:0')).toMatch(/trống/);
    const r = { diffBb: Array(169).fill(3), shown: Array(169).fill(1) };
    r.diffBb[idx('22')] = 0.1;
    expect(hardClasses(r)).toEqual([idx('22')]);
    const rand = rng(1);
    const deal = (hardShare: number): DealtHand[] => Array.from({ length: 200 }, () => dealFiltered(r, { hands: '22, AA, KK', hardShare }, rand));
    const mixed = deal(0);
    expect(new Set(mixed.map((d) => d.cls))).toEqual(new Set(handClasses('22, AA, KK')));
    expect(mixed.every((d) => d.hard === (d.cls === idx('22')))).toBe(true);
    expect(deal(1).every((d) => d.cls === idx('22'))).toBe(true);
    expect(dealFiltered(r, { hands: 'AA', hardShare: 1 }, rand)).toMatchObject({ cls: idx('AA'), hard: false });
  });

  it('config reader drops filters of the other kind', () => {
    const c = { ...defaultDrillConfig(base), heroPos: ['BTN', 'nope'], villain: 2, hands: ' AA ' };
    expect(readConfig(c)).toMatchObject({ heroPos: ['BTN'], hands: 'AA' });
    expect(readConfig(c)).not.toHaveProperty('villain');
    expect(readConfig({ ...c, source: 'table' })).not.toHaveProperty('heroPos');
  });
});

describe('T-9 play', () => {
  it('summaries name the decision', () => {
    expect(drillSummary(spotDrill())).toMatch(/^BB 12bb gặp BTN shove 8bb · bàn 6 người · Bubble · còn 151 · ICM \+ PKO · 1,000 người$/);
    expect(drillSummary(spotDrill({ ...form, hero: 3, villain: null }, { hands: 'AA' }))).toMatch(/^BTN 8bb: shove hay fold .* chỉ các tay AA$/);
    expect(drillSummary(randomDrill({ heroPos: ['BTN'] }))).toMatch(/vị trí BTN/);
  });

  it('a solved chipEV spot scores AA call as best and stores the drill id', () => {
    const d = spotDrill({ ...form, ...stageDefaults(withEventType(base, 'freezeout'), 'early', 6) }, { model: 'chipEV', pko: false }, withEventType(base, 'freezeout'));
    const spot = generateTableSpot(d.settings, d.config, 0);
    const node = spot.candidates[0];
    const sol = solveMultiPushFold(shippedTieMatrix(), spot.game, { evs: true });
    const freq = sol.call[node.opener].at(-1)!;
    expect(freq[idx('AA')]).toBeCloseTo(1, 3);
    const score = scoreDecision({ evAction: Array(169).fill(2), evFold: Array(169).fill(0), freq: Array(169).fill(1), chipValue: 1, mode: 'chipEV' }, idx('AA'), 'play');
    expect(drillRecord(spot, node, idx('AA'), score, 's', new Date(0), { drill: 'abc' }).spot.drill).toBe('abc');
    expect(drillRecord(spot, node, idx('AA'), score, 's', new Date(0)).spot).not.toHaveProperty('drill');
  });
});

describe('T-9 schema', () => {
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  it('custom_drills: RLS on, own rows only, nothing for anon', () => {
    expect(sql).toContain('alter table public.custom_drills enable row level security;');
    expect(sql).toMatch(/create policy "own custom drills" on public\.custom_drills\s+for all using \(\(select auth\.uid\(\)\) = user_id\) with check \(\(select auth\.uid\(\)\) = user_id\);/);
    expect(sql).toContain('revoke all on public.custom_drills from anon;');
    expect(sql).toContain('grant select, insert, update, delete on public.custom_drills to authenticated;');
  });
});
