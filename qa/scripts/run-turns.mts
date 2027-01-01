// How often a hand of the tournament run has one, two or more turns for the hero, and what follows his open (the user's question of 2027-01-01):
// npx vite-node qa/scripts/run-turns.mts [avgBb] [hands] [seed] [start] [auto]. The hero plays a sound tight-aggressive style by hand rank.
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { tableRecord } from '../../src/lib/play/tableRun';
import { boardStrength, PRE_RANK } from '../../src/lib/play/tableRules';
import { comboIndex } from '../../src/lib/postflop/postflop';
import { dealPlan, defaultRunConfig, finishHand, resolveHand, startRun, type RunState, type HandResult } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps } from '../../tests/playHelpers';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
const [avg = '20', hands = '40', seed = '1', start = 'nearBubble', auto = ''] = process.argv.slice(2);
const base = { ...withEventType(withFieldSize(sitePreset('live'), 1000), 'freezeout'), tableSize: 9 }, m = shippedTieMatrix();
const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`../../public/preflop/${PREFLOP_GRID_ID}/${name}.json`, import.meta.url), 'utf8')) });
let st: RunState = startRun(base, { ...defaultRunConfig(base), start: start as never, avgBb: +avg as never, autoFold: auto === 'auto' }, +seed);
const turns: Record<string, number> = {}, opens: Record<string, number> = {}, saw: Record<string, number> = {}, bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const rand = rng(+seed + 99), t0 = Date.now();
for (let i = 0; i < +hands && !st.finish; i++) {
  const plan = dealPlan(structuredClone(st)), h = plan.heroPos, r = PRE_RANK[plan.cls[h]], n = plan.stacks.length, eff = plan.stacks[h];
  if (!hasRaises(plan.stacks)) {
    const sol = solveMultiPushFold(m, plan.game, { evs: false, maxIterations: 60 }), first = resolveHand(plan, sol as never);
    bump(turns, `push/fold ${first.stop ? 'asked' : 'no turn'}`); console.log(`#${plan.no} PF ${plan.stacks.map((x) => x.toFixed(0)).join('/')}`);
    st = finishHand(st, plan, (first.stop ? resolveHand(plan, sol as never, r < 0.2 ? 'play' : 'fold') : first) as HandResult, { auto: true }); continue;
  }
  const deps = nodeDeps(() => 0, { iterations: 10 });
  let opened = false;
  const v = await playTable(plan, { openBb: base.open.openBb, sbLimp: base.open.sb === 'limpRaise', autoFold: auto === 'auto' }, {
    preflop: (g, k, icm) => (icm ? svc.getIcm(g, k, icm, undefined, true) : svc.get(g, k)) as never, solve: deps.solve, show: () => {},
    choose: async (x) => {
      const o = x.ask!.options, at = (...k: string[]) => o.findIndex((y) => k.includes(y.kind)), or = (...xs: number[]) => xs.find((y) => y >= 0)!;
      if (x.ask!.street === 'preflop') {
        const ups = x.acts.filter((a) => /Raise|All-in/.test(a.text)).length;
        if (!ups) { const range = [0.45, 0.4, 0.48, 0.32, 0.25, 0.2, 0.17, 0.14, 0.12][n - 1 - h] ?? 0.12; if (r < range) { opened = x.acts.every((a) => a.text === 'Fold'); return or(at('raise'), at('allin')); } return or(at('check'), at('fold')); }
        const price = x.ask!.toCall / (x.ask!.pot + x.ask!.toCall), jam = x.acts.some((a) => a.text.startsWith('All-in'));
        if (r < 0.04) return or(at('allin'), at('call'));
        return r < (jam ? 0.13 - 0.2 * (price - 0.3) : ups > 1 ? 0.08 : h === n - 1 ? 0.55 : 0.14) ? at('call') : or(at('check'), at('fold'));
      }
      const c = plan.cards[h], k = boardStrength(x.board).rank[comboIndex(Math.min(...c), Math.max(...c))];
      if (x.ask!.toCall > 0) return k > 0.9 && rand() < 0.5 ? or(at('raise', 'allin'), at('call')) : k > 0.6 ? or(at('call'), at('allin')) : at('fold');
      return k > 0.7 || rand() < 0.3 ? or(at('bet'), at('allin'), at('check')) : at('check');
    },
  });
  const k = v.decisions.length; bump(turns, v.autoFolded ? 'auto fold' : `${Math.min(k, 4)} turns`);
  const inFlop = v.acts.some((a) => a.street === 'flop' && a.seat === h); if (inFlop) bump(saw, 'hero plays a flop');
  if (v.result!.inHand.length > 1 && v.result!.inHand.includes(h)) bump(saw, 'showdown');
  if (opened) { const j = v.acts.findIndex((a) => a.seat === h), rest = v.acts.slice(j + 1).filter((a) => a.street === 'preflop' && a.seat !== h && a.text !== 'Fold'); bump(opens, `${eff < 10 ? '<10' : eff < 15 ? '10-15' : eff < 25 ? '15-25' : '25+'}bb ${rest.length ? rest[0].text.replace(/ .*/, '') : 'all fold'}`); }
  console.log(`#${plan.no} ${plan.labels[h]} ${HAND_CLASSES[plan.cls[h]].label} ${plan.stacks.map((x) => x.toFixed(0)).join('/')} ${v.acts.filter((a) => a.text !== 'Fold' || a.seat === h).map((a) => `${a.seat === h ? 'HERO' : plan.labels[a.seat]} ${a.text}${a.street === 'preflop' ? '' : `(${a.street[0]})`}`).join(', ')}`);
  st = finishHand(st, plan, v.result!, tableRecord(st, plan, v));
}
console.log(JSON.stringify({ avg, seed, hands: st.no, trail: st.trail, turns, saw, opens, s: (Date.now() - t0) / 1000 }));
