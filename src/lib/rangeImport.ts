// Ranges tab, one-click import of a tournament range (B-81, docs/specs/B-81.md): the defaults derived from the
// tournament settings, the action options of a preflop node, the grid weights of an import and its texts. Pure; the
// form and the requests are in components/RangeImport.tsx.
import { positionLabels } from './chips';
import { fmtBb } from './format';
import { clamp } from './num';
import { HAND_CLASSES } from './hands';
import { CHART_GRID, CHART_MAX, CHART_MIN, ChartRow } from './nashChart';
import { hasLimp, PfAction, PreflopGame, preflopSizes } from './preflop';
import type { PreflopGridNote, PreflopSource } from './preflopService';
import {
  actionLabel, defaultOpenerOf, gridNoteText, nearestGridStack, nodeTitle, PF_MAX_STACK, PF_MIN_STACK, PF_PUSHFOLD_MAX, PF_QUICK_STACKS,
  PF_SOURCE, PreflopChoice, preflopNode, PreflopNode, PreflopNodeKind, PreflopReport, settingsHeroPosition,
} from './preflopStudy';
import { Ante, anteLabel, tableLabel, TournamentSettings } from './tournament';

const N = 169;

/** The settings' stack for the hero (bb): his seat's stack when the settings list stacks, else the average stack. */
export function heroStackBb(s: Pick<TournamentSettings, 'stacks' | 'heroSeat' | 'avgStackBb'>): number {
  const x = s.stacks?.[s.heroSeat - 1];
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : s.avgStackBb;
}

/**
 * The effective stack (bb) the form defaults to (QA B-81 P-3): the hero's stack capped by the largest other stack, the
 * deepest stack he can actually play against (the models use one stack for everybody). Without valid per-seat stacks:
 * the hero's stack (heroStackBb).
 */
export function effectiveStackBb(s: Pick<TournamentSettings, 'stacks' | 'heroSeat' | 'avgStackBb'>): number {
  const hero = heroStackBb(s);
  const others = (s.stacks ?? []).filter((x, i) => i !== s.heroSeat - 1 && typeof x === 'number' && Number.isFinite(x) && x > 0);
  return others.length ? Math.min(hero, Math.max(...others)) : hero;
}

export type NashKind = 'push' | 'call';

/** Nash chart choice: `opener` = the pusher (push) or the shover (call); `caller` is used by call charts only. */
export interface NashChoice { kind: NashKind; opener: number; caller: number; stack: number }

/**
 * Preflop choice of the import form: a node (positions counted from the BB, as Preflop Study) and the key of an action
 * option ('' = the first one). A key, not an index: the options change with the settings (QA B-81 R-7).
 */
export type PreflopImportChoice = PreflopChoice & { action: string };

/** Seats of a Nash chart kind for the settings hero (position): push = the hero (BB → SB); call = the hero (UTG → BB) vs his default shover. */
export function nashSeats(n: number, kind: NashKind, hero: number): Pick<NashChoice, 'opener' | 'caller'> {
  if (kind === 'push') return { opener: clamp(hero, 0, n - 2), caller: n - 1 };
  const caller = hero === 0 ? n - 1 : hero;
  return { opener: defaultOpenerOf(n, 'vsJam', caller), caller };
}

/** The preflop node of a choice with every position explicit (opener null on RFI). */
function explicitChoice(n: number, kind: PreflopNodeKind, heroDefault: number, stackBb: number): PreflopImportChoice {
  const node = preflopNode(n, { kind, heroFromBb: null, openerFromBb: null }, heroDefault);
  return { stackBb, kind, heroFromBb: n - 1 - node.hero, openerFromBb: kind === 'rfi' ? null : n - 1 - node.opener, action: '' };
}

/** The form's defaults for the tournament settings, and the notes about the effective stack (short: < 15bb, deep: > 20bb). */
export function importDefaults(s: TournamentSettings): { preflop: PreflopImportChoice; nash: NashChoice; notes: { short: boolean; deep: boolean } } {
  const n = s.tableSize;
  const hero = settingsHeroPosition(s, n);
  const stack = effectiveStackBb(s);
  const bb = hero === n - 1;
  const preflop = explicitChoice(n, bb ? 'vsRaise' : 'rfi', hero, PF_QUICK_STACKS[nearestGridStack(clamp(stack, PF_MIN_STACK, PF_MAX_STACK))]);
  const kind: NashKind = bb ? 'call' : 'push';
  const nash = { kind, ...nashSeats(n, kind, hero), stack: clamp(Math.round(stack * 2) / 2, CHART_MIN, CHART_MAX) };
  return { preflop, nash, notes: { short: stack < PF_MIN_STACK, deep: stack > PF_PUSHFOLD_MAX } };
}

/** One "Hành động" option: a stable key ('open' / 'defend' / the action), its label and the node actions it adds up. */
export interface ImportOption { key: string; label: string; picks: PfAction[] }

/** The index of the option with key `key`, else 0 (the key is gone or '': the first option). */
export function optionIndex(options: readonly ImportOption[], key: string): number {
  return Math.max(0, options.findIndex((o) => o.key === key));
}

/**
 * The action options of a node. RFI: Open (raise + all-in), Raise, All-in; the SB who may limp also Limp and all three. Facing a raise: Defend (every non-fold
 * action), then each one; only the BB flats in the model, and 3-bet exists only when its size fits the stack. Facing
 * an all-in: Call.
 */
export function preflopImportActions(game: PreflopGame, node: PreflopNode): ImportOption[] {
  if (node.kind === 'rfi') {
    const limp: ImportOption[] = hasLimp(game, node.hero)
      ? [{ key: 'limp', label: 'Limp', picks: ['call'] }, { key: 'play', label: 'Vào pot (Limp + Raise + All-in)', picks: ['call', 'raise', 'allin'] }] : [];
    return [{ key: 'open', label: 'Open (Raise + All-in)', picks: ['raise', 'allin'] }, { key: 'raise', label: 'Raise', picks: ['raise'] }, { key: 'allin', label: 'All-in', picks: ['allin'] }, ...limp];
  }
  if (node.kind === 'vsJam') return [{ key: 'call', label: 'Call', picks: ['call'] }];
  const acts: PfAction[] = [];
  if (node.hero === game.n - 1) acts.push('call');
  if (preflopSizes(game, node.opener).threeBet[node.hero] !== null) acts.push('raise');
  acts.push('allin');
  const label = (a: PfAction) => actionLabel('vsRaise', a);
  const all = { key: 'defend', label: `Defend (${acts.map(label).join(' + ')})`, picks: acts };
  return acts.length === 1 ? [all] : [all, ...acts.map((a) => ({ key: a, label: label(a), picks: [a] }))];
}

/**
 * A non-BB hero facing a raise (QA B-81 P-1): only the BB flats in the model, so his "Defend" is a 3-bet / shove range.
 * Null for the BB and for other nodes.
 */
export function noFlatNote(n: number, node: PreflopNode, defend: ImportOption): string | null {
  if (node.kind !== 'vsRaise' || node.hero === n - 1) return null;
  const parts = defend.picks.map((a) => actionLabel('vsRaise', a)).join(' + ');
  return `Mô hình chỉ cho BB call (flat): với ${positionLabels(n)[node.hero]}, Defend = ${parts}.`;
}

/** Extra line of an import that is empty (QA B-81): the model never takes that action there, so the grid gets 0%. */
export const EMPTY_IMPORT_NOTE = 'Hành động này 0% trong mô hình ở spot này — nạp vào sẽ là lưới trống.';

/**
 * Grid weights of an import: per class the summed frequency of the picked actions, rounded to 0.01 (so Lưới → text →
 * lưới round-trips; below 0.5% becomes 0), within [0, 1]. Actions the node does not have add nothing.
 */
export function preflopImportWeights(r: Pick<PreflopReport, 'actions' | 'freq'>, picks: readonly PfAction[]): number[] {
  const rows = picks.map((a) => r.actions.indexOf(a)).filter((i) => i >= 0).map((i) => r.freq[i]);
  return Array.from({ length: N }, (_, h) => clamp(Math.round(rows.reduce((s, f) => s + f[h], 0) * 100 + 1e-9) / 100, 0, 1));
}

/**
 * "BTN open (RFI) — 25bb — chipEV · Open (Raise + All-in) · Dữ liệu tính sẵn" (+ " · {grid note}" when solved instead).
 * The SB's RFI states its open size ("SB open 3bb (RFI) — …"): it differs from the settings' open size (QA B-81 P-2).
 */
export function preflopCaption(
  r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'openSize'>, option: string, source: PreflopSource, gridNote?: PreflopGridNote,
): string {
  const n = r.labels.length;
  let title = nodeTitle(r);
  if (r.node.kind === 'rfi' && n >= 3 && r.node.hero === n - 2 && Number.isFinite(r.openSize)) title = title.replace(' open (RFI)', ` open ${fmtBb(r.openSize)}bb (RFI)`);
  return `${title} · ${option} · ${PF_SOURCE[source].label}${gridNote ? ` · ${gridNoteText(gridNote)}` : ''}`;
}

/** Extra line of a facing node whose opener range is (almost) empty or very narrow; else null. */
export function preflopImportNote(r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'rare' | 'narrow' | 'openerFreq'>): string | null {
  const opener = r.labels[r.node.opener];
  if (r.rare) return `${opener} gần như không ${r.node.kind === 'vsRaise' ? 'open raise' : 'shove'} ở ${fmtBb(r.stackBb)}bb (< 0.1% tay) — range này hiếm khi dùng tới.`;
  if (r.narrow) return `Range của ${opener} rất hẹp (${(r.openerFreq * 100).toFixed(1)}% tay).`;
  return null;
}

/**
 * "Nash chart 9-max · BB ante 1bb — UTG shove khi được fold tới — 10bb — chipEV" / "… — BB call vs SB shove — 10bb — chipEV"
 * (+ " (người giữa đã fold)" when players sit between the shover and the caller, as the chart title, QA B-81 P-5).
 */
export function nashCaption(setup: { n: number; ante: Ante }, c: NashChoice): string {
  const labels = positionLabels(setup.n);
  const spot = c.kind === 'push' ? `${labels[c.opener]} shove khi được fold tới`
    : `${labels[c.caller]} call vs ${labels[c.opener]} shove${c.caller > c.opener + 1 ? ' (người giữa đã fold)' : ''}`;
  return `Nash chart ${tableLabel(setup.n)} · ${anteLabel(setup.ante)} — ${spot} — ${fmtBb(c.stack)}bb — chipEV`;
}

/**
 * Hands of a Nash chart row that are in at `stack` only at the edge (QA B-81 P-6): in only through an island (not
 * monotone in the stack), or ≈ indifferent at exactly this stack. Their EV is close to 0, but the import paints them
 * 100%. Null when there are none; at most `max` hands are named.
 */
export function nashEdgeNote(row: ChartRow, stack: number, max = 8): string | null {
  const edge = HAND_CLASSES.filter(({ index: h }) => (row.values[h] < stack && (row.islands[h] ?? []).some(([a, b]) => stack >= a && stack <= Math.min(b, CHART_MAX)))
    || (row.values[h] === stack && row.mixed.includes(h))).map((h) => h.label);
  if (!edge.length) return null;
  const shown = edge.slice(0, max).join(', ') + (edge.length > max ? `… (+${edge.length - max})` : '');
  return `Gần ngưỡng / không đơn điệu ở ${fmtBb(stack)}bb: ${shown} — chơi hay fold chênh rất ít.`;
}

/** What an import is named after (the "Tên range" suggestion and the confirmation). */
export type ImportSpot =
  | { source: 'preflop'; n: number; node: PreflopNode; stackBb: number; picks: readonly PfAction[] }
  | { source: 'nash'; n: number; choice: NashChoice };

/** The verb of a facing-a-raise pick set: what the range contains (only the BB flats, QA B-81 P-1). */
function vsRaiseVerb(picks: readonly PfAction[]): string {
  if (picks.includes('call')) return picks.length > 1 ? 'defend' : 'call';
  if (picks.length > 1) return '3-bet/shove';
  return picks[0] === 'raise' ? '3-bet' : 'shove';
}

/**
 * Short name with the table size, ≤ 100 characters (QA B-81 P-1 / P-4): "8-max BTN open 25bb", "8-max BTN open shove
 * 25bb", "8-max BB defend vs BTN open 25bb", "8-max BTN 3-bet/shove vs CO open 25bb", "8-max SB shove vs BTN open 15bb",
 * "8-max BB call vs SB shove 25bb", "8-max BTN open shove 12bb (Nash)", "8-max BB call vs SB shove 10bb (Nash)".
 */
export function importName(spot: ImportSpot): string {
  const labels = positionLabels(spot.n);
  let name: string;
  if (spot.source === 'nash') {
    const c = spot.choice;
    name = `${c.kind === 'push' ? `${labels[c.opener]} open shove` : `${labels[c.caller]} call vs ${labels[c.opener]} shove`} ${fmtBb(c.stack)}bb (Nash)`;
  } else {
    const { node, picks } = spot;
    const hero = labels[node.hero], opener = labels[node.opener], s = `${fmtBb(spot.stackBb)}bb`;
    if (node.kind === 'vsJam') name = `${hero} call vs ${opener} shove ${s}`;
    else if (node.kind === 'rfi') name = `${hero} ${picks.includes('call') ? (picks.length > 1 ? 'limp/raise/shove' : 'limp') : picks.length > 1 ? 'open' : picks[0] === 'raise' ? 'raise' : 'open shove'} ${s}`;
    else name = `${hero} ${vsRaiseVerb(picks)} vs ${opener} open ${s}`;
  }
  return `${tableLabel(spot.n, 'HU')} ${name}`.slice(0, 100);
}

/** The settings an import's result depends on (QA B-81 T-2): when they change, a pending or running import is dropped. */
export function importSettingsKey(s: Pick<TournamentSettings, 'tableSize' | 'heroSeat' | 'buttonSeat' | 'stacks' | 'avgStackBb' | 'ante' | 'open'>): string {
  return JSON.stringify([s.tableSize, s.heroSeat, s.buttonSeat, effectiveStackBb(s), s.ante, s.open]);
}
