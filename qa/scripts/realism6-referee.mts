// Independent referee of the small-raise hands of the tournament run (round realism-6).
// npx vite-node qa/scripts/realism6-referee.mts <hands> <avgBb> <seed> <policy: tight|loose|big|limp> [start] [tableSize] [iterations]
import { rng } from '../../src/lib/cards';
import { posts } from '../../src/lib/chips';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { hasRaises, playTable, TableView } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
const [N, avg, seed] = [2, 3, 4].map((i) => +process.argv[i]), policy = process.argv[5], start = (process.argv[6] ?? 'mid') as 'mid', size = +(process.argv[7] ?? 8), it = +(process.argv[8] ?? 6);
const base = withTableSize(withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), size as 8), m = shippedTieMatrix();
const bad: Record<string, string[]> = {}, note = (k: string, x: string) => { (bad[k] ??= []).push(x); };
const cnt: Record<string, number> = {}, inc = (k: string, x = 1) => { cnt[k] = (cnt[k] ?? 0) + x; };
for (let h = 0; h < N; h++) {
  const id = seed * 1000 + h, st = startRun(base, { ...defaultRunConfig(base), start, avgBb: 10, model: 'chipEV' }, id);
  for (const x of st.seats) if (x) x.chips *= avg / 10;
  // SEATS=4: only so many players at the table
  if (process.env.SEATS) { const v = st.seats.map((x, i) => (x && x.id !== 0 ? i : -1)).filter((i) => i >= 0); for (const i of v.slice(+process.env.SEATS - 1)) st.seats[i] = null; st.button = st.seats.findIndex((x) => x); if (id % 3) { const o = st.seats.flatMap((x, i) => (x ? [i] : [])); st.button = o[id % o.length]; } }
  const plan = dealPlan(st);
  if (!hasRaises(plan.stacks)) { inc('short'); continue; }
  const sol = solveMultiPushFold(m, plan.game, { evs: false, maxIterations: 40 }), rand = rng(id), { ante, live } = posts({ stacks: plan.stacks, ante: plan.game.ante }), H = plan.heroPos, n = plan.stacks.length;
  const deps = nodeDeps(() => 0, { iterations: it });
  let asks = 0;
  const tag = () => `id ${id} hero ${plan.labels[H]} ${plan.stacks.map((x) => x.toFixed(1)).join('/')}`;
  const v = await playTable(plan, { openBb: base.open.openBb, sbLimp: base.open.sb === 'limpRaise' }, {
    preflop: preflopOf, solve: deps.solve,
    choose: async (x) => {
      asks++;
      const a = x.ask!, o = a.options, paid = x.seats.map((s, p) => live[p] - s.behind), me = paid[H] + a.toCall, left = x.seats[H].behind;
      const winnable = ante.reduce((s, y) => s + y, 0) + paid.reduce((s, y) => s + Math.min(y, me), 0);
      if (a.toCall > 0) { inc('asks with a price'); if (a.pot - winnable > 0.05) { inc('price wrong'); note('price', `${tag()} ${x.street}: shown pot ${a.pot.toFixed(1)} call ${a.toCall.toFixed(1)} = ${(100 * a.toCall / (a.pot + a.toCall)).toFixed(0)}%, true pot ${winnable.toFixed(1)} = ${(100 * a.toCall / (winnable + a.toCall)).toFixed(0)}% ${plan.cards[H]} graded:${a.ungraded ? 'no' : 'yes'}`); } }
      const others = x.seats.some((s, p) => p !== H && s.inHand && s.behind > 0.01);
      if (!others && a.toCall <= 0) note('asked with nothing to decide', tag());
      if (a.toCall > 0 && me - a.toCall >= Math.max(...paid.filter((_, p) => p !== H && x.seats[p].inHand)) - 1e-9) note('asked to pay a bet already matched', `${tag()} call ${a.toCall}`);
      if (others && left > a.toCall + 0.05 && !a.size && !o.some((y) => ['raise', 'bet', 'allin'].includes(y.kind))) note('no raise or bet offered', `${tag()} ${x.street} [${o.map((y) => y.label)}] ${x.acts.filter((y) => y.text !== 'Fold').map((y) => plan.labels[y.seat] + ' ' + y.text).join(', ')}`);
      const pas = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), up = o.findIndex((y) => y.kind === 'raise' || y.kind === 'bet'), r = rand();
      if (policy === 'tight') return 0;
      if (policy === 'big' && x.street === 'preflop' && a.size && !x.acts.some((y) => y.text !== 'Fold') && r < 0.8) return { to: Math.min(a.size.max, Math.max(a.size.min, 6)) };
      if (policy === 'limp' && x.street === 'preflop' && a.toCall <= 1) return pas;
      if (r < 0.15 && a.size) { const t = a.size.min + rand() ** 2 * (a.size.max - a.size.min); return { to: Math.round(10 * t) / 10 < a.size.min ? a.size.min : Math.min(a.size.max, Math.round(10 * t) / 10) }; }
      return r < 0.35 && up >= 0 ? up : r < 0.95 ? pas : 0;
    }, show: () => {},
  });
  inc('hands');
  const mine = v.acts.filter((a) => a.seat === H).length;
  if (mine !== asks) { inc('hands with a hero action nobody asked for'); note('AUTO', `${tag()} asks ${asks} acts ${mine}: ${v.acts.filter((a) => a.text !== 'Fold').map((a) => `${a.street} ${a.seat === H ? '*' : ''}${plan.labels[a.seat]} ${a.text}`).join(', ')} || ${v.decisions.filter((d) => d.options.length === 1).map((d) => d.title)}`); }
  if (v.acts.some((a) => a.street !== 'preflop')) {
    inc('hands with streets'); const f = v.acts.filter((a) => a.street === 'flop'), seats = new Set(f.map((a) => a.seat)); if (seats.size === 2) { inc('HU flops'); if (f[0].seat === H) inc('HU flops hero first'); } else inc('multiway flops');
    const order = n === 2 ? [1, 0] : [...Array(n).keys()].map((i) => (n - 2 + i) % n), pos = [...seats].map((s) => order.indexOf(s)); if (pos.some((x, i) => i && x < pos[i - 1])) note('order', tag());
  }
  const sum = v.result!.final.reduce((a, x) => a + x, 0) - plan.stacks.reduce((a, x) => a + x, 0); if (Math.abs(sum) > 1e-6) note('chips', tag());
  // villains before the flop
  let raises = 0, limp = false; const voluntary = new Set<number>(), raised = new Set<number>();
  for (const a of v.acts.filter((a) => a.street === 'preflop')) {
    const k = a.text.split(' ')[0], S = plan.stacks[a.seat] < 15 ? '<15' : plan.stacks[a.seat] < 25 ? '15-25' : '25+', L = plan.labels[a.seat];
    if (a.seat !== H) {
      if (raises === 0 && !limp && !voluntary.size && a.seat < n - 1) { inc(`RFI ${L} ${S} n`); if (k !== 'Fold') inc(`RFI ${L} ${S} ${k}`); }
      else if (raises === 1) { const w = a.seat === n - 1 ? 'BB' : a.seat === n - 2 ? 'SB' : 'other'; inc(`vs1 ${w} ${S} n`); inc(`vs1 ${w} ${S} ${k}`); }
      else if (raises >= 2) { inc(`vs2+ ${S} n`); inc(`vs2+ ${S} ${k}`); }
      else if (limp) { inc(`vsLimp ${S} n`); inc(`vsLimp ${S} ${k}`); }
    }
    if (k === 'Raise' || k === 'All-in') { raises++; } else if (k === 'Limp') limp = true;
    if (['Raise', 'All-in', 'Call', 'Limp'].includes(k)) voluntary.add(a.seat); if (['Raise', 'All-in'].includes(k)) raised.add(a.seat);
  }
  for (let p = 0; p < n; p++) if (p !== H) { inc('seats'); if (voluntary.has(p)) inc('VPIP'); if (raised.has(p)) inc('PFR'); }
  if (!v.seats[H].inHand && v.result!.inHand.length > 1) { inc('showdown without hero'); const raises = v.acts.some((a) => /All-in/.test(a.text)); if (!raises) inc('checked down after the hero folded'); }
  for (const d of v.decisions) inc(`grade ${d.street} ${d.grade ? 'graded' : `none: ${d.reason}`}`);
  if (process.env.V) console.log(tag(), v.acts.filter((a) => a.text !== 'Fold' || a.seat === H).map((a) => `${a.street[0]}:${a.seat === H ? '*' : ''}${plan.labels[a.seat]} ${a.text}`).join(', '), '=>', v.result!.pots.map((x) => `${x.amount.toFixed(1)}:${x.winners.map((w) => plan.labels[w])}`).join(' '), '\n   ', v.decisions.map((d) => `[${d.title}: ${d.options[d.chosen].label} ${d.grade ?? d.reason} ${d.loss ? d.loss[d.chosen]?.toFixed(2) : ''}]`).join(' '));
}
console.log(Object.keys(cnt).sort().map((k) => `${k}: ${cnt[k]}`).join('\n'));
for (const [k, x] of Object.entries(bad)) console.log(`\n## ${k} (${x.length})\n${x.slice(0, 12).join('\n')}`);
