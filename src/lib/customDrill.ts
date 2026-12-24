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
  DEFAULT_HARD_SHARE, DrillConfig, drillConfigErrors, drillMode, drillPko, DrillModel, drillStageOf, DRILL_STAGES, DRILL_STAGE_LABELS, MAX_BB, MIN_BB, modeLabel,
  OPEN_SHOVE_MAX_BB, PUSH_FOLD_MAX_BB, tableConfigErrors, toSeatOrder,
} from './drill';
import { NO_NODE, tablePko, tablePlan } from './drillTable';
import { parseRange } from './hands';
import { isInt, isNum, isObject } from './num';
import { positionLabels, seatOrder, settingsSeatOrder } from './pushfoldMulti';
import {
  hasBounty, readStoredSettings, serializeSettings, Stage, STAGE_LABELS, summarize, TABLE_SIZES, tableLabel, TournamentSettings, validateSettings, withStage, withTableSize,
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
export type DrillKind = 'spot' | 'table' | 'random';

export const NAME_MAX = 60;
export const NOTE_MAX = 300;
export const HANDS_MAX = 1500;
/** Drills kept per device / account. */
export const DRILLS_MAX = 100;
/** Longest link payload (characters): browsers and chat apps cut longer URLs. Only long pasted payout tables pass it. */
export const LINK_MAX = 16000;
export const DRILL_VERSION = 1;

export const kindOf = (c: DrillConfig): DrillKind =>
  c.source === 'random' ? 'random' : !c.rotate && c.nodes.length === 1 && (c.nodes[0] === 'open' || c.villain !== undefined) ? 'spot' : 'table';

// ---------------------------------------------------------------------------------------------
// Reading and writing
// ---------------------------------------------------------------------------------------------

/** The stored / linked form of a drill (jsonb of custom_drills.data). */
export interface DrillPayload { v: number; name: string; note?: string; settings: unknown; config: DrillConfig }

const SETTINGS_KEYS: (keyof TournamentSettings)[] = [
  'site', 'tableSize', 'ante', 'eventType', 'speed', 'fieldSize', 'payoutPreset', 'payouts', 'seats', 'stage', 'playersLeft', 'startingStackBb', 'avgStackBb',
  'heroSeat', 'buttonSeat', 'stacks', 'bounties', 'bounty', 'open',
];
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
    ...(hands?.trim() ? { hands: hands.trim() } : {}),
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
    return parseRange(text).some((f) => f > 0) ? null : 'Danh sách tay trống';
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
  if (c.source === 'random') return [...drillConfigErrors(c, settings), ...posErrors(c)];
  const conf = tableConfigErrors(c);
  if (conf.length) return conf;
  const plan = tablePlan(settings, c);
  if (plan.errors[0]?.startsWith(NO_NODE)) return kindOf(c) === 'spot' ? [spotReason(d, plan.game!.stacks, plan.hero)] : c.rotate && plan.rotation > 0 ? [] : plan.errors;
  return plan.errors;
}

/** Hero positions that no enabled node type can reach: the BB never opens, the first seat never faces a shove. */
function posErrors(c: DrillConfig): string[] {
  if (!c.heroPos) return [];
  const labels = positionLabels(c.tableSize);
  const at = c.heroPos.map((l) => labels.indexOf(l)).filter((i) => i >= 0);
  if (!at.length) return ['Vị trí đã chọn không có ở bàn này'];
  if (!c.nodes.includes('call') && at.every((i) => i === labels.length - 1)) return ['BB không có lượt open shove: chọn thêm vị trí hoặc bật Gặp shove'];
  if (!c.nodes.includes('open') && at.every((i) => i === 0)) return [`${labels[0]} không bao giờ gặp shove trước mình: chọn thêm vị trí hoặc bật Open shove`];
  return [];
}

/** Why the builder's spot has no push/fold decision (pushFoldSkip, in the words of the form). */
function spotReason({ config: c }: Pick<CustomDrill, 'config'>, stacks: readonly number[], hero: number): string {
  const labels = positionLabels(stacks.length);
  if (c.nodes[0] === 'call') {
    if (!(c.villain! < hero)) return 'Người shove phải ngồi trước bạn';
    return `${labels[c.villain!]} shove ${stacks[c.villain!]}bb là quá sâu cho push/fold (tối đa ${PUSH_FOLD_MAX_BB}bb)`;
  }
  if (hero === stacks.length - 1) return 'BB không có lượt open shove: chọn người shove trước bạn';
  return `Open shove ở ${labels[hero]} quá sâu: UTG–CO chỉ luyện khi stack hiệu dụng ≤ ${OPEN_SHOVE_MAX_BB}bb, BTN / SB ≤ ${PUSH_FOLD_MAX_BB}bb`;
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
      parts.push(f.villain === null ? `${hero}: shove hay fold` : `${hero} gặp ${labels[f.villain]} shove ${bbText(f.stacks[f.villain])}`);
    } else parts.push('Bàn theo từng ghế', nodesText(c));
    parts.push(`bàn ${f.stacks.length} người`, STAGE_LABELS[s.stage]);
  }
  // "GGPoker · 8-max · PKO · 1,000 người": the event and the field; the model label already names PKO.
  const model = modeLabel(drillMode({ model: c.model, stage }), stage, pko);
  const [, , event, field] = summarize(s).split(' · ');
  parts.push(model, ...(model.endsWith(event) ? [] : [event]), field);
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
  const left = stage === 'finalTable' ? n : stage === 'ftBubble' ? n + 1 : s.playersLeft;
  return { stage, playersLeft: Math.min(base.fieldSize, Math.max(n, left)), avgStackBb: s.avgStackBb };
}

/** The form with n seats: seats are added / removed at the front (early positions), the hero and shover keep theirs. */
export function resizeSpot(base: TournamentSettings, f: SpotForm, n: number): SpotForm {
  const d = n - f.stacks.length;
  const grow = <T,>(xs: T[], fill: T) => (d > 0 ? [...Array<T>(d).fill(fill), ...xs] : xs.slice(-d));
  const hero = Math.max(0, f.hero + d);
  const villain = f.villain === null || f.villain + d < 0 ? null : f.villain + d;
  return {
    ...f, stacks: grow(f.stacks, 15), ...(f.bounties ? { bounties: grow(f.bounties, 1) } : {}), hero, villain,
    ...(f.stage === 'finalTable' || f.stage === 'ftBubble' || f.playersLeft < n ? stageDefaults(base, f.stage, n) : {}),
  };
}

/** A new spot: the settings' own table when it has stacks, else 15bb each with the hero on the button at 10bb. */
export function newSpot(base: TournamentSettings): SpotForm {
  if (base.stacks && base.stacks.length >= 2) return spotOf(base, {});
  const n = base.tableSize;
  const hero = Math.max(0, n - 3);
  const stacks = Array<number>(n).fill(15);
  stacks[hero] = 10;
  return { ...stageDefaults(base, base.stage, n), stacks, hero, villain: null };
}

/** Base config of a new spot (spotConfig fills the rest). */
export const newSpotConfig = (base: TournamentSettings, model: DrillModel = 'auto'): DrillConfig => ({
  stage: drillStageOf(base.stage), tableSize: base.tableSize, minBb: Math.max(MIN_BB, 5), maxBb: Math.min(MAX_BB, 15), stacks: 'field', nodes: ['open'],
  pko: hasBounty(base.eventType), model, hardShare: DEFAULT_HARD_SHARE, source: 'table', rotate: false,
});
