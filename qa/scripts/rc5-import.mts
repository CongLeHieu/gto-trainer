// Round 5: the import's grade for given hands. npx vite-node qa/scripts/rc5-import.mts  (cases below: stacks | hero | cards | actions "seat:raises:to")
import { readFileSync, writeFileSync } from 'node:fs';
import { parseHand, heroPreflopSpots } from '../../src/lib/handHistory';
import { analyzeSpot, planSpot, scorePreflop } from '../../src/lib/hhAnalysis';
import { preflopReport } from '../../src/lib/preflopStudy';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
let id = +(process.env.ID ?? 250000001100);
export const hand = (st: number[], hero: number, cards: string, acts: [number, string, number?][]) => {
  const c = (x: number) => Math.round(x * 1000), n = st.length, nm = (p: number) => (p === hero ? 'Hero' : `P${p + 1}`), inv = Array(n).fill(0), out: string[] = [];
  inv[n - 2] = Math.min(0.5, st[n - 2]); inv[n - 1] = Math.min(1, st[n - 1]); const ante = Math.min(1, Math.max(0, st[n - 1] - 1));
  const left = st.map((s, p) => s - inv[p] - (p === n - 1 ? ante : 0)); let cur = 1; const folded = new Set<number>();
  for (const [p, a, to] of acts) {
    if (a === 'folds') { out.push(`${nm(p)}: folds`); folded.add(p); continue; }
    const t = a === 'calls' ? Math.min(cur, inv[p] + left[p]) : Math.min(to!, inv[p] + left[p]), add = t - inv[p]; left[p] -= add; inv[p] = t; const ai = left[p] < 1e-9 ? ' and is all-in' : '';
    out.push(a === 'calls' ? `${nm(p)}: calls ${c(add)}${ai}` : `${nm(p)}: raises ${c(t - cur)} to ${c(t)}${ai}`); if (t > cur) cur = t;
  }
  const alive = st.map((_, p) => p).filter((p) => !folded.has(p)), top = [...inv].sort((a, b) => b - a), win = alive.reduce((a, b) => (inv[b] >= inv[a] ? b : a)), back = top[0] - top[1]; let pot = inv.reduce((a, b) => a + b, 0) + ante;
  if (alive.length === 1 || back > 0) { out.push(`Uncalled bet (${c(back)}) returned to ${nm(win)}`); pot -= back; }
  return [`PokerStars Hand #${id++}: Tournament #3900000001, $10+$1 USD Hold'em No Limit - Level X (500/1000) - 2026/12/20 20:00:00 ET`, `Table '3900000001 1' ${n > 6 ? 9 : 6}-max Seat #${n - 2} is the button`,
    ...st.map((s, p) => `Seat ${p + 1}: ${nm(p)} (${c(s)} in chips)`), ...(ante ? [`${nm(n - 1)}: posts the ante ${c(ante)}`] : []), `${nm(n - 2)}: posts small blind ${c(Math.min(0.5, st[n - 2]))}`, `${nm(n - 1)}: posts big blind ${c(Math.min(1, st[n - 1]))}${st[n - 1] <= 2 ? ' and is all-in' : ''}`,
    '*** HOLE CARDS ***', `Dealt to Hero [${cards}]`, ...out, ...(alive.length === 1 ? [`${nm(win)} collected ${c(pot)} from pot`] : []), '*** SUMMARY ***', `Total pot ${c(pot)} | Rake 0`].join('\n');
};
const C: Record<string, string> = { KJs: 'Kh Jh', ATo: 'Ah Tc', A5s: 'Ah 5h', '55': '5h 5c', AKo: 'Ah Kc', AQo: 'Ah Qc', KTs: 'Kh Th', JTs: 'Jh Th', KK: 'Kh Kc', AA: 'Ah Ac', K2o: 'Kh 2c', T5s: 'Th 5h', J2s: 'Jh 2h', Q8o: 'Qh 8c', K9o: 'Kh 9c', '72o': '7h 2c', K5o: 'Kh 5c', QJo: 'Qh Jc', T9s: 'Th 9h', '98s': '9h 8h', '22': '2h 2c', A9o: 'Ah 9c', K9s: 'Kh 9h', '82o': '8h 2c', '32o': '3h 2c', J8o: 'Jh 8c', T7o: 'Th 7c', Q5o: 'Qh 5c', K4o: 'Kh 4c', K9o_: 'Kh 9c', QJs: 'Qh Jh', AKs: 'Ah Kh', QQ: 'Qh Qc', AQs: 'Ah Qh', JJ: 'Jh Jc', '44': '4h 4c', A8o: 'Ah 8c', J5o: 'Jh 5c' };
const [stArg, heroArg, actArg, cardsArg, file] = process.argv.slice(2), st = stArg.split(',').map(Number), hero = +heroArg, acts = actArg.split(' ').map((x) => { const [p, a, t] = x.split(':'); return [+p, ({ f: 'folds', c: 'calls', r: 'raises' } as any)[a], t ? +t : undefined] as [number, string, number?]; }), texts: string[] = [];
for (const l of cardsArg.split(',')) { const txt = hand(st, hero, C[l], acts); texts.push(txt); const h = parseHand(txt);
  for (const s of heroPreflopSpots(h)) { const p: any = planSpot(h, s); let grid = p.reason ?? p.model;
    if (p.model === 'preflop') { const r: any = await svc.get(p.game, p.node.opener), q: any = scorePreflop(p, preflopReport(r, p.node, r.equities)); grid = q.reason ?? `${q.grade} ${q.lossBb.toFixed(2)} best ${q.best}`; }
    const r: any = await analyzeSpot(h, s, { pushFold: async () => { throw new Error('pushfold'); }, preflop: (g: any, k: any) => svc.get(g, k) as any } as any), x = r.result;
    console.log(`[${st}] hero ${hero} ${actArg} ${l} => GRID ${grid} || SHOWN ${x.reason ?? `${x.chosen}: ${x.grade} ${x.lossBb.toFixed(2)} best ${x.best} | ${x.notes?.join(' / ').slice(0, 260)}`}`); } }
if (file) writeFileSync(file, texts.join('\n\n\n') + '\n', { flag: 'a' });
