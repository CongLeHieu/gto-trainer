// Referee for side pots after a shove (B-135): random stacks, ranges and hero choices; own pot count, order, rules. npx vite-node qa/scripts/r12-realism-side.mts [hands]
import { evaluate } from '../../src/lib/evaluator';
import { HAND_CLASSES } from '../../src/lib/hands';
import { posts } from '../../src/lib/chips';
import { playTable, type TableView } from '../../src/lib/play/tableHand';
import { tableRecord } from '../../src/lib/play/tableRun';
import { dealPlan, defaultRunConfig, finishHand, resolveHand, sideStart, startRun, type HandResult } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
const N = +(process.argv[2] ?? 20000), R = Math.random, base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
const c: Record<string, number> = {}, ex: Record<string, string[]> = {}; const inc = (k: string, e?: string) => { c[k] = (c[k] ?? 0) + 1; if (e && (ex[k] ??= []).length < 3) ex[k].push(e); };
const sum = (x: readonly number[]) => x.reduce((a, y) => a + y, 0);
for (let i = 0; i < N; i++) {
  const size = [3, 4, 6, 8, 9][i % 5]; const st = startRun({ ...base, tableSize: 8 }, { ...defaultRunConfig(base), start: 'mid' as never, avgBb: 10 }, (i * 7919) >>> 0);
  let k = 0; st.seats.forEach((x, q) => { if (x && x.id !== 0 && k++ >= size - 1) { st.fieldCount++; st.fieldChips += x.chips; st.seats[q] = null; } });
  st.seats.forEach((x) => { if (x) { const v = Math.round(40 * [0.2 + R(), 1 + 3 * R(), 4 + 8 * R(), 12][Math.floor(4 * R())]) / 40; st.fieldChips += x.chips - v; x.chips = v; } });
  const big = st.seats.filter(Boolean); if (R() < 0.3) { const x = big[Math.floor(R() * big.length)]!; st.fieldChips -= 20; x.chips += 20; }
  const occ = st.seats.flatMap((x, q) => (x ? [q] : [])); st.button = occ[Math.floor(R() * occ.length)];
  const plan = dealPlan(structuredClone(st)), n = plan.stacks.length, hero = plan.heroPos;
  const all = () => { const f = 0.25 + 0.6 * R(); return HAND_CLASSES.map(() => f); };
  const strat = { push: plan.stacks.map(all), call: plan.stacks.map(() => plan.stacks.map(all)), forced: [] as boolean[][] };
  const first = resolveHand(plan, strat), ha = first.stop ? (R() < 0.15 && first.canOver ? 'over' : 'play') : null;
  const res = (first.stop ? resolveHand(plan, strat, ha as never) : first) as HandResult;
  const go = sideStart(plan, strat, res); if (!go || !res.inHand.includes(hero)) { inc('no side'); continue; }
  inc('side ' + (ha ?? 'blind')); const { ante, live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
  const tag = `i${i} ${plan.stacks.map((x) => x.toFixed(2)).join('/')} hero${hero}`; const views: TableView[] = [];
  const deps = { preflop: async () => { throw Error('pre'); }, solve: async () => { throw Error('solve'); }, pause: async () => {}, show: (v: TableView) => views.push(structuredClone(v)),
    choose: async (v: TableView) => {
      const a = v.ask!, me = v.seats[hero], bets = v.seats.map((x) => x.bet), lvl = Math.max(...bets), kinds = a.options.map((o) => o.kind);
      const need = Math.min(me.behind, lvl - me.bet); if (Math.abs(need - a.toCall) > 1e-6) inc('BAD tocall', tag + ` ${need} ${a.toCall}`);
      if (need > 1e-9 ? !kinds.includes('fold') || !kinds.includes('call') : !kinds.includes('check') || kinds.includes('fold')) inc('BAD options', tag + kinds);
      const foe = v.seats.some((x, p) => p !== hero && x.inHand && x.behind > 1e-9); if (foe && me.behind > need + 1e-9 && !kinds.includes('allin')) inc('no allin', tag + ' ' + kinds + JSON.stringify(v.acts.slice(-5)));
      if (lvl < 1e-9 && a.size && Math.abs(a.size.min - Math.min(1, me.behind)) > 0.06) inc('BAD min', tag + a.size.min);
      if (!a.ungraded) inc('note not ungraded', tag + a.note);
      if (new Set(a.options.map((o) => o.label)).size !== a.options.length) inc('BAD dup labels', tag + a.options.map((o) => o.label));
      if (foe && !a.size && me.behind > need + 1.2) inc('no free size', tag + JSON.stringify(a.options));
      inc('asks'); return a.size && R() < 0.3 ? { to: Math.round(10 * (a.size.min + R() * (a.size.max - a.size.min))) / 10 } : Math.floor(R() * a.options.length); } };
  let v: TableView; try { v = await playTable(plan, { openBb: 2.2, sbLimp: true }, deps as never, go); } catch (e) { inc('THROW ' + (e as Error).message, tag); continue; }
  // replay the acts with own rules
  const paid = [...go.paid], inn = [...go.inHand], ord = [n - 2, n - 1, ...Array.from({ length: n - 2 }, (_, p) => p)]; let bad = '';
  for (const s of ['flop', 'turn', 'river']) {
    const acts = v.acts.filter((a) => a.street === s), bet = plan.stacks.map(() => 0), done = new Set<number>(); let at = -1;
    for (const a of acts) {
      const beh = (p: number) => live[p] - paid[p], top = Math.max(...bet); let q = -1;
      for (let d = 1; d <= n; d++) { const x = ord[(at + d) % n]; if (inn[x] && beh(x) > 1e-9 && (bet[x] < top - 1e-9 || !done.has(x))) { q = x; break; } }
      if (q !== a.seat) bad ||= `order ${s} want ${q} got ${a.seat} ${a.text}`; at = ord.indexOf(a.seat); done.add(a.seat);
      const num = +(a.text.match(/[\d.]+/)?.[0] ?? 0), p = a.seat;
      if (/^Fold/.test(a.text)) { if (top - bet[p] < 1e-9) bad ||= 'fold for free'; inn[p] = false; }
      else if (/^Check/.test(a.text)) { if (top - bet[p] > 1e-9) bad ||= 'check facing bet'; }
      else { const to = /^Call/.test(a.text) ? Math.min(top, bet[p] + beh(p)) : /^All/.test(a.text) ? bet[p] + beh(p) : num; if (/^Call/.test(a.text) && Math.abs(to - bet[p] - num) > 0.051) bad ||= `call text ${num} vs ${to - bet[p]}`; paid[p] += to - bet[p]; bet[p] = to; }
    }
  }
  if (bad) inc('BAD ' + bad.split(' ')[0], tag + ' ' + bad + JSON.stringify(v.acts.filter((a) => a.street !== 'preflop')));
  // own settlement: each layer
  const put = paid, fin = live.map((x, p) => x - paid[p]), alive = inn.flatMap((x, p) => (x ? [p] : [])), sc = (p: number) => evaluate([...plan.cards[p], ...plan.board]);
  let prev = 0, dead = sum(ante); for (const l of [...new Set(put)].sort((a, b) => a - b)) { if (l <= prev) continue; let amt = sum(put.map((x) => Math.max(0, Math.min(x, l) - prev))); let el = alive.filter((p) => put[p] >= l - 1e-9); amt += dead; dead = 0; if (!el.length) el = alive; const t = Math.max(...el.map(sc)), w = el.filter((p) => sc(p) === t); w.forEach((p) => { fin[p] += amt / w.length; }); prev = l; }
  const f = v.result!.final; if (Math.abs(sum(f) - sum(plan.stacks)) > 1e-6) inc('BAD conserve', tag);
  if (!bad && f.some((x, p) => Math.abs(x - fin[p]) > 0.11)) inc('BAD payout', tag + ` ${f.map((x) => x.toFixed(2))} want ${fin.map((x) => x.toFixed(2))} put ${put.map((x) => x.toFixed(2))} in ${alive}`);
  if (views.some((x) => x.status !== 'done' && !x.result && Math.abs(x.pot + sum(x.seats.map((y) => y.behind)) - sum(plan.stacks)) > 1e-6)) inc('BAD pot on screen', tag);
  for (const x of views) if (!x.runout?.match(/đã all-in, /) && !x.runout?.startsWith('Mọi') && x.status !== 'done' && x.seats.some((y, p) => p !== hero && y.cards)) { inc('BAD cards early', tag); break; }
  if (ha === 'over') { const a = go.acts; const o = a.findIndex((x) => x.seat === hero); if (a.slice(0, o).some((x) => /^Call/.test(x.text) && parseFloat(x.text.slice(5)) > live[go.acts[0].seat] + 0.1)) inc('over story order', tag + JSON.stringify(a)); }
  const late = v.acts.some((a) => a.seat === hero && a.street !== 'preflop' && a.text === 'Fold'); if (late) { inc('hero folded late'); if (f[hero] > live[hero] - put[hero] + 1e-6) inc('BAD folded wins', tag); }
  if (v.decisions.some((d) => d.grade)) inc('graded post', tag + JSON.stringify(v.decisions.map((d) => d.title + d.grade + d.how)));
  const nx = finishHand(st, plan, v.result!, { free: true, table: tableRecord(st, plan, v).table }), busts = f.flatMap((x, p) => (x < 1e-9 ? [p] : [])); if (busts.length > 1) inc('double bust'); if (f[hero] < 1e-9) { inc('hero bust'); if (!nx.finish) inc('BAD no finish', tag); } else if (nx.finish) inc('BAD finish', tag);
  for (const x of f) if (x > 1e-9 && x < 0.02) inc('sliver', tag + f);
  if (!nx.finish) { const tot = sum(nx.seats.map((x) => x?.chips ?? 0)) + nx.fieldChips, was = sum(st.seats.map((x) => x?.chips ?? 0)) + st.fieldChips; if (Math.abs(tot - was) > 1e-6) inc('BAD run chips', tag + tot + ' ' + was); }
  const want = v.decisions.filter((d) => d.options.length > 1).length + 1; if ((nx.free ?? 0) + nx.decisions.length !== want) inc('BAD count', tag);
}
console.log(c); for (const [k, e] of Object.entries(ex)) console.log('##', k, '\n  ', e.join('\n   '));
