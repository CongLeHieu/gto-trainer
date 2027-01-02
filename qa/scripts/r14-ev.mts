// overcallEv against an independent play-out: everybody is dealt at random and the deals that do not fit the story are thrown away.
import { bubble, CLS, far, game, gameUtility, goesOver, HAND_CLASSES, idx, play, rng, ruleAct, strat, type Act } from './r14-lib.mts';
import { overcallEv } from '../../src/lib/overcall';
import { callPrice, resolveHand } from '../../src/lib/tourneyRun';
/** story: what each villain did before the hero's present turn ('f','c','o', 'cf' = called, then folded to the over). */
type Spot = { name: string; g: any; k: number; hero: number; story: Record<number, string>; second?: boolean; hands: string[] };
const E = (k: number, n: number, x: number, over: Record<number, number> = {}) => Array.from({ length: n }, (_, p) => over[p] ?? (p === k ? 3 : x));
const S: Spot[] = [
  { name: 'A chips: UTG 3bb, BTN 10 over, hero SB', g: game(E(0, 8, 10)), k: 0, hero: 6, story: { 1: 'f', 2: 'f', 3: 'f', 4: 'f', 5: 'o' }, hands: ['99', 'AJs', 'KQs', 'TT', 'AQo', '55'] },
  { name: 'A ICM far', g: game(E(0, 8, 10), far), k: 0, hero: 6, story: { 1: 'f', 2: 'f', 3: 'f', 4: 'f', 5: 'o' }, hands: ['99', 'AJs', 'KQs'] },
  { name: 'B HJ 3, CO hero 11, BTN SB call, BB 12 over', g: game([10, 10, 10, 3, 11, 10, 10, 12]), k: 3, hero: 4, story: { 5: 'c', 6: 'c', 7: 'o' }, second: true, hands: ['82s', 'JTs', '99'] },
  { name: 'B2 same, only BB over', g: game([10, 10, 10, 3, 11, 10, 10, 12]), k: 3, hero: 4, story: { 5: 'f', 6: 'f', 7: 'o' }, second: true, hands: ['82s', 'KQs', 'JTs'] },
  { name: 'D CO 3, BTN 10 calls then folds, hero SB called, BB 12 over', g: game([10, 10, 10, 10, 3, 10, 11, 12]), k: 4, hero: 6, story: { 5: 'cf', 7: 'o' }, second: true, hands: ['JTs', 'KQs', 'A9s', '55', 'QJo'] },
  { name: 'T ICM final table: UTG 6 shoves, BTN 13 over, hero SB 6 (ties with UTG when both bust)', g: game([6, 10, 10, 13, 6, 10], bubble(0)), k: 0, hero: 4, story: { 1: 'f', 2: 'f', 3: 'o' }, hands: ['99', 'AJs', 'KQs'] },
  { name: 'C UTG 3, hero +1 11, first call', g: game(E(0, 8, 12, { 1: 11 })), k: 0, hero: 1, story: {}, hands: ['KQs', 'JTs', 'AJo', '77'] },
  { name: 'C ICM', g: game(E(0, 8, 12, { 1: 11 }), far), k: 0, hero: 1, story: {}, hands: ['KQs', 'AJo', '77'] },
];
for (const sp of S) {
  if (process.argv[2] && !sp.name.startsWith(process.argv[2])) continue;
  const { g, k, hero, story } = sp, n = g.stacks.length, s = strat(g), { util, chipValue } = gameUtility(g), left = g.mode === 'icm' ? n + g.field.reduce((a: number, x: any) => a + x.count, 0) : n, rand = rng(99), memo = new Map<string, number>();
  /** His prize: places of everybody out in the hand, by chips after the antes, equal ones share. */
  const live = g.stacks.map((x: number, p: number) => (p === n - 1 ? x - 1 : x)), bust = (f: number[]) => { const o = f.flatMap((x, p) => (x < 1e-9 ? [p] : [])), up = o.filter((p) => live[p] > live[hero] + 1e-9).length, eq = o.filter((p) => Math.abs(live[p] - live[hero]) < 1e-9).length, best = left - o.length + up; let a = 0; for (let i = 0; i < eq; i++) a += g.payouts[best + i] ?? 0; return a / eq / chipValue; };
  const U = (f: number[]) => { const q = f.map((x) => x.toFixed(3)).join(); let v = memo.get(q); if (v === undefined) memo.set(q, v = g.mode === 'icm' && f[hero] < 1e-9 ? bust(f) : util(f)[hero]); return v; };
  console.log('\n' + sp.name);
  for (const h of sp.hands) {
    const hc = HAND_CLASSES[idx(h)], t0 = Date.now(); let N = 0, tries = 0, d1 = 0, d2 = 0, eqs = 0; const again = new Map<number, number[][]>();
    while (Date.now() - t0 < 6000 && N < 12000) {
      tries++; const combo = hc.combos[tries % hc.combos.length], used = new Uint8Array(52); used[combo[0]] = used[combo[1]] = 1; const cd = () => { for (;;) { const x = Math.floor(rand() * 52); if (!used[x]) { used[x] = 1; return x; } } };
      const cards: number[][] = [], cls: number[] = [], u: number[] = []; let ok = true;
      for (let p = 0; p < n && ok; p++) {
        const c = p === hero ? [...combo] : p < k ? [0, 0] : [cd(), cd()]; cards.push(c); cls.push(CLS[c[0] * 52 + c[1]]); u.push(rand()); if (p === hero || p < k) continue;
        if (p === k) ok = u[p] < s.push[k][cls[p]]; else if (story[p] && story[p] !== 'f') ok = s.call[k][p][cls[p]] > 0 && (story[p] !== 'o' || goesOver(cls[p], sp.second ? true : false));
      }
      if (!ok) continue;
      const board = [cd(), cd(), cd(), cd(), cd()];
      const go = (acts: Act[]) => { let i = 0, bad = false, asked = -1; const seen: Record<number, string> = {}; const r = play(g.stacks, k, cards, board, (p, x) => {
        if (p === hero) { const a = acts[i++]; if (a === undefined) { asked = x.over; return 'f'; } return a; }
        const a = ruleAct(g, s, k, p, cls[p], u[p], x), now = i < (sp.second ? 2 : 1); if (now && story[p]) { const e = story[p], w = x.round ? e[1] : e[0]; if (w !== undefined && w !== a) bad = true; } return a; }); return { r, bad, asked }; };
      if (sp.second) { const c = go(['c', 'c']), f = go(['c', 'f']); if (c.bad || f.bad) continue; const x = U(c.r.fin) - U(f.r.fin); N++; d1 += x; d2 += x * x; const b = c.r.bet, pot = 1 + b.reduce((a, y) => a + Math.min(y, b[hero]), 0), live = g.stacks[hero]; eqs += (c.r.fin[hero] - (live - b[hero])) / pot; continue; }
      const c = go(['c']), f = go(['f']); if (f.bad || c.bad) continue; N++; const fv = U(f.r.fin);
      if (c.asked >= 0) { const row = [U(go(['c', 'c']).r.fin) - fv, U(go(['c', 'f']).r.fin) - fv]; (again.get(c.asked) ?? again.set(c.asked, []).get(c.asked)!).push(row); } else { const x = U(c.r.fin) - fv; d1 += x; d2 += x * x; }
    }
    let gone = 0; for (const rows of again.values()) { const a = rows.reduce((t, r) => t + r[0], 0), b = rows.reduce((t, r) => t + r[1], 0), i = a > b ? 0 : 1; d1 += Math.max(a, b); d2 += rows.reduce((t, r) => t + r[i] ** 2, 0); gone += rows.length; }
    // the app, on a deal that fits the story
    const dum = ([['AA', 'KK', 'QQ'], ['AKo']] as const)[0], take = new Set<number>(hc.combos[0]), pick = (ls: readonly string[]) => { for (const l of ls) for (const c of HAND_CLASSES[idx(l)].combos) if (!take.has(c[0]) && !take.has(c[1])) { take.add(c[0]); take.add(c[1]); return [...c]; } throw 1; };
    const cards = g.stacks.map((_: number, p: number) => p === hero ? [...hc.combos[0]] : p === k ? pick(['AKs', 'AKo']) : story[p] === 'o' ? pick(dum) : story[p]?.[0] === 'c' ? pick(['KQs', 'KJs', 'KTs']) : pick(['72o', '32o', '83o', '42o']));
    const cls = cards.map((c: number[]) => CLS[c[0] * 52 + c[1]]), plan = { no: 1, seat: g.stacks.map((_: number, p: number) => p), heroPos: hero, labels: g.stacks.map(String), stacks: g.stacks, game: g, cards, cls, u: g.stacks.map((_: number, p: number) => (p < k || !(p === k || (story[p] && story[p] !== 'f')) ? 1.5 : 1e-9)), board: [], left, settings: {} } as any;
    const turn = resolveHand(plan, s, sp.second ? ['play'] : undefined) as any, app = turn.stop ? overcallEv(plan, s, turn) : null, x = d1 / N, se = Math.sqrt(d2 / N - x * x) / Math.sqrt(N);
    console.log(`  ${h}: mine ${x.toFixed(2)} ±${se.toFixed(2)} (${N} deals${sp.second ? `, share ${(100 * eqs / N).toFixed(1)}%` : gone ? `, gone over ${(100 * gone / N).toFixed(0)}%` : ''}) | app ${app?.diff.toFixed(2)} ±${app?.se.toFixed(2)} eq ${(100 * (app?.equity ?? NaN)).toFixed(1)} need ${(100 * (app?.need ?? NaN)).toFixed(1)} price ${turn.stop ? (100 * callPrice(turn)!).toFixed(1) : '-'} ${turn.acts}`);
  }
}
