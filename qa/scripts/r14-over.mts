// Who should go over, and who should call behind it: npx vite-node qa/scripts/r14-over.mts [deals]
import { bubble, CLS, far, game, gameUtility, goesOver, HAND_CLASSES, overcallOk, play, rangeWidth, rng, ruleAct, strat } from './r14-lib.mts';
const D = +(process.argv[2] ?? 1500), only = process.argv[3], R = (n: number, x: number) => Array(n).fill(x);
const S: [string, any, number, number][] = [
  ['2bb UTG, HJ 10 (8h)', game([2, ...R(7, 10)]), 0, 1], ['3bb UTG, +1 10', game([3, ...R(7, 10)]), 0, 1], ['3bb UTG, CO 10', game([3, ...R(7, 10)]), 0, 4],
  ['3bb CO, BTN 10', game([10, 10, 10, 10, 3, 10, 10, 10]), 4, 5], ['3bb CO, SB 10', game([10, 10, 10, 10, 3, 10, 10, 10]), 4, 6], ['5bb CO, BTN 12', game([12, 12, 12, 12, 5, 12, 12, 12]), 4, 5], ['8bb CO, BTN 12', game([12, 12, 12, 12, 8, 12, 12, 12]), 4, 5], ['5bb BTN, SB 12', game([12, 12, 12, 12, 12, 5, 12, 12]), 5, 6],
  ['ICM far 3bb CO, BTN 10', game([10, 10, 10, 10, 3, 10, 10, 10], far), 4, 5], ['ICM bubble(9 left, 8 paid) 3bb CO, BTN 10', game([10, 10, 10, 10, 3, 10, 10, 10], bubble(1)), 4, 5], ['ICM FT 5bb CO, BTN 12', game([12, 12, 12, 12, 5, 12, 12, 12], bubble(0)), 4, 5],
];
for (const [name, g, k, j] of S) {
  if (only && !name.includes(only)) continue;
  const s = strat(g), n = g.stacks.length, { util } = gameUtility(g), chipValue = 1, rand = rng(7), deck = Array.from({ length: 52 }, (_, i) => i);
  const memo = new Map<string, number[]>(), U = (f: number[]) => { const q = f.map((x) => x.toFixed(3)).join(); let v = memo.get(q); if (!v) { v = Array.from(util(f)) as number[]; memo.set(q, v); } return v; };
  const deal = (hero: number, combo: readonly number[], fix: (p: number, c: number, u: number) => boolean) => {
    for (;;) {
      const used = new Set(combo), cd = () => { for (;;) { const x = Math.floor(rand() * 52); if (!used.has(x)) { used.add(x); return x; } } }, cards: number[][] = [], cls: number[] = [], u: number[] = []; let ok = true;
      for (let p = 0; p < n && ok; p++) { const c = p === hero ? [...combo] : p < k ? [0, 0] : [cd(), cd()]; cards.push(c); cls.push(CLS[c[0] * 52 + c[1]]); u.push(rand()); if (p !== hero && p >= k) ok = fix(p, cls[p], u[p]); }
      if (ok) return { cards, cls, u, board: [cd(), cd(), cd(), cd(), cd()] };
    }
  };
  const rows: any[] = [];
  HAND_CLASSES.forEach((h, c) => {
    const f = s.call[k][j][c]; if (f < .05) return; const v = { o: 0, c: 0 } as any, sq = { d: 0 };
    for (let i = 0; i < D; i++) {
      const d = deal(j, h.combos[i % h.combos.length], (p, q, u) => p > k && p < j ? true : p !== k || u < s.push[k][q]), r: any = {};
      for (const a of ['o', 'c'] as const) r[a] = U(play(g.stacks, k, d.cards, d.board, (p, x) => p < j ? 'f' : p === j ? (x.round ? ruleAct(g, s, k, p, c, 0, x) : a) : x.over >= 0 && process.argv[4] ? (wide(g, d.cls[p]) ? 'c' : 'f') : ruleAct(g, s, k, p, d.cls[p], d.u[p], x)).fin)[j] / chipValue;
      v.o += r.o; v.c += r.c; sq.d += (r.o - r.c) ** 2;
    }
    rows.push({ l: h.label, w: f * h.combos.length, d: (v.o - v.c) / D, se: Math.sqrt(sq.d) / D, rule: goesOver(c, false) });
  });
  const W = rows.reduce((a, r) => a + r.w, 0), loss = (t: (r: any) => number) => rows.reduce((a, r) => a + r.w * t(r), 0) / W, show = (x: any[]) => x.map((r) => `${r.l} ${r.d.toFixed(2)}`).join(', ');
  rows.sort((a, b) => b.d - a.d);
  console.log(`\n${name}: calls ${rangeWidth(s.call[k][j]).toFixed(1)}%, se ~${rows[0].se.toFixed(2)}; gain over/call rule ${loss((r) => r.rule ? r.d : 0).toFixed(3)}, lost by rule vs best ${loss((r) => Math.max(0, r.d) - (r.rule ? r.d : 0)).toFixed(3)}bb`);
  console.log('  goes over but loses:', show(rows.filter((r) => r.rule && r.d < -2 * r.se)) || '-', '\n  calls but should go over:', show(rows.filter((r) => !r.rule && r.d > 2 * r.se)) || '-');
  // BB (last seat) behind the all-in over: every class, call vs fold
  const b = n - 1, good: any[] = [], mc = new Map<number, any>();
  HAND_CLASSES.forEach((h, c) => {
    if (c !== c || !(s.call[k][b][c] >= .05 || h.label.length === 2)) return; let e = 0, e2 = 0, price = 0;
    for (let i = 0; i < D / 2; i++) {
      const d = deal(b, h.combos[i % h.combos.length], (p, q, u) => p === k ? u < s.push[k][q] : p === j ? goesOver(q, false) && u < s.call[k][j][q] : true), r = (['c', 'f'] as const).map((a) => U(play(g.stacks, k, d.cards, d.board, (p, x) => { if (p === b) { price = x.price; return a; } return p === j ? 'o' : 'f'; }).fin)[b] / chipValue);
      e += r[0] - r[1]; e2 += (r[0] - r[1]) ** 2;
    }
    const q = e / (D / 2), se = Math.sqrt(e2) / (D / 2), plays = overcallOk(c, s.call[k][b][c], 0, price, false, 'first', g.mode === 'icm'); good.push({ l: h.label, d: q, se, plays, w: h.combos.length, price });
  });
  // the same with the SB already in behind the over (by the rule)
  const sb = n - 2; if (j < sb) { const r2: any[] = []; for (const l of ['QQ', 'JJ', 'TT', '99', '77', '66', 'AKo', 'AQs', 'AQo', 'AJs', 'AJo', 'A9s', 'KQs']) {
    const c = HAND_CLASSES.findIndex((h) => h.label === l), h = HAND_CLASSES[c]; let e = 0, e2 = 0, price = 0, pl = false; const M = D;
    for (let i = 0; i < M; i++) { const d = deal(b, h.combos[i % h.combos.length], (p, q, u) => p === k ? u < s.push[k][q] : p === j ? goesOver(q, false) && u < s.call[k][j][q] : p === sb ? overcallOk(q, s.call[k][sb][q], 0, .36, false, 'first', g.mode === 'icm') : true), r = (['c', 'f'] as const).map((a) => U(play(g.stacks, k, d.cards, d.board, (p, x) => { if (p === b) { price = x.price; return a; } return p === j ? 'o' : p === sb ? 'c' : 'f'; }).fin)[b]); e += r[0] - r[1]; e2 += (r[0] - r[1]) ** 2; }
    pl = overcallOk(c, s.call[k][b][c], 0, price, false, 'first', g.mode === 'icm'); r2.push(`${pl ? '' : '('}${l} ${(e / M).toFixed(2)}${pl ? '' : ')'}`); if (l === 'KQs') console.log(`  BB behind over and SB call, price ${(100 * price).toFixed(0)}%, se ~${(Math.sqrt(e2) / M).toFixed(2)} (brackets: rule folds): ${r2.join(', ')}`); } }
  const miss = good.filter((r) => !r.plays && r.d > 2 * r.se).sort((x, y) => y.d - x.d), bad = good.filter((r) => r.plays && r.d < -2 * r.se);
  console.log(`  BB behind it, price ${(100 * good[0].price).toFixed(0)}%: rule plays ${good.filter((r) => r.plays).map((r) => r.l).join(' ').slice(0, 60)}; folds but earns (${(miss.reduce((a, r) => a + r.w, 0) / 13.26).toFixed(1)}% of hands): ${show(miss.slice(0, 24))}; plays but loses: ${show(bad) || '-'}`);
}
function wide(g: any, c: number): boolean {
  const l = HAND_CLASSES[c].label; return (g.mode === 'icm' ? 'AA KK QQ JJ TT AKs AKo' : 'AA KK QQ JJ TT 99 88 77 66 AKs AQs AJs ATs A9s AKo AQo AJo KQs').split(' ').includes(l);
}
