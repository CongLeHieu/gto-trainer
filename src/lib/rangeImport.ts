// Ranges tab, one-click import of a tournament range (B-81, docs/specs/B-81.md): the defaults derived from the
// tournament settings, the action options of a preflop node, the grid weights of an import and its texts. Pure; the
// form and the requests are in components/RangeImport.tsx.
import { positionLabels } from './chips';
import { fmtBb } from './format';
import { clamp } from './num';
import { CHART_GRID, CHART_MAX, CHART_MIN } from './nashChart';
import { PfAction, PreflopGame, preflopSizes } from './preflop';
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

export type NashKind = 'push' | 'call';

/** Nash chart choice: `opener` = the pusher (push) or the shover (call); `caller` is used by call charts only. */
export interface NashChoice { kind: NashKind; opener: number; caller: number; stack: number }

/** Preflop choice of the import form: a node (positions counted from the BB, as Preflop Study) and an action option. */
export type PreflopImportChoice = PreflopChoice & { action: number };

/** Seats of a Nash chart kind for the settings hero (position): push = the hero (BB → SB); call = the hero (UTG → BB) vs his default shover. */
export function nashSeats(n: number, kind: NashKind, hero: number): Pick<NashChoice, 'opener' | 'caller'> {
  if (kind === 'push') return { opener: clamp(hero, 0, n - 2), caller: n - 1 };
  const caller = hero === 0 ? n - 1 : hero;
  return { opener: defaultOpenerOf(n, 'vsJam', caller), caller };
}

/** The preflop node of a choice with every position explicit (opener null on RFI). */
export function explicitChoice(n: number, kind: PreflopNodeKind, heroDefault: number, stackBb: number): PreflopImportChoice {
  const node = preflopNode(n, { kind, heroFromBb: null, openerFromBb: null }, heroDefault);
  return { stackBb, kind, heroFromBb: n - 1 - node.hero, openerFromBb: kind === 'rfi' ? null : n - 1 - node.opener, action: 0 };
}

/** The form's defaults for the tournament settings, and the notes about the settings stack (short: < 15bb, deep: > 20bb). */
export function importDefaults(s: TournamentSettings): { preflop: PreflopImportChoice; nash: NashChoice; notes: { short: boolean; deep: boolean } } {
  const n = s.tableSize;
  const hero = settingsHeroPosition(s, n);
  const stack = heroStackBb(s);
  const bb = hero === n - 1;
  const preflop = explicitChoice(n, bb ? 'vsRaise' : 'rfi', hero, PF_QUICK_STACKS[nearestGridStack(clamp(stack, PF_MIN_STACK, PF_MAX_STACK))]);
  const kind: NashKind = bb ? 'call' : 'push';
  const nash = { kind, ...nashSeats(n, kind, hero), stack: clamp(Math.round(stack * 2) / 2, CHART_MIN, CHART_MAX) };
  return { preflop, nash, notes: { short: stack < PF_MIN_STACK, deep: stack > PF_PUSHFOLD_MAX } };
}

/** One "Hành động" option: its label and the node actions it adds up. */
export interface ImportOption { label: string; picks: PfAction[] }

/**
 * The action options of a node. RFI: Open (raise + all-in), Raise, All-in. Facing a raise: Defend (every non-fold
 * action), then each one; only the BB flats in the model, and 3-bet exists only when its size fits the stack. Facing
 * an all-in: Call.
 */
export function preflopImportActions(game: PreflopGame, node: PreflopNode): ImportOption[] {
  if (node.kind === 'rfi') return [{ label: 'Open (Raise + All-in)', picks: ['raise', 'allin'] }, { label: 'Raise', picks: ['raise'] }, { label: 'All-in', picks: ['allin'] }];
  if (node.kind === 'vsJam') return [{ label: 'Call', picks: ['call'] }];
  const acts: PfAction[] = [];
  if (node.hero === game.n - 1) acts.push('call');
  if (preflopSizes(game, node.opener).threeBet[node.hero] !== null) acts.push('raise');
  acts.push('allin');
  const label = (a: PfAction) => actionLabel('vsRaise', a);
  const all = { label: `Defend (${acts.map(label).join(' + ')})`, picks: acts };
  return acts.length === 1 ? [all] : [all, ...acts.map((a) => ({ label: label(a), picks: [a] }))];
}

/**
 * Grid weights of an import: per class the summed frequency of the picked actions, rounded to 0.01 (so Lưới → text →
 * lưới round-trips; below 0.5% becomes 0), within [0, 1]. Actions the node does not have add nothing.
 */
export function preflopImportWeights(r: Pick<PreflopReport, 'actions' | 'freq'>, picks: readonly PfAction[]): number[] {
  const rows = picks.map((a) => r.actions.indexOf(a)).filter((i) => i >= 0).map((i) => r.freq[i]);
  return Array.from({ length: N }, (_, h) => clamp(Math.round(rows.reduce((s, f) => s + f[h], 0) * 100 + 1e-9) / 100, 0, 1));
}

/** "BTN open (RFI) — 25bb — chipEV · Open (Raise + All-in) · Dữ liệu tính sẵn" (+ " · {grid note}" when solved instead). */
export function preflopCaption(
  r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'openSize'>, option: string, source: PreflopSource, gridNote?: PreflopGridNote,
): string {
  return `${nodeTitle(r)} · ${option} · ${PF_SOURCE[source].label}${gridNote ? ` · ${gridNoteText(gridNote)}` : ''}`;
}

/** Extra line of a facing node whose opener range is (almost) empty or very narrow; else null. */
export function preflopImportNote(r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'rare' | 'narrow' | 'openerFreq'>): string | null {
  const opener = r.labels[r.node.opener];
  if (r.rare) return `${opener} gần như không ${r.node.kind === 'vsRaise' ? 'open raise' : 'shove'} ở ${fmtBb(r.stackBb)}bb (< 0.1% tay) — range này hiếm khi dùng tới.`;
  if (r.narrow) return `Range của ${opener} rất hẹp (${(r.openerFreq * 100).toFixed(1)}% tay).`;
  return null;
}

/** "Nash chart 9-max · BB ante 1bb — UTG shove khi được fold tới — 10bb — chipEV" / "… — BB call vs SB shove — 10bb — chipEV". */
export function nashCaption(setup: { n: number; ante: Ante }, c: NashChoice): string {
  const labels = positionLabels(setup.n);
  const spot = c.kind === 'push' ? `${labels[c.opener]} shove khi được fold tới` : `${labels[c.caller]} call vs ${labels[c.opener]} shove`;
  return `Nash chart ${tableLabel(setup.n)} · ${anteLabel(setup.ante)} — ${spot} — ${fmtBb(c.stack)}bb — chipEV`;
}

/** What an import is named after (the "Tên range" suggestion and the confirmation). */
export type ImportSpot =
  | { source: 'preflop'; n: number; node: PreflopNode; stackBb: number; action: number; picks: readonly PfAction[] }
  | { source: 'nash'; n: number; choice: NashChoice };

const VERB: Record<PfAction, string> = { fold: 'fold', call: 'call', raise: 'raise', allin: 'all-in' };

/** Short name, ≤ 100 characters: "BTN open 25bb", "BB defend vs BTN 25bb", "BB call vs SB shove 25bb", "BTN shove 12bb (Nash)", "BB call vs SB shove 10bb (Nash)". */
export function importName(spot: ImportSpot): string {
  const labels = positionLabels(spot.n);
  let name: string;
  if (spot.source === 'nash') {
    const c = spot.choice;
    name = `${c.kind === 'push' ? `${labels[c.opener]} shove` : `${labels[c.caller]} call vs ${labels[c.opener]} shove`} ${fmtBb(c.stack)}bb (Nash)`;
  } else {
    const { node, action, picks } = spot;
    const hero = labels[node.hero], opener = labels[node.opener], s = `${fmtBb(spot.stackBb)}bb`;
    if (node.kind === 'vsJam') name = `${hero} call vs ${opener} shove ${s}`;
    else if (node.kind === 'rfi') name = `${hero} ${action === 0 ? 'open' : VERB[picks[0]]} ${s}`;
    else name = `${hero} ${action === 0 ? 'defend' : picks[0] === 'raise' ? '3-bet' : VERB[picks[0]]} vs ${opener} ${s}`;
  }
  return name.slice(0, 100);
}
