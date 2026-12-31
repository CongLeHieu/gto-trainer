// Custom drills (T-9, docs/TRAINER.md §9): a named, self-contained push/fold drill = tournament settings + drill config,
// saved on the device or in the account and shared as a link. Three kinds, told apart by the config (kindOf):
//   spot    one fixed decision from the spot builder: a table, the hero's position, fold to him or one shover
//   table   the settings' own table ("Bàn của tôi"), every enabled node of the hero
//   random  random tables of a config (stage, stacks, node types), optionally only at some hero positions
// All of them may limit the hands dealt. A drill runs as Tự chọn (no level) on its own settings, so it plays the same for
// everyone who opens it.
//
// The link carries the whole drill in the URL hash (never sent to a server, no database row). Everything read back
// (link, localStorage, account row) is untrusted: readDrill rebuilds it from known fields only and rejects the rest.
// Pure module.
import {
  DEFAULT_HARD_SHARE, DrillConfig, drillConfigErrors, DrillKind, drillMode, drillSeatRange, drillStageSettings, kindOf, satelliteScenario, satSeats, drillSeats, drillPko, drillStageOf, DRILL_STAGES, DRILL_STAGE_LABELS, MAX_BB, MIN_BB, modeLabel,
  OPEN_SHOVE_MAX_BB, PUSH_FOLD_MAX_BB, tableConfigErrors, toSeatOrder,
} from './drill';
import { nodesAtPos } from './drillFilter';
import { planErrors, tablePko, tablePlan, TablePlan } from './drillTable';
import { fmtInt } from './format';
import { parseRange } from './hands';
import { isInt, isNum, isObject } from './num';
import { positionLabels, seatOrder, settingsSeatOrder } from './pushfoldMulti';
import {
  defaultBountyUnits, eventShort, fieldLabel, hasBounty, paidCount, plainDashes, readStoredSettings, serializeSettings, Stage, STAGE_LABELS, TABLE_SIZES, tableLabel, TournamentSettings, validateSettings, withStage, withTableSize,
} from './tournament';

export interface CustomDrill {
  /** uuid: the row id in the account, the key on the device. */
  id: string;
  name: string;
  note: string;
  settings: TournamentSettings;
  config: DrillConfig;
  /** ms since epoch. */
  updatedAt: number;
}
/** What a drill is without its identity: the content of a link. */
export type DrillContent = Omit<CustomDrill, 'id' | 'updatedAt'>;
export type { DrillKind };
export { kindOf };

export const NAME_MAX = 60;
export const NOTE_MAX = 300;
export const HANDS_MAX = 1500;
/** Drills kept per device / account. */
export const DRILLS_MAX = 100;
/** Longest link payload (characters): browsers and chat apps cut longer URLs. Only long pasted payout tables pass it. */
export const LINK_MAX = 16000;
export const DRILL_VERSION = 1;

// ---------------------------------------------------------------------------------------------
// Reading and writing
// ---------------------------------------------------------------------------------------------

/** The stored / linked form of a drill (jsonb of custom_drills.data). */
export interface DrillPayload { v: number; name: string; note?: string; settings: unknown; config: DrillConfig }

/** Every settings field; a Record, so a field added to TournamentSettings must be added here too. */
const SETTINGS_FIELDS: Record<keyof TournamentSettings, true> = {
  site: true, tableSize: true, ante: true, eventType: true, speed: true, fieldSize: true, payoutPreset: true, payouts: true, seats: true, stage: true,
  playersLeft: true, startingStackBb: true, avgStackBb: true, heroSeat: true, buttonSeat: true, stacks: true, bounties: true, bounty: true, open: true,
};
const SETTINGS_KEYS = Object.keys(SETTINGS_FIELDS) as (keyof TournamentSettings)[];
const pickKeys = <T extends object>(o: T, keys: readonly (keyof T)[]): T =>
  Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) as T;

export function toPayload(d: DrillContent): DrillPayload {
  return { v: DRILL_VERSION, name: d.name, ...(d.note ? { note: d.note } : {}), settings: serializeSettings(d.settings, 0), config: d.config };
}

/** One line of plain text: control and bidirectional-override characters become spaces, trimmed, cut at `max`. */
const cleanText = (x: unknown, max: number): string =>
  (typeof x === 'string' ? Array.from(x.slice(0, 4 * max).replace(/[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]+/gu, ' ').trim()).slice(0, max).join('').trim() : '');

/** A known drill config from untrusted JSON (unknown fields dropped), or null. */
export function readConfig(x: unknown): DrillConfig | null {
  if (!isObject(x)) return null;
  const oneOf = <T,>(v: unknown, all: readonly T[]): v is T => all.includes(v as T);
  const { stage, tableSize, minBb, maxBb, stacks, nodes, pko, model, hardShare, source, rotate, villain, heroPos, hands } = x;
  if (!oneOf(stage, DRILL_STAGES) || !oneOf(tableSize, TABLE_SIZES) || !oneOf(stacks, ['equal', 'random', 'field'] as const)
    || !oneOf(model, ['auto', 'chipEV', 'icm'] as const) || !oneOf(source, ['random', 'table'] as const)
    || !isNum(minBb) || !isNum(maxBb) || !isNum(hardShare) || !Array.isArray(nodes)) return null;
  const types = (['open', 'call'] as const).filter((n) => nodes.includes(n));
  const labels = positionLabels(9);
  const pos = Array.isArray(heroPos) ? labels.filter((l) => heroPos.includes(l)) : [];
  if (villain !== undefined && !(isInt(villain) && villain >= 0 && villain < 9)) return null;
  if (hands !== undefined && (typeof hands !== 'string' || hands.length > HANDS_MAX)) return null;
  return {
    stage, tableSize, minBb, maxBb, stacks, nodes: types, pko: pko === true, model, hardShare, source, rotate: rotate === true,
    ...(villain !== undefined && source === 'table' ? { villain } : {}),
    ...(pos.length && source === 'random' ? { heroPos: pos } : {}),
    ...(hands?.trim() ? { hands: plainDashes(hands.trim()) } : {}),
  };
}

export type ReadDrill = { kind: 'ok'; drill: DrillContent } | { kind: 'future' } | { kind: 'invalid' };

/** A drill payload from untrusted JSON. 'future': written by a newer version of the app. Never throws. */
export function readDrill(x: unknown): ReadDrill {
  if (!isObject(x) || !isNum(x.v)) return { kind: 'invalid' };
  if (x.v > DRILL_VERSION) return { kind: 'future' };
  const st = readStoredSettings(x.settings);
  if (st.kind === 'future') return { kind: 'future' };
  const config = readConfig(x.config);
  const name = cleanText(x.name, NAME_MAX);
  if (st.kind !== 'ok' || !config || !name) return { kind: 'invalid' };
  const settings = pickKeys(st.settings, SETTINGS_KEYS);
  const drill = { name, note: cleanText(x.note, NOTE_MAX), settings: config.source === 'random' ? withoutSeats(settings) : settings, config };
  return customDrillErrors(drill).length ? { kind: 'invalid' } : { kind: 'ok', drill };
}

/** Per-seat stacks and bounties play no part in a random-table drill: not saved, not shared. */
export function withoutSeats({ stacks: _s, bounties: _b, ...rest }: TournamentSettings): TournamentSettings {
  return { ...rest, heroSeat: 1, buttonSeat: 1 };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A saved drill (device or account) from its id, payload and time; null when unreadable. */
export function readSaved(id: unknown, data: unknown, updatedAt: unknown): CustomDrill | null {
  const r = readDrill(data);
  const at = typeof updatedAt === 'string' ? Date.parse(updatedAt) : updatedAt;
  return r.kind === 'ok' && typeof id === 'string' && UUID.test(id) ? { id, ...r.drill, updatedAt: isNum(at) ? at : 0 } : null;
}

/** The device copy: a JSON array of { id, updatedAt, data }. Unreadable entries are dropped. */
export function parseLocalDrills(raw: string | null): CustomDrill[] {
  try {
    const a: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(a) ? a.slice(0, DRILLS_MAX).flatMap((x) => (isObject(x) ? readSaved(x.id, x.data, x.updatedAt) ?? [] : [])) : [];
  } catch {
    return [];
  }
}
export const stringifyDrills = (ds: readonly CustomDrill[]): string => JSON.stringify(ds.map((d) => ({ id: d.id, updatedAt: d.updatedAt, data: toPayload(d) })));

// ---------------------------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------------------------

/** The hash parameter of a drill link (also matched in components/sharedDrill.ts, which must not load this module). */
export const LINK_PREFIX = '#bai=';

/** The link hash of a drill ("#bai=<base64url JSON>"), or null when it is too long to share (LINK_MAX). */
export function encodeLink(d: DrillContent): string | null {
  const bytes = new TextEncoder().encode(JSON.stringify(toPayload(d)));
  if (bytes.length > LINK_MAX) return null;
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  const out = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return out.length > LINK_MAX ? null : LINK_PREFIX + out;
}

export function decodeLink(hash: string): ReadDrill {
  try {
    const raw = hash.startsWith(LINK_PREFIX) ? hash.slice(LINK_PREFIX.length) : '';
    if (!raw || raw.length > LINK_MAX) return { kind: 'invalid' };
    const s = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
    return readDrill(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))));
  } catch {
    return { kind: 'invalid' };
  }
}

// ---------------------------------------------------------------------------------------------
// Checks and summary
// ---------------------------------------------------------------------------------------------

/** Error of a hand filter text, or null (empty = every hand). */
export function handsError(text: string | undefined): string | null {
  if (!text?.trim()) return null;
  if (text.length > HANDS_MAX) return `Danh sách tay quá dài (tối đa ${HANDS_MAX} ký tự)`;
  try {
    return parseRange(plainDashes(text)).some((f) => f > 0) ? null : 'Danh sách tay trống';
  } catch (e) {
    return `Chỉ chia các tay: ${(e as Error).message}`;
  }
}

/** Why a drill cannot run (Vietnamese); empty = it can. The name is checked by the form only. */
export function customDrillErrors(d: Pick<CustomDrill, 'settings' | 'config'>): string[] {
  const { settings, config: c } = d;
  const errs = validateSettings(settings);
  if (errs.length) return errs;
  const hands = handsError(c.hands);
  if (hands) return [hands];
  if (c.source === 'random') return [...drillConfigErrors(c, settings), ...posErrors(c, settings)];
  const conf = tableConfigErrors(c);
  if (conf.length) return conf;
  const plan = tablePlan(settings, c);
  return plan.noNode && kindOf(c) === 'spot' ? [spotReason(c, plan)] : planErrors(plan, c.rotate);
}

/** Hero positions that no enabled node type can reach: the BB never opens, the first seat never faces a shove. */
function posErrors(c: DrillConfig, settings: TournamentSettings): string[] {
  if (!c.heroPos) return [];
  const labels = positionLabels(c.tableSize);
  const stage = drillStageSettings(settings, c);
  // Fewer players left than seats deals short-handed tables, where the early positions do not exist.
  const [lo, hi] = drillSeatRange(stage, c, satelliteScenario(stage, c) ? satSeats : drillSeats);
  const dealt = new Set<string>();
  for (let n = lo; n <= hi; n++) positionLabels(n).forEach((l) => dealt.add(l));
  const at = c.heroPos.filter((l) => dealt.has(l));
  if (!at.length) return [`Giai đoạn này chỉ chơi bàn ${lo === hi ? lo : `${lo}–${hi}`} người, không có vị trí ${c.heroPos.join(', ')}`];
  if (c.nodes.length && !nodesAtPos({ ...c, heroPos: at }).length) return [c.nodes[0] === 'open'
    ? 'BB không có lượt open shove: chọn thêm vị trí hoặc bật Gặp shove'
    : `${labels[0]} không bao giờ gặp shove trước mình: chọn thêm vị trí hoặc bật Open shove`];
  return [];
}

/** Why the builder's spot has no push/fold decision (pushFoldSkip, in the words of the form). */
function spotReason(c: DrillConfig, { game, hero, skipped }: TablePlan): string {
  const { stacks } = game!;
  const labels = positionLabels(stacks.length);
  if (c.nodes[0] === 'call') {
    if (!(c.villain! < hero)) return 'Người shove phải ngồi trước bạn';
    return `${labels[c.villain!]} shove ${stacks[c.villain!]}bb là quá sâu cho push/fold (tối đa ${PUSH_FOLD_MAX_BB}bb; BTN / SB tính theo stack hiệu dụng)`;
  }
  if (hero === stacks.length - 1) return 'BB không có lượt open shove: chọn người shove trước bạn';
  return skipped[0]?.reason === 'openDepth'
    ? `Open shove ở ${labels[hero]} quá sâu: UTG–CO chỉ luyện khi stack hiệu dụng ≤ ${OPEN_SHOVE_MAX_BB}bb, sâu hơn thường min-raise hoặc fold (xem Preflop 15–60bb)`
    : `Stack ở ${labels[hero]} quá sâu cho push/fold (tối đa ${PUSH_FOLD_MAX_BB}bb${hero >= stacks.length - 3 ? ' hiệu dụng' : ''})`;
}

const bbText = (x: number) => `${+x.toFixed(1)}bb`;
/** "Open shove", "Gặp shove" or both. */
const nodesText = (c: DrillConfig): string => c.nodes.map((n) => (n === 'open' ? 'open shove' : 'gặp shove')).join(' + ');

/** One line about a drill: the decision or the tables, the tournament, the EV model, the hand filter. */
export function drillSummary({ settings: s, config: c }: Pick<CustomDrill, 'settings' | 'config'>): string {
  const kind = kindOf(c);
  const parts: string[] = [];
  let stage = c.stage, pko = drillPko(c);
  if (kind === 'random') {
    parts.push(DRILL_STAGE_LABELS[c.stage], tableLabel(c.tableSize), `bạn ${c.minBb}–${c.maxBb}bb`, nodesText(c));
    if (c.heroPos) parts.push(`vị trí ${c.heroPos.join(', ')}`);
  } else {
    const f = spotOf(s, c);
    const labels = positionLabels(f.stacks.length);
    stage = drillStageOf(s.stage);
    pko = tablePko(c, s);
    if (kind === 'spot') {
      const hero = `${labels[f.hero]} ${bbText(f.stacks[f.hero])}`;
      parts.push(f.villain === null ? `${hero}: shove hay ${f.hero === f.stacks.length - 2 ? 'không' : 'fold'}` : `${hero} gặp ${labels[f.villain]} shove ${bbText(f.stacks[f.villain])}`);
    } else parts.push('Bàn theo từng ghế', nodesText(c));
    parts.push(`bàn ${f.stacks.length} người`, STAGE_LABELS[s.stage], `còn ${fmtInt(s.playersLeft)}`);
  }
  // "GGPoker · 8-max · PKO · 1,000 người": the event and the field; the model label already names PKO.
  const model = modeLabel(drillMode({ model: c.model, stage }), stage, pko);
  const event = s.eventType === 'sng' ? 'Sit & Go' : eventShort(s.eventType);
  parts.push(model, ...(model.endsWith(` ${event}`) ? [] : [event]), fieldLabel(s));
  if (c.hands) parts.push(`chỉ các tay ${c.hands.length > 40 ? `${c.hands.slice(0, 40)}…` : c.hands}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------------------------
// Spot builder
// ---------------------------------------------------------------------------------------------

/** A fixed spot as the builder edits it: values in action order. */
export interface SpotForm {
  stage: Stage;
  playersLeft: number;
  avgStackBb: number;
  stacks: number[];
  /** Per-seat bounties (starting-bounty units); undefined = the stage's mean. */
  bounties?: number[];
  hero: number;
  /** The position that shoves into the hero, or null: folded to him. */
  villain: number | null;
}

/** The form of a table drill (settings with per-seat stacks). */
export function spotOf(s: TournamentSettings, c: Pick<DrillConfig, 'villain'>): SpotForm {
  const stacks = s.stacks ?? [];
  const order = settingsSeatOrder(s, stacks.length);
  return {
    stage: s.stage, playersLeft: s.playersLeft, avgStackBb: s.avgStackBb, stacks: order.map((i) => stacks[i]),
    ...(s.bounties?.length === stacks.length ? { bounties: order.map((i) => s.bounties![i]) } : {}),
    hero: Math.max(0, order.indexOf(s.heroSeat - 1)), villain: c.villain ?? null,
  };
}

/**
 * The tournament of `base` with the form's table: button at seat 1, the smallest table size that seats everyone (a Sit & Go
 * keeps its own size when larger: its field is limited to 2 tables of that size, so a short-handed spot would be invalid).
 */
export function spotSettings(base: TournamentSettings, f: SpotForm): TournamentSettings {
  const n = f.stacks.length;
  const { stacks: _s, bounties: _b, ...rest } = base;
  const size = base.eventType === 'sng' && base.tableSize >= n ? base.tableSize : spotTableSize(n);
  const s: TournamentSettings = {
    ...withStage(withTableSize(rest, size), f.stage), playersLeft: f.playersLeft, avgStackBb: f.avgStackBb,
    stacks: toSeatOrder(f.stacks), buttonSeat: 1, heroSeat: seatOrder(n, 0)[f.hero] + 1,
  };
  // The whole field at one table: the average is the table's own (as drill.ts drillSettings).
  if (f.playersLeft === n) s.avgStackBb = f.stacks.reduce((a, b) => a + b, 0) / n;
  if (f.bounties && hasBounty(s.eventType)) s.bounties = toSeatOrder(f.bounties);
  return s;
}
const spotTableSize = (n: number) => TABLE_SIZES.filter((t) => t >= n).pop() ?? 9;

/** The config of a fixed spot; the hand filter, hard share, EV model and PKO are kept from `c`. */
export function spotConfig(c: DrillConfig, f: SpotForm): DrillConfig {
  const { heroPos: _p, villain: _v, ...rest } = c;
  return {
    ...rest, source: 'table', rotate: false, stage: drillStageOf(f.stage), tableSize: spotTableSize(f.stacks.length),
    nodes: [f.villain === null ? 'open' : 'call'], ...(f.villain === null ? {} : { villain: f.villain }),
  };
}

/** Players left and average stack of `stage` for a table of n (the stage preset; one table left = the seats dealt). */
export function stageDefaults(base: TournamentSettings, stage: Stage, n: number): Pick<SpotForm, 'stage' | 'playersLeft' | 'avgStackBb'> {
  const s = withStage(withTableSize(base, spotTableSize(n)), stage);
  const left = stage === 'finalTable' ? n : stage === 'ftBubble' ? Math.max(n, base.tableSize) + 1 : s.playersLeft;
  return { stage, playersLeft: Math.min(base.fieldSize, Math.max(n, left)), avgStackBb: s.avgStackBb };
}

/**
 * The form at another stage (QA P-3 / P-5): the stage preset; a stage with fewer players left than seats (a Sit & Go
 * bubble: 4) removes seats, so the label is true; bounties entered by hand restart at the stage's mean.
 */
export function restageSpot(base: TournamentSettings, f: SpotForm, stage: Stage): SpotForm {
  const n = f.stacks.length;
  const preset = withStage(base, stage).playersLeft;
  const g = stage === 'finalTable' || preset >= n ? f : resizeSpot(base, f, Math.max(2, preset));
  const next: SpotForm = { ...g, ...stageDefaults(base, stage, g.stacks.length) };
  return f.bounties ? { ...next, bounties: Array<number>(g.stacks.length).fill(meanBounty(base, next)) } : next;
}
/** The mean bounty of the form's stage, in the form's 0.25 steps. */
export const meanBounty = (base: TournamentSettings, f: SpotForm): number => Math.round(4 * defaultBountyUnits(spotSettings(base, f))) / 4;

/**
 * What is odd about the form's players left for its stage (QA P-3 / P-4), or null: "Tự động" picks the EV model and the
 * player reads the ranges by the stage label, ICM itself counts the players left.
 */
export function stageMismatch(base: TournamentSettings, f: SpotForm): string | null {
  const paid = paidCount(base), left = f.playersLeft;
  if (f.stage === 'finalTable') return left > f.stacks.length && left > base.tableSize ? `Bàn cuối nhưng còn ${left} người` : null;
  if (f.stage === 'ftBubble') return null;
  if (f.stage === 'itm') return left > paid ? `Còn ${left} người, ${paid} giải: chưa vào tiền` : null;
  if (left <= paid) return `Còn ${left} người, ${paid} giải: đã vào tiền`;
  if (f.stage === 'bubble' && left > Math.max(paid + 1, Math.round(1.1 * paid))) return `Còn ${left} người, ${paid} giải: chưa tới bubble (bubble là còn ${paid + 1})`;
  return f.stage === 'early' && left <= 1.5 * paid ? `Còn ${left} người, ${paid} giải: đã gần bubble, nên chọn giai đoạn khác để tính ICM` : null;
}

/** The shover a BB hero starts with: the closest seat before with a push/fold stack, else the SB. The BB never opens. */
export function defaultVillain(stacks: readonly number[]): number {
  const bb = stacks.length - 1;
  for (let i = bb - 1; i >= 0; i--) if (stacks[i] > 0 && (i === bb - 1 ? Math.min(stacks[i], stacks[bb]) : stacks[i]) <= MAX_BB) return i;
  return bb - 1;
}

/** The shover of a hero at `hero`: the one picked if he acts before the hero, else none (a BB hero gets the default one). */
export function shoverFor(stacks: readonly number[], hero: number, villain: number | null): number | null {
  if (villain !== null && villain >= 0 && villain < hero) return villain;
  return hero === stacks.length - 1 ? defaultVillain(stacks) : null;
}

/** The form with n seats: seats are added / removed at the front (early positions), the hero and shover keep theirs. */
export function resizeSpot(base: TournamentSettings, f: SpotForm, n: number): SpotForm {
  const d = n - f.stacks.length;
  const grow = <T,>(xs: T[], fill: T) => (d > 0 ? [...Array<T>(d).fill(fill), ...xs] : xs.slice(-d));
  const hero = Math.max(0, f.hero + d);
  const stacks = grow(f.stacks, 15);
  const villain = shoverFor(stacks, hero, f.villain === null ? null : f.villain + d);
  return {
    ...f, stacks, ...(f.bounties ? { bounties: grow(f.bounties, meanBounty(base, f)) } : {}), hero, villain,
    ...(f.stage === 'finalTable' || f.stage === 'ftBubble' || f.playersLeft < n || f.playersLeft <= f.stacks.length ? stageDefaults(base, f.stage, n) : {}),
  };
}

/** Stacks of a new spot as multiples of the stage average (a mixed table, QA P-9). */
const NEW_STACKS = [0.8, 1.3, 0.5, 1, 0.6, 1.5, 0.7, 1.1, 0.9];

/** A new spot: the settings' own table when it has stacks, else a mixed table with the hero on the button at 10bb. */
export function newSpot(base: TournamentSettings): SpotForm {
  if (base.stacks && base.stacks.length >= 2) return spotOf(base, {});
  const n = base.tableSize;
  const hero = Math.max(0, n - 3);
  const avg = Math.min(60, stageDefaults(base, base.stage, n).avgStackBb);
  const stacks = NEW_STACKS.slice(0, n).map((x) => Math.max(MIN_BB, Math.round(x * avg)));
  stacks[hero] = 10;
  return restageSpot(base, { ...stageDefaults(base, base.stage, n), stacks, hero, villain: null }, base.stage);
}

/** Base config of a new spot (spotConfig fills the rest). */
export const newSpotConfig = (base: TournamentSettings): DrillConfig => ({
  stage: drillStageOf(base.stage), tableSize: base.tableSize, minBb: 5, maxBb: 15, stacks: 'field', nodes: ['open'],
  pko: hasBounty(base.eventType), model: 'auto', hardShare: DEFAULT_HARD_SHARE, source: 'table', rotate: false,
});
