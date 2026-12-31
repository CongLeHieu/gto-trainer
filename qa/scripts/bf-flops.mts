// Aggregates over the solved flops: node frequencies by path. DIR=... SPOTS=... 
import { readFileSync, readdirSync } from 'node:fs'; import { decodeFlop } from '../../src/lib/play/flopSet';
import { rankOf, suitOf, cardToString } from '../../src/lib/cards'; import { evaluate, categoryOf } from '../../src/lib/evaluator';
export const DIR = process.env.DIR ?? 'public/flops/qa';
export const load = (pre: string) => readdirSync(DIR).filter((f) => f.startsWith(pre + '-')).sort().map((f) => { const j = JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')); return { name: f.slice(0, -5), file: j, s: decodeFlop(j, [0, 1, 2, 3] as any) }; });
export type S = ReturnType<typeof load>[0]['s'];
// combo weights with card removal against opp reach
export function eff(s: S, p: 0 | 1, own: Float64Array | number[], opp: ArrayLike<number>) { const H = s.sol.hands[p], O = s.sol.hands[1 - p]; const by = new Float64Array(52); let T = 0; const same = new Map<number, number>();
  O.forEach((h, i) => { T += opp[i]; by[h.cards[0]] += opp[i]; by[h.cards[1]] += opp[i]; same.set(Math.min(...h.cards) * 52 + Math.max(...h.cards), opp[i]); });
  return H.map((h, i) => own[i] * (T - by[h.cards[0]] - by[h.cards[1]] + (same.get(Math.min(...h.cards) * 52 + Math.max(...h.cards)) ?? 0))); }
export const w0 = (s: S) => s.sol.hands.map((h) => h.map((x) => x.weight)) as [number[], number[]];
export const lab = (s: S, a: any) => a.kind === 'bet' ? 'b' + Math.round(100 * a.to / s.pot) : a.kind === 'allin' ? 'jam' : a.kind;
export interface N { id: number; path: string; p: 0 | 1; reach: [number[], number[]]; acts: string[]; fr: number[]; w: number[] }
export function walk(s: S): Record<string, N> { const out: Record<string, N> = {}; const go = (id: number, path: string, reach: [number[], number[]]) => { const n: any = s.sol.nodes[id]; if (!n || n.type !== 'decision') return; const p = n.player as 0 | 1, nh = s.sol.hands[p].length; const w = eff(s, p, reach[p], reach[1 - p]); const T = w.reduce((a, b) => a + b, 0); const acts = n.actions.map((a: any) => lab(s, a));
    out[path] = { id, path, p, reach, acts, w, fr: acts.map((_: any, a: number) => w.reduce((x, y, h) => x + y * n.strategy[a * nh + h], 0) / (T || 1)) };
    n.actions.forEach((a: any, i: number) => { const r = [reach[0], reach[1]] as [number[], number[]]; r[p] = reach[p].map((x, h) => x * n.strategy[i * nh + h]); go(a.child, path + '/' + acts[i], r); }); };
  go(0, '', w0(s)); return out; }
export const tex = (f: number[]) => { const r = f.map(rankOf).sort((a, b) => b - a), su = new Set(f.map(suitOf)).size; return { r, hi: r[0], paired: new Set(r).size < 3, trips: new Set(r).size === 1, su }; };
export const board = (f: number[]) => f.slice().sort((a, b) => b - a).map(cardToString).join('');
const DRAW = (c: number[]) => { const su = [0, 0, 0, 0]; c.forEach((x) => su[suitOf(x)]++); return Math.max(...su); };
export function cat(h: number[], f: number[]): string { const all = [...h, ...f], c = categoryOf(evaluate(all as any)); const r = f.map(rankOf).sort((a, b) => b - a), a = h.map(rankOf).sort((x, y) => y - x); const pp = a[0] === a[1]; const bp = new Set(r).size < 3;
  if (['Straight', 'Flush', 'Full house', 'Quads', 'Straight flush'].includes(c)) return 'monster'; if (c === 'Trips') return 'set/trips';
  if (c === 'Two pair' && !bp) return 'two pair';
  const fd = DRAW(all) === 4 && Math.max(...[0, 1, 2, 3].map((s) => f.filter((x) => suitOf(x) === s).length)) < 4 && h.some((x) => all.filter((y) => suitOf(y) === suitOf(x)).length === 4);
  if (pp) return a[0] > r[0] ? 'overpair' : a[0] > r[1] ? 'pp2' : 'pplow';
  if (a.includes(r[0]) && !(bp && r[0] === r[1])) { const k = a.find((x) => x !== r[0])!; return k >= 9 ? 'top pair good' : 'top pair weak'; }
  if (a.some((x) => r.includes(x))) return 'mid/low pair'; if (fd) return 'flush draw';
  const m = [...new Set(all.map(rankOf))]; const set = new Set(m); if (set.has(12)) set.add(-1); let outs = 0; for (let x = 0; x < 13; x++) { if (set.has(x)) continue; const t = new Set(set); t.add(x); if (x === 12) t.add(-1); for (let lo = -1; lo <= 8; lo++) if ([0, 1, 2, 3, 4].every((d) => t.has(lo + d))) { outs++; break; } } 
  if (outs >= 2) return 'oesd'; if (outs === 1) return 'gutshot'; return a[0] === 12 ? 'A high' : a[0] > r[0] && a[1] > r[0] ? '2 overs' : 'air'; }
const pc = (x: number) => (100 * x).toFixed(0);
if (process.env.RUN) for (const pre of (process.env.SPOTS ?? 'btn40-srp,btn40-3bp,co30-srp,co30-3bp,sb25-srp,sb25-3bp,sb25-limp,sb25-iso,btn20-srp,btn20-3bp').split(',')) { const L = load(pre); const agg: Record<string, Record<string, number[]>> = {}; const W = L.map((x) => walk(x.s));
  console.log(`\n### ${pre} n=${L.length} pot ${L[0].s.pot} stack ${L[0].s.stack} maxExpl ${Math.max(...L.map((x) => x.file.exploitability))} OOP ev share ${(L.reduce((a, x) => a + x.file.ev[0], 0) / L.length / L[0].s.pot * 100).toFixed(1)} IP ${(L.reduce((a, x) => a + x.file.ev[1], 0) / L.length / L[0].s.pot * 100).toFixed(1)}`);
  for (const [i, t] of W.entries()) for (const n of Object.values(t)) { const reachShare = 1; n.acts.forEach((a, k) => ((agg[`${n.path || '(root)'} P${n.p}`] ??= {})[a] ??= []).push(n.fr[k])); }
  for (const [k, v] of Object.entries(agg)) if (k.split('/').length <= (process.env.DEEP ? 9 : 4)) console.log(`${k}: ` + Object.entries(v).map(([a, x]) => `${a} ${pc(x.reduce((p, q) => p + q, 0) / x.length)}`).join(' '));
  if (process.env.BOARDS) L.forEach((x, i) => { const t = W[i]; const f = (p: string) => t[p] ? t[p].acts.map((a, k) => a + ' ' + pc(t[p].fr[k])).join(' ') : ''; const small = Object.keys(t).filter((p) => /^\/check\/b\d+$/.test(p)); console.log(`${board(x.s.flop)} | root ${f('')} | IP ${f('/check')} | ${small.map((p) => p.slice(6) + ': ' + f(p)).join(' | ')}`); });
}
