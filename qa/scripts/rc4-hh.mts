// Round 4: hands with short seats, as the import grades them (analyzeSpot). npx vite-node qa/scripts/rc4-hh.mts [out file for pasting]
import { readFileSync, writeFileSync } from 'node:fs';
import { parseHand, heroPreflopSpots } from '../../src/lib/handHistory';
import { analyzeSpot, planSpot, scorePreflop } from '../../src/lib/hhAnalysis';
import { preflopReport } from '../../src/lib/preflopStudy';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
let id = 250000000100;
/** 6 seats UTG..BB in bb; bb = 1000 chips; acts: [seat, 'raises'|'calls'|'folds', to bb]. Button is seat 4. */
const hand = (st: number[], hero: number, cards: string, acts: [number, string, number?][]) => {
  const c = (x: number) => Math.round(x * 1000), nm = (p: number) => (p === hero ? 'Hero' : `P${p + 1}`), n = st.length, inv = Array(n).fill(0), out: string[] = [];
  inv[n - 2] = Math.min(0.5, st[n - 2]); inv[n - 1] = Math.min(1, st[n - 1]);
  const left = st.map((s, p) => s - inv[p] - (p === n - 1 ? Math.min(1, Math.max(0, st[n - 1] - 1)) : 0));
  let cur = 1; const folded = new Set<number>();
  for (const [p, a, to] of acts) {
    if (a === 'folds') { out.push(`${nm(p)}: folds`); folded.add(p); continue; }
    const t = a === 'calls' ? Math.min(cur, inv[p] + left[p]) : Math.min(to!, inv[p] + left[p]), add = t - inv[p]; left[p] -= add; inv[p] = t;
    const ai = left[p] < 1e-9 ? ' and is all-in' : '';
    out.push(a === 'calls' ? `${nm(p)}: calls ${c(add)}${ai}` : `${nm(p)}: raises ${c(t - cur)} to ${c(t)}${ai}`); if (t > cur) cur = t;
  }
  const alive = st.map((_, p) => p).filter((p) => !folded.has(p));
  const top = [...inv].sort((a, b) => b - a), win = alive.reduce((a, b) => (inv[b] >= inv[a] ? b : a));
  const back = top[0] - top[1]; let pot = inv.reduce((a, b) => a + b, 0) + Math.min(1, Math.max(0, st[n - 1] - 1));
  if (alive.length === 1 || back > 0) { out.push(`Uncalled bet (${c(back)}) returned to ${nm(win)}`); pot -= back; }
  const btn = n >= 3 ? n - 2 : 1;
  return [`PokerStars Hand #${id++}: Tournament #3900000001, $10+$1 USD Hold'em No Limit - Level X (500/1000) - 2026/12/20 20:00:00 ET`, `Table '3900000001 1' 6-max Seat #${btn} is the button`,
    ...st.map((s, p) => `Seat ${p + 1}: ${nm(p)} (${c(s)} in chips)`), ...(st[n - 1] > 1 ? [`${nm(n - 1)}: posts the ante ${c(Math.min(1, st[n - 1] - 1))}`] : []),
    `${nm(n - 2)}: posts small blind ${c(Math.min(0.5, st[n - 2]))}${st[n - 2] <= 0.5 ? ' and is all-in' : ''}`, `${nm(n - 1)}: posts big blind ${c(Math.min(1, st[n - 1]))}${st[n - 1] <= 2 ? ' and is all-in' : ''}`,
    '*** HOLE CARDS ***', `Dealt to Hero [${cards}]`, ...out, ...(alive.length === 1 ? [`${nm(win)} collected ${c(pot)} from pot`] : []), '*** SUMMARY ***', `Total pot ${c(pot)} | Rake 0`].join('\n');
};
const F = (...p: number[]) => p.map((x) => [x, 'folds'] as [number, string]);
const cases: [string, string][] = [];
const add = (t: string, ...a: Parameters<typeof hand>) => cases.push([t, hand(...a)]);
const B4 = [60, 60, 60, 60, 60, 4], B2 = [40, 40, 40, 40, 40, 2], S3 = [30, 30, 30, 30, 3, 30];
const v = (cards: string, st: number[], to: number | null, x = 'raises') => add(`BTN ${cards} ${x} ${to ?? ''} vs CO open, BB ${st[5]}, others ${st[0]}`, st, 3, cards, [...F(0, 1), [2, 'raises', 2], to === null && x === 'folds' ? [3, 'folds'] : [3, x, to ?? undefined], ...F(4)]);
v('Ah 5h', B4, 60); v('Kh Jh', B4, 60); v('4h 4d', B4, 60); v('Ah Tc', B4, 60); v('Ah Tc', B4, 6); v('Kh Jc', B4, 6); v('Ah Qc', B4, null, 'folds'); v('Ah Kc', B4, null, 'calls');
v('Ah 5h', B2, 40); v('Kh Jh', B2, 40); v('4h 4d', B2, 40); v('Kh Qc', B2, 6); v('Ah Kc', B2, null, 'calls');
add('BTN J4o all-in, SB 3', S3, 3, 'Jh 4c', [...F(0, 1, 2), [3, 'raises', 30], ...F(4)]);
add('BTN A9o fold, SB 3', S3, 3, 'Ah 9c', [...F(0, 1, 2, 3, 4)]);
add('BTN 22 all-in, SB 1.4', [30, 30, 30, 30, 1.4, 30], 3, '2h 2c', [...F(0, 1, 2), [3, 'raises', 30], ...F(4)]);
add('BTN K5o raise, SB 0.8', [30, 30, 30, 30, 0.8, 30], 3, 'Kh 5c', [...F(0, 1, 2), [3, 'raises', 2], ...F(4)]);
add('BB QTo folds to BTN minraise, SB 2', [30, 30, 30, 30, 2, 30], 5, 'Qh Tc', [...F(0, 1, 2), [3, 'raises', 2], ...F(4, 5)]);
add('BTN T5o all-in 14bb, SB 2', [30, 30, 30, 14, 2, 30], 3, 'Th 5c', [...F(0, 1, 2), [3, 'raises', 14], ...F(4)]);
add('HJ calls 72o UTG 2bb', [2, 30, 30, 30, 30, 30], 1, '7h 2c', [[0, 'raises', 2], [1, 'calls'], ...F(2, 3, 4, 5)]);
add('BB 2bb, open, no decision', [30, 30, 30, 30, 30, 2], 5, '7h 2c', [...F(0, 1, 2), [3, 'raises', 2], ...F(4)]);
add('CO 98o raise, BTN 1.5', [30, 30, 30, 1.5, 30, 30], 2, '9h 8c', [...F(0, 1), [2, 'raises', 2], ...F(3, 4)]);
if (process.argv[2]) writeFileSync(process.argv[2], cases.map((c) => c[1]).join('\n\n\n') + '\n');
for (const [t, txt] of cases) try {
  const h = parseHand(txt), sp = heroPreflopSpots(h);
  if (!sp.length) console.log(`${t} => no decision`);
  for (const s of sp) {
    const p: any = planSpot(h, s); let grid = p.reason ?? p.model;
    if (p.model === 'preflop') { const r: any = await svc.get(p.game, p.node.opener), q: any = scorePreflop(p, preflopReport(r, p.node, r.equities)); grid = q.reason ?? `${q.grade} -${q.lossBb.toFixed(2)} best ${q.best}`; }
    const r: any = await analyzeSpot(h, s, { pushFold: async (g: any, nd: any) => { throw new Error('pushfold ' + JSON.stringify(nd)); }, preflop: (g, k) => svc.get(g, k) as any });
    console.log(`${t} => GRID ${grid} || SHOWN ${r.result.reason ?? `${r.result.chosen}: ${r.result.grade} -${r.result.lossBb.toFixed(2)} best ${r.result.best}`} [${r.plan.modelLabel ?? ''}]`);
  }
} catch (e: any) { console.log(t, 'ERR', e.message, e.issues ?? ''); }
