// Verification probes of round realism-6 after the fixes. npx vite-node qa/scripts/realism6-verify.mts <part> [args]
//   sizes           how the BB and the field answer opens of 2, 3.5, 5, 6, 7, 10bb (LJ, 30bb, stop before the flop)
//   flip            the call of a jam after an own open of 3.5, 5, 6bb: model against the real price
//   icm <start> <avg> <hands> <seed> [loose|tight] [tableSize]   hands near the money with the ICM solutions
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { vsRange } from '../../src/lib/chips';
import { playTable, hasRaises } from '../../src/lib/play/tableHand';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize } from '../../src/lib/tournament';
import { readFileSync } from 'node:fs';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), part = process.argv[2], base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
const W = (r: ArrayLike<number>) => HAND_CLASSES.reduce((a, c, h) => a + r[h] * c.combos.length, 0) / 1326;
if (part === 'sizes') {
  const memo = new Map<string, ReturnType<typeof preflopOf>>(), pre: typeof preflopOf = (g, k) => { const key = JSON.stringify([g, k]); let r = memo.get(key); if (!r) memo.set(key, (r = preflopOf(g, k))); return r; };
  for (const size of (process.argv[3] ? process.argv[3].split(",").map(Number) : [2, 3.5, 5, 6, 7, 10])) {
    const bbs: Record<string, number> = {}, mid: Record<string, number> = {}; let wins = 0, hands = 0;
    for (let i = 0; i < 300; i++) {
      const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, 9000 + i), d = dealPlan(st), stacks = Array(8).fill(30), plan = { ...d, stacks, heroPos: 2, game: { ...d.game, stacks } };
      let opened = false, last: string[] = [];
      try {
        await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: pre, solve: nodeDeps(() => 0).solve, show: (v) => { last = v.acts.map((a) => `${a.seat} ${a.text}`); if (v.street !== 'preflop') throw new Error('enough'); },
          choose: async (v) => { if (opened || v.acts.some((x) => x.text !== 'Fold')) throw new Error('enough'); opened = true; return { to: size }; } });
        } catch (e) { if ((e as Error).message !== 'enough') throw e; }
      if (!opened) continue;
      hands++;
      const after = last.slice(3).map((x) => [+x.split(' ')[0], x.split(' ')[1]] as const); let first = true;
      for (const [p, k] of after) { if (p === 2) break; if (first) { const c = p === 7 ? bbs : mid; c[k] = (c[k] ?? 0) + 1; } if (k !== 'Fold') { first = false; } }
      if (after.every(([, k]) => k === 'Fold')) wins++;
    }
    console.log(`LJ opens ${size}bb (${hands} hands, any two): all fold ${wins}; seats before the BB, nobody in yet`, mid, '; BB alone', bbs);
  }
}
if (part === 'flip') {
  const stacks = [30, 30, 30, 30, 30, 18, 30, 30];
  for (const open of [2, 3.5, 5, 6]) {
    const at = Math.min(5, open), r = await preflopOf({ n: 8, stackBb: 30, stacks, ante: { type: 'bb', amount: 1 }, openBb: at, sbLimp: true }, 2), jam = r.vsRaise[5]!, range = Array.from(jam.freq[jam.actions.indexOf('allin')]), node = r.vsResponderJam[5]!, c = node.actions.indexOf('call');
    const pot = 2.5 + open + 18, call = 18 - open, out: string[] = [];
    HAND_CLASSES.forEach((x, h) => { const e = vsRange(m, h, range)[1], real = e * (pot + call) - call, model = node.ev[c][h] - node.ev[1 - c][h]; if (Math.sign(real) !== Math.sign(model) && Math.abs(real) + Math.abs(model) > 0.4) out.push(`${x.label} real ${real.toFixed(2)} model ${model.toFixed(2)}`); });
    console.log(`open ${open}bb, BTN 18bb jams ${(100 * W(range)).toFixed(1)}%: call/fold turned round for ${out.length} classes ${out.join(', ')}`);
  }
}
if (part === 'icm') {
  const [start, avg, N, seed, how = 'loose', size = '8'] = process.argv.slice(3), b2 = withTableSize(base, +size as 8), count: Record<string, number> = {};
  const svc = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(`public/preflop/${PREFLOP_GRID_ID}/${n}.json`, 'utf8')) });
  let fails = 0;
  for (let h = 0; h < +N; h++) {
    const id = +seed * 1000 + h, st = startRun(b2, { ...defaultRunConfig(b2), start: start as 'bubble', avgBb: +avg, model: 'auto' }, id), r = rng(id); let slow = 0;
    // TINY=1.4: one villain is left with so many bb
    if (process.env.TINY) { const x = st.seats.find((y) => y && y.id !== 0)!; x.chips = +process.env.TINY * st.seats.find((y) => y && y.id === 0)!.chips / +avg; }
    const plan = dealPlan(st);
    if (!hasRaises(plan.stacks)) { console.log(id, 'push/fold table', plan.stacks.map((x) => x.toFixed(0)).join('/')); continue; }
    const v = await playTable(plan, { openBb: b2.open.openBb, sbLimp: b2.open.sb === 'limpRaise', autoFold: how === 'auto' }, {
      preflop: async (g, k, icm) => { const t = Date.now(); try { return await (icm ? svc.getIcm(g, k, icm) : svc.get(g, k)); } catch (e) { fails++; console.log('  preflop failed:', (e as Error).message); throw e; } finally { slow = Math.max(slow, Date.now() - t); } }, solve: nodeDeps(() => 0, { iterations: 6 }).solve, show: () => {},
      choose: async (x) => { const o = x.ask!.options, pas = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), up = o.findIndex((y) => y.kind === 'raise' || y.kind === 'bet'), q = r(); return how === 'tight' ? 0 : q < 0.3 && up >= 0 ? up : q < 0.85 ? pas : 0; },
    });
    for (const d of v.decisions) { const k = `${d.street === 'preflop' ? 'pre' : 'post'} ${d.grade ? 'graded' : d.reason}`; count[k] = (count[k] ?? 0) + 1; }
    const sum = v.result!.final.reduce((a, x) => a + x, 0) - plan.stacks.reduce((a, x) => a + x, 0);
    console.log(`${id} ${plan.game.mode} left ${plan.left} n${plan.stacks.length} hero ${plan.labels[plan.heroPos]} ${plan.stacks.map((x) => x.toFixed(1)).join('/')} ${(slow / 1000).toFixed(1)}s${Math.abs(sum) > 1e-6 ? ' CHIPS WRONG' : ''}${v.autoFolded ? ' AUTOFOLD' : ''}\n   ${v.acts.filter((a) => a.text !== 'Fold' || a.seat === v.hero).map((a) => `${a.street[0]}:${a.seat === v.hero ? '*' : ''}${v.seats[a.seat].label} ${a.text}`).join(', ')} => ${v.result!.pots.map((x) => `${x.amount.toFixed(1)}:${x.winners.map((w) => v.seats[w].label)}`).join(' ')}\n   ${v.decisions.map((d) => `[${d.title}: ${d.options[d.chosen].label} ${d.grade ?? d.reason} ${d.lost?.toFixed(2) ?? ''}${d.share === undefined ? '' : ` ${(100 * d.share).toFixed(3)}%`}]`).join(' ')}`);
  }
  console.log(count, 'preflop failures', fails);
}
