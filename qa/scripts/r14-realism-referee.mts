// Independent referee of push/fold hands of the tournament run with all-ins over a shove (realism-14).
// npx vite-node qa/scripts/r14-realism-referee.mts <seconds> <seed> <size> <ante: preset|bb|classic>
import { posts } from '../../src/lib/chips';
import { evaluate } from '../../src/lib/evaluator';
import { rng } from '../../src/lib/cards';
import { classOf } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { dealPlan, defaultRunConfig, finishHand, resolveHand, sideStart, startRun, playersLeft, handText } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const [secs, seed, size] = [2, 3, 4].map((i) => +process.argv[i]), anteArg = process.argv[5] ?? 'preset';
let base: any = withTableSize(withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), size as 8);
if (anteArg !== 'preset') base = { ...base, ante: { type: anteArg, amount: anteArg === 'bb' ? 1 : 0.125 } };
const m = shippedTieMatrix(), R = rng(seed), t0 = Date.now();
const cnt: Record<string, number> = {}, ex: Record<string, string[]> = {}, inc = (k: string, e?: string) => { cnt[k] = (cnt[k] ?? 0) + 1; if (e && (ex[k] ??= []).length < 3) ex[k].push(e); };
const E = 1e-7;
const shuffle = (k: number) => { const d = Array.from({ length: 52 }, (_, i) => i); for (let i = 0; i < k; i++) { const j = i + Math.floor(R() * (52 - i)); [d[i], d[j]] = [d[j], d[i]]; } return d; };
for (let h = 0; Date.now() - t0 < secs * 1000; h++) {
  const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, seed * 10000 + h);
  // whole chips of 1/40 bb, some equal stacks
  for (const x of st.seats) if (x) { const r = R(); x.chips = r < 0.1 ? 3 : r < 0.2 ? 6 : Math.round(40 * (r < 0.35 ? 0.1 + 2 * R() : 1 + 11.4 * R())) / 40; }
  st.total = st.fieldChips + st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0);
  const plan0 = dealPlan(st), n = plan0.stacks.length, sol = solveMultiPushFold(m, plan0.game, { evs: false, maxIterations: 25 });
  inc('tables');
  for (let d = 0; d < 150; d++) {
    const deck = shuffle(2 * n + 5), cards = plan0.stacks.map((_, p) => [deck[2 * p], deck[2 * p + 1]] as [number, number]);
    const H = d % n, plan = { ...plan0, heroPos: H, cards, cls: cards.map(([a, b]) => classOf(a, b)), u: cards.map(() => R()), board: deck.slice(2 * n, 2 * n + 5) };
    const tag = () => `table ${h} deal ${d} ${plan.stacks.map((x, p) => plan.labels[p] + (p === H ? '*' : '') + x.toFixed(2)).join(' ')}`;
    // who pays ante or blind first is the app's own convention (chips.ts)
    const at = plan.game.ante as any, { ante, blind: post, live } = posts({ stacks: plan.stacks, ante: at }), broke = live.map((s, p) => s <= post[p] + E);
    const acts: any[] = []; let r: any = resolveHand(plan, sol, acts), turns = 0; const stops: any[] = [];
    while (r.stop) {
      turns++; stops.push(r);
      if (turns > 3) { inc('BAD more than 3 turns', tag()); break; }
      if (turns > 1) inc('second turns');
      const opts = ['play', 'fold', ...(r.canOver ? ['over'] : [])], a = opts[Math.floor(R() * opts.length)];
      acts.push(a); r = resolveHand(plan, sol, acts);
    }
    if (r.stop) continue;
    inc('hands');
    // replay
    const bet = [...post], inH = plan.stacks.map((_, p) => true), acted = plan.stacks.map(() => false), since = [...post].map(() => 0); let to = 1, last = 1, k = 0, hs = 0; const line = r.line, desc = () => tag() + ' | ' + line.map((x: any) => `${plan.labels[x.seat]} ${x.act} +${x.add.toFixed(2)}`).join(', ');
    const owes = (p: number) => inH[p] && !broke[p] && bet[p] < live[p] - E && (bet[p] < to - E || !acted[p]);
    const shoved = () => line.slice(0, k).some((x: any) => x.act === 'shove');
    let p = 0, guard = 0;
    while (guard++ < 5 * n) {
      if (owes(p)) {
        const rivals = plan.stacks.some((_, q) => q !== p && inH[q] && live[q] > bet[q] + E && !broke[q] ? live[q] > Math.max(to, bet[q]) + E || true : false);
        const e = line[k];
        if (p === n - 2 && broke[n - 1] && bet[p] >= live[n - 1] - E && !shoved()) { acted[p] = true; p = (p + 1) % n; continue; }
        const alone = inH.filter(Boolean).length === 1;
        if (alone) break;
        if (!e || e.seat !== p) {
          // only a seat with nothing to pay and nobody to raise may be passed over
          const canRaise = live[p] > to + E && plan.stacks.some((_, q) => q !== p && inH[q] && live[q] > to + E);
          if (bet[p] < Math.min(to, live[p]) - E || (canRaise && shoved())) inc('BAD seat passed over', desc() + ' seat ' + plan.labels[p]);
          acted[p] = true; p = (p + 1) % n; continue;
        }
        k++;
        const canRaise = live[p] > to + E && plan.stacks.some((_, q) => q !== p && inH[q] && !broke[q] && live[q] > to + E && (bet[q] < live[q] - E));
        if (p === H && (shoved() && e.act !== 'shove')) {
          const s = stops[hs];
          if (!s) { if (bet[p] < Math.min(to, live[p]) - E || canRaise) inc('BAD hero not asked', desc()); }
          else {
            hs++;
            const call = Math.min(to, live[p]) - bet[p], all = [...bet, ...ante].reduce((a, x) => a + x, 0), win = ante.reduce((a, x) => a + x, 0) + bet.reduce((a, x) => a + Math.min(x, live[p]), 0);
            if (Math.abs(s.toCall - call) > E) inc('BAD price', desc() + ` shown ${s.toCall} true ${call}`);
            if (Math.abs(s.potAll - all) > E || Math.abs(s.pot - win) > E) inc('BAD pot', desc());
            if (s.paid?.some((x: number, q: number) => Math.abs(x - bet[q]) > E)) inc('BAD chips in front', desc());
            const reopened = !acted[p] || since[p] >= last - E; // since: raise(s) faced since he acted
            if (s.canOver && acted[p] && !reopened) inc('ILLEGAL all-in offered after an under-raise', desc() + ` faces +${since[p].toFixed(2)}, full raise ${last.toFixed(2)}`);
            if (s.canOver !== (canRaise && reopened) && !(s.canOver && !reopened)) inc(s.canOver ? 'BAD raise offered with nobody to answer' : 'BAD raise missing', desc());
            if (s.canOver && live[p] >= to + last + E + 0.05) inc('a raise smaller than all-in exists');
            if (acted[p]) inc(s.canOver ? 'second turn with all-in' : 'second turn call/fold');
          }
        } else if (p === H && e.act === 'shove') hs++; else if (p === H && !shoved()) hs++;
        if (e.act === 'fold' || e.act === 'callFold') { if (bet[p] >= Math.min(to, live[p]) - E && shoved()) inc('folded for free (' + (p === H ? 'hero' : 'villain') + ')', desc()); inH[p] = false; if (e.act === 'callFold') inc('callFold'); }
        else {
          const want = e.act === 'shove' || (e.act === 'over') ? live[p] : Math.min(to, live[p]);
          if (Math.abs(bet[p] + e.add - Math.max(want, bet[p])) > E) inc('BAD chips of an action', desc());
          bet[p] += e.add;
          if (e.act === 'over') { inc('over'); if (!canRaise) inc('BAD over with nobody to answer', desc()); if (acted[p] && since[p] < last - E) inc('ILLEGAL all-in made after an under-raise', desc()); }
          if (bet[p] > to + E) { const up = bet[p] - to; for (let q = 0; q < n; q++) if (q !== p) since[q] += up; if (up >= last - E) last = up; to = bet[p]; }
        }
        acted[p] = true; since[p] = 0;
      }
      p = (p + 1) % n;
      if (!plan.stacks.some((_, q) => owes(q))) break;
    }
    if (k !== line.length) inc('BAD action out of turn or after the end', desc());
    // who is in
    const alive = plan.stacks.map((_, q) => q).filter((q) => inH[q]);
    if (alive.join() !== r.inHand.join()) inc('BAD players in', desc() + ` mine ${alive} app ${r.inHand}`);
    if (r.paid.some((x: number, q: number) => Math.abs(x - bet[q]) > E)) inc('BAD paid', desc());
    // my own payout, one layer at a time
    const fin = live.map((s, q) => s - bet[q]), sc = new Map(alive.map((q) => [q, evaluate([...cards[q], ...plan.board])]));
    const layer = (put: number[]) => { const c = [...put]; for (;;) { const on = c.map((x, q) => (x > E ? q : -1)).filter((q) => q >= 0); if (!on.length) break; const x = Math.min(...on.map((q) => c[q])); on.forEach((q) => { c[q] -= x; }); const el = on.filter((q) => inH[q]); if (on.length === 1) { fin[on[0]] += x; continue; } if (!el.length) { on.forEach((q) => { fin[q] += x; }); continue; } const b = Math.max(...el.map((q) => sc.get(q)!)), w = el.filter((q) => sc.get(q) === b); w.forEach((q) => { fin[q] += x * on.length / w.length; }); } };
    layer(bet); if (at.type === 'classic') layer(ante); else { const b = Math.max(...sc.values()), w = alive.filter((q) => sc.get(q) === b), a = ante.reduce((x, y) => x + y, 0); w.forEach((q) => { fin[q] += a / w.length; }); }
    if (fin.some((x, q) => Math.abs(x - r.final[q]) > 1e-6)) inc('BAD payout', desc() + ` mine ${fin.map((x) => x.toFixed(2))} app ${r.final.map((x: number) => x.toFixed(2))}`);
    if (Math.abs(r.final.reduce((a: number, x: number) => a + x, 0) - plan.stacks.reduce((a, x) => a + x, 0)) > 1e-6) inc('BAD chips not conserved', desc());
    if (sideStart(plan, sol, r)) inc('goes on to a side pot');
    // busts: TDA rule 22 ranks by the stack after the ante
    const out = r.final.map((x: number, q: number) => (x < 1e-9 ? q : -1)).filter((q: number) => q >= 0);
    if (H === plan0.heroPos) { const nx = finishHand(st, plan as any, r); const sum = nx.fieldChips + nx.seats.reduce((a, x) => a + (x?.chips ?? 0), 0); if (!nx.finish && Math.abs(sum - st.total) > 1e-6) inc('BAD run chips', desc());
      if (out.length > 1) { const line0 = nx.log.find((x) => x.no === plan.no)!.text; inc('double bust'); const pl = out.map((q: number) => ({ q, s: live[q], place: +(line0.match(new RegExp(`(?:^|[ (])${plan.labels[q].replace('+', '\\+')}\\)? bị loại \\((?:đồng )?hạng (\\d+)`))?.[1] ?? NaN), tie: new RegExp(`(?:^|[ (])${plan.labels[q].replace('+', '\\+')}\\)? bị loại \\(đồng`).test(line0) }));
        for (const a of pl) for (const b of pl) if (a.q < b.q) { if (Math.abs(a.s - b.s) < E) { inc('equal stacks after the ante'); if (a.place !== b.place) inc('PLACE equal stacks after the ante, different places', tag() + ' | ' + line0); } else if ((a.s > b.s) !== (a.place < b.place)) inc('PLACE bigger stack after the ante placed lower', tag() + ' | ' + line0); } } }
  }
}
console.log(process.argv.slice(2).join(' '), cnt); for (const [k, v] of Object.entries(ex)) console.log('##', k, '\n  ' + v.join('\n  '));
