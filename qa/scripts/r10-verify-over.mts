// "Gặp shove và call": equity and required equity of overcall.ts against an own calculation. npx vite-node qa/scripts/r10-verify-over.mts <stage> <tables>
import { shippedTieMatrix } from '../../tests/helpers';
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { evaluate } from '../../src/lib/evaluator';
import { posts } from '../../src/lib/chips';
import { overcallEv } from '../../src/lib/overcall';
import { dealOvercall, overcallHand, overcallTable } from '../../src/lib/overcallDrill';
import { gameUtility, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { callPrice, defaultRunConfig, reportFor } from '../../src/lib/tourneyRun';
import { sitePreset, withFieldSize, withStage } from '../../src/lib/tournament';
const [start, N] = [process.argv[2], +process.argv[3]], rand = rng(+(process.argv[4] ?? 11));
const s: any = withStage(withFieldSize(sitePreset('gg'), 1000), 'mid'), c: any = { ...defaultRunConfig(s), start };
const pc = (x: number | undefined) => (x === undefined ? ' -- ' : (100 * x).toFixed(1));
const diffs: number[] = [];
for (let t = 0; t < N; t++) {
  const table = overcallTable(s, c, rand), g: any = table.plan.game; if (table.plan.stacks.length < 3) continue;
  const strat: any = solveMultiPushFold(shippedTieMatrix(), g, {});
  const dealt = dealOvercall(table, strat, rand); if (!dealt) { console.log('no spot'); continue; }
  const { plan, turn } = dealt, hero = plan.heroPos;
  const ev = overcallEv(plan, strat, turn, 12000)!; if (!ev) { console.log('null'); continue; }
  const price = callPrice(turn)!, last = hero === plan.stacks.length - 1, po = posts({ stacks: plan.stacks, ante: g.ante });
  // own: ranges straight from the solution (shover push, first caller call), one caller, nobody behind
  let own = '';
  const o = turn.stop.opener, q = turn.others[0];
  if (turn.others.length === 1 && po.live[q] > po.blind[q] + 1e-9) {
    const pick = (w: ArrayLike<number>) => { const xs = HAND_CLASSES.flatMap((h, i) => (w[i] > 1e-6 ? h.combos.map((k) => ({ k, w: w[i] })) : [])); let m = 0; const cum = xs.map((x) => (m += x.w)); return () => { const r = Math.random() * m; let lo = 0, hi = cum.length - 1; while (lo < hi) { const z = (lo + hi) >> 1; if (cum[z] > r) hi = z; else lo = z + 1; } return xs[lo].k; }; };
    const a = pick(strat.push[o]), b = pick(strat.call[o][q]), h = plan.cards[hero]; let sum = 0, chips = 0, n = 0, vc = 0, vf = 0, vw = 0, vl = 0, nw = 0, nl = 0; const U = gameUtility(g), memo = new Map<string, number>(), val = (st: number[]) => { const k = st.map((z) => z.toFixed(3)).join(); let r = memo.get(k); if (r === undefined) memo.set(k, r = st[hero] < 1e-9 ? 0 : U.util(st)[hero]); return r; };
    const L = [po.live[hero], po.live[o], po.live[q]], inn = Math.min(po.blind[hero] + turn.toCall, L[0]), A = Math.min(L[1], inn), B = Math.min(L[2], inn), main = Math.min(A, B, inn);
    const dead = turn.pot - po.blind[hero] - A - B;
    while (n < 40000) { const x = a(), y = b(), used = new Set([...h, ...x, ...y]); if (used.size < 6) continue; const bd: number[] = []; while (bd.length < 5) { const k = Math.floor(Math.random() * 52); if (!used.has(k)) { used.add(k); bd.push(k); } }
      const v = [h, x, y].map((z) => evaluate([...z, ...bd])), mx = Math.max(...v), w = v.filter((z) => z === mx).length; n++;
      const pot1 = dead + 3 * main, e1 = v[0] === mx ? 1 / w : 0; sum += e1;
      const other = A > B ? v[1] : v[2], side = 2 * (Math.max(A, B) - main); if (g.mode === 'icm' && last && n <= 6000) {
        // final stacks by hand: everybody loses blind and ante, the pots go to the best hand(s); call and fold on the same cards
        const fin = (inh: boolean) => { const st = po.live.map((z, i) => z - po.blind[i]), ante = po.ante.reduce((m, z) => m + z, 0), put = po.live.map((_, i) => po.blind[i]);
          const hp = inh ? inn : po.blind[hero], lim = Math.min(Math.max(L[1], 0), Math.max(L[2], inh ? inn : 0)); // the shover's bet that is matched
          put[o] = lim; put[q] = Math.min(L[2], L[1]); put[hero] = hp; st[o] = L[1] - put[o]; st[q] = L[2] - put[q]; st[hero] = L[0] - hp;
          const vs: [number, number][] = [[o, v[1]], [q, v[2]], ...(inh ? [[hero, v[0]] as [number, number]] : [])]; let prev = 0, anteLeft = ante;
          for (const lv of [...new Set(put.filter((z) => z > 0))].sort((x1, y1) => x1 - y1)) { const amt = put.reduce((m, z) => m + Math.max(0, Math.min(z, lv) - prev), 0) + anteLeft; anteLeft = 0; prev = lv; const el = vs.filter(([i]) => put[i] >= lv - 1e-9); if (!el.length) { const i = put.indexOf(lv); st[i] += amt; continue; } const m = Math.max(...el.map((z) => z[1])), ws = el.filter((z) => z[1] === m); ws.forEach(([i]) => (st[i] += amt / ws.length)); }
          return st; };
        const c1 = val(fin(true)), f1 = val(fin(false)); vc += c1; vf += f1; if (w === 1) { if (v[0] === mx) { vw += c1; nw++; } else { vl += c1; nl++; } } }
      chips += e1 * pot1 + side * (v[0] > other ? 1 : v[0] === other ? .5 : 0); }
    own = `own: main-pot eq ${pc(sum / n)} pot share ${pc(chips / n / (turn.pot + turn.toCall))} EVcall chips ${(chips / n - turn.toCall).toFixed(2)}` + (g.mode === 'icm' && last ? ` ICM need ${pc((vf / 6000 - vl / nl) / (vw / nw - vl / nl))} diff ${((vc - vf) / 6000).toFixed(2)}` : '');
  }
  if (g.mode !== 'icm' && ev.need) diffs.push(ev.need - price);
  console.log(`${g.mode} ${plan.stacks.length}h ${plan.labels[hero]}${last ? '' : ' (behind ' + (plan.stacks.length - 1 - hero) + ')'} ${HAND_CLASSES[plan.cls[hero]].label} others ${turn.others.length} stacks h${plan.stacks[hero].toFixed(1)} o${plan.stacks[o].toFixed(1)} c${plan.stacks[q].toFixed(1)} | pot ${turn.pot.toFixed(2)} call ${turn.toCall.toFixed(2)} price ${pc(price)} | app eq ${pc(ev.equity)} need ${pc(ev.need)} diff ${ev.diff.toFixed(2)}±${ev.se.toFixed(2)} | ${own}`);
}
if (diffs.length) { const a = diffs.map(Math.abs).sort((x, y) => x - y); console.log(`chipEV |need - price|: n ${a.length} median ${pc(a[a.length >> 1])} p90 ${pc(a[Math.floor(a.length * .9)])} max ${pc(a[a.length - 1])}, rounded differs ${diffs.filter((d) => Math.abs(d) >= .01).length}`); }
