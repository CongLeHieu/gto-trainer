// Realism 7: deals hands as OvercallDrill.makeHand does and values them again with own evaluator, side pots, ICM and dealing.
// npx vite-node qa/scripts/realism7-overcall.mts <stage> <event> <hands> <seed> [detail]
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
import { dealOvercall, overcallHand, overcallRanges, overcallTable } from '../../src/lib/overcallDrill';
import { overcallEv } from '../../src/lib/overcall';
import { canOvercall, defaultRunConfig, onPost, overcallInHeroBb, overcallOk } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType } from '../../src/lib/tournament';
const [stage, event, hands, seed, detail] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5], process.argv[6]];
let sd = seed * 7919 + 1; const R = () => { sd = (sd + 0x6d2b79f5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const m = shippedTieMatrix();
// own evaluator
function ev7(c: number[]): number {
  const cnt = Array(13).fill(0), su: number[][] = [[], [], [], []]; for (const x of c) { cnt[x >> 2]++; su[x & 3].push(x >> 2); }
  const st = (rs: Set<number>) => { for (let h = 12; h >= 3; h--) { let ok = true; for (let k = 0; k < 5; k++) if (!rs.has(h - k < 0 ? 12 : h - k)) { ok = false; break; } if (ok) return h; } return -1; };
  const enc = (cat: number, k: number[]) => { let v = cat; for (let i = 0; i < 5; i++) v = v * 13 + (k[i] ?? 0); return v; };
  const f = su.find((s) => s.length >= 5); if (f) { const h = st(new Set(f)); if (h >= 0) return enc(8, [h]); }
  const g: number[][] = [[], [], [], [], []]; for (let r = 12; r >= 0; r--) g[cnt[r]].push(r);
  const top = (ex: number[], k: number) => { const o: number[] = []; for (let r = 12; r >= 0 && o.length < k; r--) if (cnt[r] && !ex.includes(r)) o.push(r); return o; };
  if (g[4].length) return enc(7, [g[4][0], ...top([g[4][0]], 1)]);
  if (g[3].length > 1 || (g[3].length && g[2].length)) return enc(6, [g[3][0], Math.max(g[3][1] ?? -1, g[2][0] ?? -1)]);
  if (f) return enc(5, [...f].sort((a, b) => b - a).slice(0, 5));
  const h = st(new Set(c.map((x) => x >> 2))); if (h >= 0) return enc(4, [h]);
  if (g[3].length) return enc(3, [g[3][0], ...top([g[3][0]], 2)]);
  if (g[2].length > 1) return enc(2, [g[2][0], g[2][1], ...top(g[2].slice(0, 2), 1)]);
  if (g[2].length) return enc(1, [g[2][0], ...top([g[2][0]], 3)]);
  return enc(0, top([], 5));
}
/** ICM of every seat, all players at this table (own recursion over subsets). */
function icm(s: number[], pay: number[]): number[] {
  const n = s.length, memo = new Map<number, number[]>();
  const rec = (mask: number, place: number): number[] => {
    if (place >= pay.length || !mask) return Array(n).fill(0);
    const k = memo.get(mask); if (k) return k;
    const out = Array(n).fill(0); let tot = 0; for (let i = 0; i < n; i++) if (mask >> i & 1) tot += s[i];
    for (let i = 0; i < n; i++) if (mask >> i & 1 && s[i] > 0) { const p = s[i] / tot, r = rec(mask & ~(1 << i), place + 1); out[i] += p * pay[place]; for (let j = 0; j < n; j++) out[j] += p * r[j]; }
    memo.set(mask, out); return out;
  };
  let mask = 0; s.forEach((x, i) => { if (x > 1e-9) mask |= 1 << i; });
  return rec(mask, 0);
}
const clsOf = new Map<number, number>(); HAND_CLASSES.forEach((h, i) => h.combos.forEach(([a, b]) => { clsOf.set(a * 52 + b, i); clsOf.set(b * 52 + a, i); }));
function own(plan: any, strat: any, turn: any, N: number, kos: number) {
  const S: number[] = plan.stacks, n = S.length, h = plan.heroPos, op = turn.stop.opener, isIcm = plan.game.mode === 'icm';
  const blind = S.map((x, p) => Math.min(x, p === n - 1 ? 1 : p === n - 2 ? 0.5 : 0)), A = plan.game.ante;
  const ante = S.map((x, p) => Math.min(x - blind[p], A.type === 'classic' ? A.amount : A.type === 'bb' && p === n - 1 ? A.amount : 0)), live = S.map((x, p) => x - ante[p]);
  const post = onPost(plan), callers = turn.others.filter((p: number) => !post[p]);
  // one caller and no blind all-in on its post: the ranges are simply the solver's
  if (callers.length !== 1 || turn.others.length !== 1 || strat.forced[op].some(Boolean)) return null;
  const c = callers[0], W = (w: number[]) => { const a: [number, number, number][] = []; HAND_CLASSES.forEach((x, i) => { if (w[i] > 0) x.combos.forEach(([p, q]) => a.push([p, q, w[i]])); }); return a; };
  const wr = [W(strat.push[op]), W(strat.call[op][c])], mx = wr.map((a) => Math.max(...a.map((x) => x[2])));
  const draw = (k: number) => { for (;;) { const x = wr[k][Math.floor(R() * wr[k].length)]; if (R() * mx[k] < x[2]) return x; } };
  const memo = new Map<string, number>();
  const val = (f: number[]) => {
    if (!isIcm) return f[h];
    const key = f.map((x) => x.toFixed(3)).join(); let v = memo.get(key); if (v !== undefined) return v;
    if (f[h] < 1e-9) { const better = f.filter((x, p) => p !== h && (x > 1e-9 || live[p] > live[h] || (live[p] === live[h] && p > h))).length; v = plan.game.payouts[better] ?? 0; } else v = icm(f, plan.game.payouts)[h];
    memo.set(key, v!); return v!;
  };
  let sum = 0, sq = 0, win = 0, ko = 0;
  for (let d = 0; d < N; d++) {
    let x, y; const me = plan.cards[h];
    for (;;) { x = draw(0); y = draw(1); if (new Set([...me, x[0], x[1], y[0], y[1]]).size === 6) break; }
    const cards: Record<number, number[]> = { [h]: me, [op]: [x[0], x[1]], [c]: [y[0], y[1]] }, used = new Set<number>(Object.values(cards).flat());
    const nx = () => { for (;;) { const z = Math.floor(R() * 52); if (!used.has(z)) { used.add(z); return z; } } };
    for (let p = h + 1; p < n; p++) cards[p] = [nx(), nx()];
    const us = Array.from({ length: n }, R), board = [nx(), nx(), nx(), nx(), nx()], sc: Record<number, number> = {};
    const res = [true, false].map((go) => {
      const bet = blind.slice(), inn = new Set([op, c]), to = Math.max(1, live[op]); bet[op] = live[op]; bet[c] = Math.min(to, live[c]);
      let nc = 1; if (go) { bet[h] = Math.min(to, live[h]); inn.add(h); nc++; }
      for (let p = h + 1; p < n; p++) {
        const want = Math.min(to, live[p]); if (post[p]) { inn.add(p); continue; }
        if (bet[p] >= want - 1e-9) { inn.add(p); nc++; continue; }
        const pot = bet.reduce((a, b) => a + Math.min(b, live[p]), 0) + ante.reduce((a, b) => a + b, 0), cost = want - bet[p], k = clsOf.get(cards[p][0] * 52 + cards[p][1])!;
        if (overcallOk(k, strat.call[op][p][k], us[p], cost / (pot + cost), !isIcm && nc === 1)) { bet[p] = want; inn.add(p); nc++; }
      }
      const f = S.map((s, p) => s - ante[p] - bet[p]); let dead = ante.reduce((a, b) => a + b, 0), prev = 0, lastW: number[] = [];
      for (const lv of [...new Set(bet.filter((b) => b > 0))].sort((a, b) => a - b)) {
        let pot = bet.reduce((a, b) => a + Math.max(0, Math.min(b, lv) - prev), 0) + dead; dead = 0;
        const el = [...inn].filter((p) => bet[p] >= lv - 1e-9);
        if (el.length) { const b = Math.max(...el.map((p) => sc[p] ??= ev7([...cards[p], ...board]))); lastW = el.filter((p) => sc[p] === b); }
        for (const p of lastW) f[p] += pot / lastW.length; prev = lv;
        if (go && lastW.includes(h)) for (const p of inn) if (p !== h && f[p] < 1e-9 && bet[p] === lv && live[p] <= live[h] && bet[p] >= live[p] - 1e-9) ko += 1 / lastW.length;
      }
      if (go && f[h] > live[h]) win++;
      return f;
    });
    const v = val(res[0]) - val(res[1]); sum += v; sq += v * v;
  }
  const mean = sum / N; return { mean, se: Math.sqrt((sq / N - mean * mean) / N), win: win / N, ko: ko / N, ev: mean + kos * ko / N };
}
const s = withEventType(sitePreset('gg'), event as any), cfg = { ...defaultRunConfig(s), start: stage as any };
const rows: any[] = []; let tables = 0, random = { n: 0, call: 0, close: 0 };
const t0 = Date.now();
while (rows.length < hands && Date.now() - t0 < 85000) {
  const tb = overcallTable(s, cfg, R), n = tb.plan.stacks.length; tables++; if (n < 3) continue;
  const sol: any = solveMultiPushFold(m, tb.plan.game, { evs: true }); const d = dealOvercall(tb, sol, R); if (!d) { console.log('no deal'); continue; }
  const hero = d.plan.heroPos, rep: any = studyReport(m, d.plan.game, sol, d.turn.stop, { bf: false });
  if (!canOvercall(d.plan, d.turn, rep)) continue;
  const rnd = overcallEv(d.plan, sol, d.turn, 3000); if (rnd) { const o = overcallInHeroBb(d.plan, rnd, rep); random.n++; random.call += +(o.diff > 0); }
  const want = R() < 0.5; let best: any = null, k = 0;
  for (; k < 6; k++) { const plan = overcallHand(d.plan, rep, want, R); const ev = plan && overcallEv(plan, sol, d.turn); if (!plan || !ev) break; best = { plan, ev, o: overcallInHeroBb(plan, ev, rep) }; if (ev.diff > 0 === want) break; }
  if (!best) continue;
  const rg = overcallRanges(sol, d.turn, onPost(d.plan)), need = d.turn.toCall / (d.turn.pot + d.turn.toCall), lab = HAND_CLASSES[best.plan.cls[hero]].label;
  const row: any = { lab, need, diff: best.o.diff, call: best.o.diff > 0, want, hero, n, over: d.turn.canOver, tables, shove: rg.shove, cr: rg.call, solo: rep.diffBb[best.plan.cls[hero]] > 0, rc: sol.call[d.turn.stop.opener][hero][best.plan.cls[hero]] };
  rows.push(row);
  const full = d.plan.game.mode === 'chipEV' || !(d.plan.game.field?.length);
  const o = detail && full ? own(best.plan, sol, d.turn, 20000, event === 'pko' ? 2.5 : 0) : null;
  const sc = best.o.diff / best.ev.diff; // app unit to hero bb
  if (o) { const unit = best.ev.chipValue; row.own = d.plan.game.mode === 'icm' ? o.mean / unit * sc : o.mean; row.b = o.ev;}
  if (detail) console.log(`${lab} ${d.plan.labels[hero]} vs ${d.plan.labels[d.turn.stop.opener]}+${d.turn.others.map((p: number) => d.plan.labels[p])} stacks ${d.plan.stacks.map((x: number) => x.toFixed(1)).join('/')} shove ${rg.shove.toFixed(0)}% call ${rg.call?.toFixed(0)}% need ${(100 * need).toFixed(0)}% app ${best.o.diff.toFixed(2)}±${best.o.se.toFixed(2)}${o ? ` own ${row.own.toFixed(2)}±${(o.se * (d.plan.game.mode === 'icm' ? sc / best.ev.chipValue : 1)).toFixed(2)} gain ${(100 * o.win).toFixed(0)}% ko ${o.ko.toFixed(2)}${event === 'pko' ? ` with 2.5bb/ko ${o.ev.toFixed(2)}` : ''}` : ''}`);
}
const R2 = (x: number) => +(100 * x).toFixed(0), sh = (f: (r: any) => boolean) => { const x = rows.filter(f); return `${x.filter((r) => r.call).length}/${x.length}`; };
const strong = (l: string) => /^(AA|KK|QQ|JJ|TT|99|88|AK.?|AQ.?|AJs)$/.test(l);
console.log(stage, event, 'hands', rows.length, 'tables', tables, 'call best', sh(() => true), 'wanted call', rows.filter((r) => r.want).length, 'close<0.3', rows.filter((r) => Math.abs(r.diff) < 0.3).length, '| random hand: call', random.call, '/', random.n);
console.log('need<25%', sh((r) => r.need < .25), '25-30', sh((r) => r.need >= .25 && r.need < .3), '>=30', sh((r) => r.need >= .3), '| over offered', sh((r) => r.over), 'not', sh((r) => !r.over), '| strong', sh((r) => strong(r.lab)), 'else', sh((r) => !strong(r.lab)), '| BB', sh((r) => r.hero === r.n - 1), '| pairs', sh((r) => r.lab.length === 2));
console.log('strong folds:', rows.filter((r) => strong(r.lab) && !r.call).map((r) => `${r.lab} ${r.diff.toFixed(1)}`).join(', '), '\nweak calls:', rows.filter((r) => !strong(r.lab) && r.call).map((r) => `${r.lab} ${r.diff.toFixed(1)}@${R2(r.need)}`).join(', '));
console.log('call alone & call here', sh((r) => r.solo), 'fold alone & call here', sh((r) => !r.solo), '| thin ranges: shove<2% or call<1%', sh((r) => r.shove < 2 || (r.cr !== null && r.cr < 1)), 'shove<5% or call<2%', sh((r) => r.shove < 5 || (r.cr !== null && r.cr < 2)));
console.log('ranges', rows.map((r) => `${r.shove.toFixed(1)}/${r.cr?.toFixed(1) ?? '-'}`).join(' '));
if (event === 'pko') { const x = rows.filter((r) => r.own !== undefined); console.log('flips fold->call with 2.5bb per KO:', x.filter((r) => r.own < -0.3 && r.b > 0.3).length, 'of', x.filter((r) => r.own < -0.3).length, 'graded folds'); }
