// poker-critic, round cold-calls: loads shipped grid reports and prints compact ranges.
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { preflopReport, PreflopNode, PreflopNodeKind, callNode, isCallKind, isOpenerHero } from '../../src/lib/preflopStudy';
import { usableReport, dealable, pfLosses, scorePreflop } from '../../src/lib/drillPreflop';
export const m = shippedTieMatrix();
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
export const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
export const LAB: Record<number, string[]> = { 8: ['UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'], 9: ['UTG', 'UTG1', 'UTG2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'], 2: ['SB', 'BB'], 6: ['LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'] };
export const game = (n: number, s: number, open = 2, extra = {}) => ({ n, stackBb: s, ante: { type: 'bb', amount: 1 }, openBb: open, ...extra }) as any;
const cache = new Map<string, any>();
export async function sub(n: number, s: number, k: number, open = 2, extra = {}) { const key = [n, s, k, open, JSON.stringify(extra)].join(); let r = cache.get(key); if (!r) { r = await svc.get(game(n, s, open, extra), k); if (cache.size > 6) cache.delete(cache.keys().next().value!); cache.set(key, r); } return r; }
export const nodeOf = (kind: PreflopNodeKind, k: number, j: number, c?: number): PreflopNode => kind === 'rfi' ? { kind, hero: k, opener: k } : isCallKind(kind) ? callNode(kind as any, k, c!, j) : isOpenerHero(kind) ? { kind, hero: k, opener: k, responder: j } : { kind, hero: j, opener: k };
export const H = (l: string) => HAND_CLASSES.findIndex((x) => x.label === l);
export const pct = (f: ArrayLike<number>, reach?: ArrayLike<number> | null) => { let a = 0, b = 0; HAND_CLASSES.forEach((h, i) => { const w = h.combos.length * (reach ? reach[i] : 1); a += w * f[i]; b += w; }); return 100 * a / b; };
const R = 'AKQJT98765432';
export function rng(f: (h: number) => number): string { // hands >= 50%, marks 15-50% with ~
  const out: string[] = [];
  const seq = (labs: string[], plusTop: string) => { let i = 0; while (i < labs.length) { if (f(H(labs[i])) < 0.5) { if (f(H(labs[i])) >= 0.15) out.push(labs[i] + '~'); i++; continue; } let j = i; while (j + 1 < labs.length && f(H(labs[j + 1])) >= 0.5) j++; out.push(i === j ? labs[i] : i === 0 && plusTop ? labs[j] + '+' : `${labs[i]}-${labs[j]}`); i = j + 1; } };
  seq([...R].map((r) => r + r), '+');
  for (const t of ['s', 'o']) for (let a = 0; a < 12; a++) seq([...R].slice(a + 1).map((r) => R[a] + r + t), '+');
  return out.join(' ') || '-';
}
export { HAND_CLASSES, preflopReport, usableReport, dealable, pfLosses, scorePreflop };
