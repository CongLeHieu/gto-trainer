// Graded answers of the preflop drill against a normal player's answer (own lists, conservative: only plays a strong
// tournament player makes without thinking). Prints hands dealt where a normal answer costs >= LIM bb.
import { sub, nodeOf, usableReport, dealable, pfLosses, LAB, HAND_CLASSES, scorePreflop } from './cc-critic-lib.mts';
import { parseRange } from '../../src/lib/hands';
const set = (s: string): Set<number> => { const p: any = parseRange(s); const v = Array.from(p.weights ?? p) as any[]; const out = new Set<number>(); if (v.length === 169) v.forEach((x, i) => { if (x > 0) out.add(i); }); else for (const t of s.split(',')) (Array.from((parseRange(t) as any)) as number[]).forEach((x, i) => { if (x > 0) out.add(i); }); return out; };
type Rule = [string, string, string[]]; // name, hands, normal answers
const RFI: Record<string, [string, string]> = { // must open, must fold
  UTG: ['77+,A9s+,A5s-A4s,KTs+,QTs+,JTs,AJo+,KQo', '32s,42s,52s,62s,72s,82s,92s,T2s-T6s,J2s-J5s,Q2s-Q5s,K2s-K4s,A2o-A7o,K2o-K8o,Q2o-Q9o,J2o-J9o,T2o-T9o,92o-98o,82o-87o,72o-76o,65o,64o,54o'],
  LJ: ['66+,A2s+,K9s+,QTs+,J9s+,T9s,ATo+,KJo+', '32s,42s,52s,62s,72s,82s,92s,T2s-T5s,J2s-J5s,Q2s-Q4s,A2o-A6o,K2o-K8o,Q2o-Q8o,J2o-J8o,T2o-T8o,92o-98o,82o-87o,72o-76o,65o,54o'],
  CO: ['44+,A2s+,K7s+,Q8s+,J8s+,T8s+,98s,87s,A8o+,KTo+,QTo+,JTo', '32s,42s,52s,62s,72s,82s,92s,T2s-T4s,J2s-J3s,K2o-K6o,Q2o-Q7o,J2o-J7o,T2o-T7o,92o-97o,82o-86o,72o-75o,64o'],
  BTN: ['22+,A2s+,K4s+,Q6s+,J7s+,T7s+,97s+,87s,76s,65s,A2o+,K8o+,Q9o+,J9o+,T9o', '32s,42s,52s,62s,72s,82s,92s,K2o-K3o,Q2o-Q4o,J2o-J5o,T2o-T5o,92o-95o,82o-84o,72o-74o,62o,63o,52o,42o,32o'] };
const lim = +(process.env.LIM ?? 0.1), n = 8, L = LAB[8]; const seen: string[] = [];
const tally = { rows: 0 };
async function check(kind: any, s: number, k: number, j: number, rules: Rule[], c?: number) {
  const res = await sub(n, s, k); const node = nodeOf(kind, k, j, c); const u = usableReport(res, node, res.equities); if (!u) return; const r: any = u.r; const lines: string[] = [];
  for (const [name, hands, ans] of rules) { const bad: string[] = []; for (const h of set(hands)) { if (!dealable(r, h)) continue; const L0 = pfLosses(r, h).loss; const ok = ans.map((a) => r.actions.indexOf(a)).filter((i: number) => i >= 0); if (!ok.length) continue;
      const best = ok.reduce((a: number, b: number) => (L0[a] <= L0[b] ? a : b)); if (L0[best] >= lim) { const sc = scorePreflop(r, h, best); if (sc.grade === 'best' || sc.grade === 'correct') continue; bad.push(`${HAND_CLASSES[h].label} ${sc.grade[0].toUpperCase()}${L0[best].toFixed(2)}(${r.actions[r.best[h]]})`); tally.rows++; } }
    if (bad.length) lines.push(`   ${name}: ${bad.join(' ')}`); }
  if (lines.length) console.log(`${s}bb ${kind} ${L[k]}${c !== undefined ? '+' + L[c] : ''}/${L[j]}\n${lines.join('\n')}`);
}
const kinds = (process.env.K ?? 'rfi,cold,bb').split(',');
for (const s of (process.env.S ?? '15,20,25,30,40,50,60').split(',').map(Number)) {
  if (kinds.includes('rfi')) { for (const [nm, k] of [['UTG', 0], ['LJ', 2], ['CO', 4], ['BTN', 5]] as [string, number][]) await check('rfi', s, k, 7, [['should open', RFI[nm][0], s <= 20 ? ['raise', 'allin'] : ['raise']], ['should fold', RFI[nm][1], ['fold']]]);
    await check('rfi', s, 6, 7, [['premium raise', '88+,ATs+,KJs+,AJo+', s < 25 ? ['raise', 'allin'] : ['raise']], ['any ace: raise', 'A2s+,A2o+,22+', s < 25 ? ['raise', 'allin'] : ['raise']], ['trash fold', '72o,62o,82o,83o,32o,42o,52o,73o,92o,93o', ['fold']]]); }
  const JUNK = '32s,42s,52s,62s,72s,82s,92s,63s,73s,83s,93s,74s,84s,94s,T2s-T6s,J2s-J6s,Q2s-Q6s,A2o-A7o,K2o-K8o,Q2o-Q8o,J2o-J8o,T2o-T8o,92o-97o,82o-86o,72o-75o,64o,53o';
  if (kinds.includes('cold')) for (const [k, j] of [[0, 2], [0, 4], [0, 5], [2, 4], [2, 5], [3, 5], [4, 5], [0, 6], [2, 6], [4, 6], [5, 6]]) await check('vsRaise', s, k, j, [
    ['junk: fold', JUNK, ['fold']], ['QQ+ AK: raise', 'QQ+,AKs,AKo', ['raise', 'allin']], ['no jam deep', s >= 30 ? '22+,A2s+,KTs+,QTs+,JTs,ATo+,KQo' : 'AA', ['raise', 'call', 'fold']],
    ['JJ-99 AQs AJs KQs: call or 3-bet', '99,TT,JJ,AJs,AQs,KQs', ['call', 'raise', 'allin']], ['folds fine vs early: marginal', k <= 2 && j < 7 ? 'A9o,K9o,KTo,QTo,JTo,K9s,Q9s,J8s,T8s,97s,86s,A8o' : '72o', ['fold']]]);
  if (kinds.includes('bb')) for (const k of [0, 2, 4, 5]) await check('vsRaise', s, k, 7, [
    ['trash fold', '72o,62o,82o,83o,32o,42o,52o,73o,92o,93o,T2o,J2o,T3o', ['fold']], ['suited / broadway: call', 'A2s-A9s,K6s+,Q7s+,J7s+,T7s+,97s+,86s+,75s+,65s,54s,22-88,A8o-AJo,KTo+,QTo+,JTo', ['call', ...(s <= 25 ? ['allin'] : [])]], ['QQ+ AK raise', 'QQ+,AKs,AKo', ['raise', 'allin']], ['no jam deep', s >= 30 ? '22+,A2s+,K2s+,Q8s+,J8s+,T8s+,97s+,86s+,76s,65s,A2o+,KTo+' : 'AA', ['raise', 'call', 'fold']]]);
}
console.log('rows', tally.rows);
