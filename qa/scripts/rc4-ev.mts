// Realism 4 checker: EV of an overcall by hand: own 7-card evaluator, own side pots, own Malmuth-Harville. Only the ranges come from the app.
// npx vite-node qa/scripts/rc4-ev.mts <found.json> <seed> <hand>
import { readFileSync } from 'fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold, DEFAULT_TARGET } from '../../src/lib/pushfoldMulti';
import { dealPlan, resolveHand } from '../../src/lib/tourneyRun';
import { overcallEv } from '../../src/lib/overcall';
import { HAND_CLASSES } from '../../src/lib/hands';
const [file, seed, no] = process.argv.slice(2);
const f = JSON.parse(readFileSync(file, 'utf8')).find((x: any) => x.seed === +seed && x.no === +no);
const plan = dealPlan(structuredClone(f.state)), sol = solveMultiPushFold(shippedTieMatrix(), plan.game, { evs: true, target: DEFAULT_TARGET });
const turn: any = resolveHand(plan, sol), h = plan.heroPos, n = plan.stacks.length, op = turn.stop.opener;
// --- evaluator: category and kickers as one number
function ev7(cs: number[]): number {
  const cnt = Array(13).fill(0), su: number[][] = [[], [], [], []];
  for (const c of cs) { cnt[c >> 2]++; su[c & 3].push(c >> 2); }
  const str = (rs: Set<number>) => { for (let t = 12; t >= 3; t--) if ([0, 1, 2, 3, 4].every((k) => rs.has(t - k < 0 ? 12 : t - k))) return t; return -1; };
  const enc = (cat: number, ks: number[]) => [cat, ...ks, 0, 0, 0, 0, 0].slice(0, 6).reduce((a, x) => a * 14 + x, 0);
  const fl = su.find((s) => s.length >= 5);
  if (fl) { const s = str(new Set(fl)); if (s >= 0) return enc(8, [s]); }
  const by = [...Array(13).keys()].filter((r) => cnt[r]).sort((a, b) => cnt[b] - cnt[a] || b - a), hi = [...by].sort((a, b) => b - a);
  if (cnt[by[0]] === 4) return enc(7, [by[0], hi.find((r) => r !== by[0])!]);
  if (cnt[by[0]] === 3 && by[1] !== undefined && cnt[by[1]] >= 2) return enc(6, [by[0], by[1]]);
  if (fl) return enc(5, fl.sort((a, b) => b - a).slice(0, 5));
  const s = str(new Set(hi)); if (s >= 0) return enc(4, [s]);
  if (cnt[by[0]] === 3) return enc(3, [by[0], ...hi.filter((r) => r !== by[0]).slice(0, 2)]);
  if (cnt[by[0]] === 2 && cnt[by[1]] === 2) return enc(2, [by[0], by[1], hi.find((r) => r !== by[0] && r !== by[1])!]);
  if (cnt[by[0]] === 2) return enc(1, [by[0], ...hi.filter((r) => r !== by[0]).slice(0, 3)]);
  return enc(0, hi.slice(0, 5));
}
// --- chips: BB ante 1 dead; blinds 0.5 / 1
const st = plan.stacks, sb = n - 2, bb = n - 1, bbAnte = Math.min(1, st[bb]);
function chips(inn: number[], score: Map<number, number>): number[] {
  const live = st.map((x, p) => x - (p === bb ? bbAnte : 0)), to = live[op];
  const put = live.map((x, p) => inn.includes(p) ? Math.min(x, Math.max(1, p === op ? to : to)) : p === sb ? Math.min(0.5, x) : p === bb ? Math.min(1, x) : 0);
  const out = live.map((x, p) => x - put[p]); let dead = bbAnte;
  const rest = [...put];
  for (;;) {
    const act = inn.filter((p) => rest[p] > 1e-9); if (!act.length) break;
    const lv = Math.min(...act.map((p) => rest[p])); let pot = dead; dead = 0;
    for (let p = 0; p < n; p++) { const x = Math.min(rest[p], lv); rest[p] -= x; pot += x; }
    const best = Math.max(...act.map((p) => score.get(p)!)), w = act.filter((p) => score.get(p) === best);
    for (const p of w) out[p] += pot / w.length;
  }
  rest.forEach((x, p) => { out[p] += x; });
  return out;
}
// --- ICM: table only (final table)
const pay = plan.settings.payouts.slice(0, plan.left).map(Number), icm = plan.game.mode === 'icm';
const memo = new Map<string, number>();
function icmOf(s: number[]): number {
  const k = s.map((x) => x.toFixed(3)).join(); if (memo.has(k)) return memo.get(k)!;
  const dp = new Map<number, number>([[0, 1]]); let v = 0, layer = dp;
  const alive = s.filter((x) => x > 1e-9).length;
  if (s[h] <= 1e-9) v = pay[alive + s.filter((x, p) => p !== h && x <= 1e-9 && st[p] > st[h]).length] ?? 0; // two bust: the bigger starting stack finishes higher
  else for (let place = 0; place < alive; place++) {
    const nx = new Map<number, number>();
    for (const [mask, pr] of layer) {
      const left = s.reduce((a, x, p) => a + (mask >> p & 1 ? 0 : x), 0);
      for (let p = 0; p < n; p++) { if (mask >> p & 1 || s[p] <= 1e-9) continue; const q = pr * s[p] / left;
        if (p === h) v += q * (pay[place] ?? 0); else nx.set(mask | 1 << p, (nx.get(mask | 1 << p) ?? 0) + q); }
    }
    layer = nx;
  }
  memo.set(k, v); return v;
}
const val = (s: number[]) => icm ? icmOf(s) : s[h];
// hero busting with others: value by place: fewer busted ahead of him if he had more chips
const inn0 = [op, ...turn.others], w = inn0.map((p) => p === op ? sol.push[p] : sol.call[op][p]);
const combos = w.map((x) => HAND_CLASSES.flatMap((c, i) => c.combos.map((k) => ({ k, w: x[i], i }))).filter((x) => x.w > 0));
const pick = combos.map((cs) => { let t = 0; const cum = cs.map((x) => (t += x.w)); return () => { const r = Math.random() * t; let i = 0, j = cum.length - 1; while (i < j) { const m = (i + j) >> 1; if (cum[m] > r) j = m; else i = m + 1; } return cs[i].k; }; });
const tight = new Set(['AA', 'KK', 'QQ', 'AKs', 'AKo']);
const D = 60000; let sum = 0, sq = 0, win = 0;
for (let d = 0; d < D; d++) {
  const used = new Set<number>(plan.cards[h]); let hs: any[] = [];
  for (;;) { hs = pick.map((f) => f()); const all = [...plan.cards[h], ...hs.flat()]; if (new Set(all).size === all.length) break; }
  hs.flat().forEach((c) => used.add(c));
  const card = () => { for (;;) { const c = Math.floor(Math.random() * 52); if (!used.has(c)) { used.add(c); return c; } } };
  const beh = Array.from({ length: n - 1 - h }, (_, i) => h + 1 + i).map((p) => ({ p, c: [card(), card()] }));
  const board = [card(), card(), card(), card(), card()];
  const lab = (c: number[]) => HAND_CLASSES.findIndex((x) => x.combos.some((k) => (k[0] === c[0] && k[1] === c[1]) || (k[0] === c[1] && k[1] === c[0])));
  const go = (heroIn: boolean) => { // players behind: premium only (they never see a cheap price in the hands chosen)
    const inn = [...inn0]; if (heroIn) inn.push(h);
    for (const b of beh) { const l = lab(b.c); if (tight.has(HAND_CLASSES[l].label) && sol.call[op][b.p][l] >= 0.5) inn.push(b.p); }
    const sc = new Map(inn.map((p) => [p, ev7([...(p === h ? plan.cards[h] : hs[inn0.indexOf(p)] ?? beh.find((b) => b.p === p)!.c), ...board])]));
    if (heroIn && !beh.length) { const m = Math.max(...sc.values()); if (sc.get(h) === m) win += 1 / [...sc.values()].filter((x) => x === m).length; }
    return val(chips(inn, sc));
  };
  const x = go(true) - go(false); sum += x; sq += x * x;
}
const mean = sum / D, se = Math.sqrt(sq / D - mean ** 2) / Math.sqrt(D), app = overcallEv(plan, sol, turn, 60000)!, app12 = overcallEv(plan, sol, turn)!;
const pct = (x: number[]) => (HAND_CLASSES.reduce((a, c, i) => a + x[i] * c.combos.length, 0) / 13.26).toFixed(1);
console.log(`${plan.game.mode} seed ${seed} hand ${no} hero ${plan.labels[h]} ${HAND_CLASSES[plan.cls[h]].label} st ${st.map((x) => x.toFixed(1))} op ${plan.labels[op]} ${pct(w[0])}% callers ${turn.others.map((p: number, i: number) => plan.labels[p] + ' ' + pct(w[i + 1]) + '%')} field ${f.state.fieldCount} price ${(turn.toCall / (turn.pot + turn.toCall)).toFixed(3)}`);
console.log(`  mine ${icm ? `${mean.toFixed(5)} pool = ${(mean / app.chipValue).toFixed(2)}bb` : `${mean.toFixed(2)}bb`} ±${(se / (icm ? app.chipValue : 1)).toFixed(2)} (wins the whole pot ${(100 * win / D).toFixed(1)}%) | app 12k ${app12.diff.toFixed(2)}, 60k ${app.diff.toFixed(2)}±${app.se.toFixed(2)}`);
