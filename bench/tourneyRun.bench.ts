// T-7 tournament run mode (docs/TRAINER.md §7): per-hand cost of a run, as the worker's 'run' request and the
// TourneyRun view do it, plus the growth of the persisted run state over a long run.
// Run: node --expose-gc node_modules/vite-node/dist/cli.mjs bench/tourneyRun.bench.ts  → bench/results/tourneyRun.json
// BENCH_RUN_HANDS=<n> changes the hands per solver case (default 10).
//
// Worker side (Node, one thread: the browser's ICM helper pool parallelises the payoff table, so ICM is an upper bound):
//   solve = solveMultiPushFold(evs, DEFAULT_TARGET) of the hand's game (the probation cache never hits within a run: the
//   stacks change every hand); reportsAll = studyReport of every hero node the worker builds today (open + call vs every
//   earlier opener); reportReached = the one node resolveHand actually stops at (0 or 1 report).
// Main-thread side: deal = structuredClone(run) + dealPlan (prepare), finish = finishHand (structuredClone of the whole
//   state) + JSON.stringify for localStorage (commit).
import { HAND_CLASSES } from '../src/lib/hands';
import { DEFAULT_TARGET, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { heroChipValue, studyReport, StudyNode, StudyReport } from '../src/lib/study';
import { bubbleFactorMatrix } from '../src/lib/icm';
import { sitePreset, TournamentSettings, withFieldSize, withTableSize } from '../src/lib/tournament';
import {
  dealPlan, defaultRunConfig, finishHand, heroTurn, MAX_HANDS, reportFor, resolveHand, RunConfig, RunState, RunStrategy, runMode, scoreRunDecision, startRun,
} from '../src/lib/tourneyRun';
import { shippedTieMatrix } from '../tests/helpers';
import { median } from './common.mjs';
import { flush, record } from './harness';

const m = shippedTieMatrix();
const HANDS = Number(process.env.BENCH_RUN_HANDS ?? 10);
const now = () => performance.now();
const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];

/**
 * The worker's 'run' request (worker.ts), timed in parts. studyReport caches the ICM extras (bubble-factor matrix,
 * hero chip value) per solve, so the reached node is reported FIRST (cold: what a reached-node-only worker would pay),
 * then the other hero nodes (what today's worker pays on top).
 */
function workerRun(plan: ReturnType<typeof dealPlan>) {
  const t0 = now();
  const res = solveMultiPushFold(m, plan.game, { evs: true, target: DEFAULT_TARGET });
  const t1 = now();
  const n = plan.game.stacks.length;
  const hero = plan.heroPos;
  const nodes: StudyNode[] = Array.from({ length: hero }, (_, k) => ({ action: 'call' as const, hero, opener: k }));
  if (hero < n - 1) nodes.unshift({ action: 'open', hero, opener: hero });
  const first = resolveHand(plan, { push: res.push, call: res.call, forced: res.forced });
  const same = (a: StudyNode, b: StudyNode) => a.action === b.action && a.hero === b.hero && a.opener === b.opener;
  const order = first.stop ? [first.stop, ...nodes.filter((x) => !same(x, first.stop!))] : nodes;
  const reports: StudyReport[] = [];
  let tReached = 0;
  for (const [i, x] of order.entries()) {
    reports.push(studyReport(m, plan.game, res, x));
    if (i === 0 && first.stop) tReached = now() - t1;
  }
  const t2 = now();
  const sol = { push: res.push, call: res.call, forced: res.forced, reports };
  return { sol, solveMs: t1 - t0, reportsMs: t2 - t1, reachedMs: tReached, nReports: nodes.length, first };
}

interface Case { id: string; settings: TournamentSettings; config: RunConfig; seed: number }
const gg1000 = withFieldSize(sitePreset('gg'), 1000);
const cases: Case[] = [
  { id: 'finalTable.9max.chipEV', settings: withTableSize(gg1000, 9), config: { ...defaultRunConfig(gg1000), start: 'finalTable', model: 'chipEV', avgBb: 15 }, seed: 11 },
  { id: 'finalTable.9max.icm', settings: withTableSize(gg1000, 9), config: { ...defaultRunConfig(gg1000), start: 'finalTable', model: 'auto', avgBb: 15 }, seed: 11 },
  { id: 'nearBubble.9max.icm', settings: withTableSize(gg1000, 9), config: { ...defaultRunConfig(gg1000), start: 'nearBubble', model: 'auto', avgBb: 15 }, seed: 5 },
  { id: 'nearBubble.8max.icm', settings: withTableSize(gg1000, 8), config: { ...defaultRunConfig(gg1000), start: 'nearBubble', model: 'auto', avgBb: 15 }, seed: 5 },
];

for (const c of cases) {
  let st: RunState = startRun(c.settings, c.config, c.seed);
  const solve: number[] = [], reports: number[] = [], reached: number[] = [], worker: number[] = [], workerReached: number[] = [];
  const deal: number[] = [], finish: number[] = [], nRep: number[] = [];
  let asked = 0, hands = 0;
  const gaps: number[] = []; // worker requests per user-visible step (hands chained until the hero is asked)
  let chain = 0;
  const modes = new Set<string>();
  while (hands < HANDS && !st.finish) {
    let s = now();
    const from = structuredClone(st);
    const plan = dealPlan(from);
    deal.push(now() - s);
    modes.add(runMode(st));
    const w = workerRun(plan);
    solve.push(w.solveMs); reports.push(w.reportsMs); reached.push(w.reachedMs); nRep.push(w.nReports);
    worker.push(w.solveMs + w.reportsMs); workerReached.push(w.solveMs + w.reachedMs);
    chain++;
    let res = w.first;
    let decision;
    let free = false;
    if (res.stop) {
      const report = reportFor(w.sol.reports, res.stop);
      const turn = heroTurn(plan, res, report, st.config.autoFold);
      if (turn.fold) res = resolveHand(plan, w.sol, 'fold');
      else {
        asked++;
        gaps.push(chain);
        chain = 0;
        const act = (report?.freq[plan.cls[plan.heroPos]] ?? 0) >= 0.5 ? 'play' : 'fold';
        if (turn.free === null) decision = scoreRunDecision(from, plan, turn.report, act).decision;
        else free = true;
        res = resolveHand(plan, w.sol, act);
      }
    }
    if (res.stop) throw new Error('stopped twice');
    s = now();
    st = finishHand(from, plan, res, decision ? { decision } : free ? { free } : { auto: true });
    JSON.stringify(st);
    finish.push(now() - s);
    hands++;
  }
  const note = `${hands} hands (seed ${c.seed}, ${[...modes].join('+')}), hero asked ${asked} (solves per decision: ${gaps.join(',') || '-'}${chain ? ` + ${chain} unasked at the end` : ''}); reports/hand median ${median(nRep)}; solve med ${median(solve).toFixed(0)} ms, all-node reports med ${median(reports).toFixed(1)} ms vs reached-node-first (cold) ${median(reached).toFixed(1)} ms`;
  console.log(c.id, note);
  record({ id: `run.hand.${c.id}`, value: median(worker), unit: 'ms', better: 'lower', note: `median worker 'run' (solve + all hero-node reports); ${note}` });
  record({ id: `run.hand.${c.id}.max`, value: Math.max(...worker), unit: 'ms', better: 'lower', note: `slowest hand of the ${hands}` });
  record({ id: `run.hand.${c.id}.reports`, value: median(reports), unit: 'ms', better: 'lower', note: `median studyReport time of every hero node (${median(nRep)} nodes); reached node alone, cold: ${median(reached).toFixed(1)} ms` });
  record({ id: `run.hand.${c.id}.reportReached`, value: median(reached), unit: 'ms', better: 'lower', note: 'median studyReport of the reached node only, first on the solve (pays the ICM extras)' });
  record({ id: `run.main.${c.id}.deal`, value: pct(deal, 0.9), unit: 'ms', better: 'lower', note: 'p90 structuredClone(run) + dealPlan (prepare, main thread)' });
  record({ id: `run.main.${c.id}.finish`, value: pct(finish, 0.9), unit: 'ms', better: 'lower', note: 'p90 finishHand + JSON.stringify (commit, main thread), short run' });
}

// --- Split of the ICM report extras on the first near-bubble 9-max hand: the full bubble-factor matrix (n(n-1)/2 pair
// evaluations) that every report reads, vs the hero's own chip value. A report reads only the hero's row (n - 1 pairs).
{
  const c = cases[2];
  const plan = dealPlan(structuredClone(startRun(c.settings, c.config, c.seed)));
  const g = plan.game;
  const tBf = (() => { const s = now(); bubbleFactorMatrix(g.stacks, g.payouts!, g.field); return now() - s; })();
  const tChip = (() => { const s = now(); heroChipValue(g, plan.heroPos); return now() - s; })();
  const n = g.stacks.length;
  record({ id: 'run.icmExtras.nearBubble.9max.bfMatrix', value: tBf, unit: 'ms', better: 'lower', note: `bubbleFactorMatrix of the hand (${n * (n - 1) / 2} pairs; the hero row alone is ${n - 1} pairs ≈ ${(tBf * 2 / n).toFixed(0)} ms); heroChipValue ${tChip.toFixed(1)} ms` });
}

// --- Long runs: run length and the growth of the persisted state (fake strategies, no solver). -------------------
/** Same fake strategy as tests/t7-tourney-run.test.ts: shove the top `open` share, call the top `call` share. */
function fakeStrategy(n: number, open = 0.3, call = 0.12): RunStrategy {
  const rank = HAND_CLASSES.map((h) => h.index).sort((a, b) => ((a / 13 | 0) + (a % 13)) - ((b / 13 | 0) + (b % 13)));
  const top = (share: number) => { const r = new Array(169).fill(0); rank.slice(0, Math.round(share * 169)).forEach((i) => { r[i] = 1; }); return r; };
  return {
    push: Array.from({ length: n }, () => top(open)),
    call: Array.from({ length: n }, (_, k) => Array.from({ length: n }, (_, j) => (j > k ? top(call) : []))),
    forced: Array.from({ length: n }, () => new Array(n).fill(false)),
  };
}
const fakeDecision = (no: number) => ({
  no, level: 3, pos: 'CO', stackBb: 9.4, title: 'Gặp shove của UTG+1 (12.5bb)', hand: 'A9o', action: 'Call', best: 'Fold', grade: 'mistake' as const,
  ev_loss_bb: 0.84, stake_bb: 9.4, ev_loss_icm: 0.0012, lossBuyIns: 0.18, mode: 'icm' as const,
});
/** Plays a run to the end; the hero follows the fake rule and is "asked" whenever resolveHand stops at him. */
function playOut(st: RunState, timeEvery = 0) {
  const t: { no: number; ms: number; bytes: number }[] = [];
  while (!st.finish) {
    const plan = dealPlan(st);
    const strat = fakeStrategy(plan.stacks.length);
    let res = resolveHand(plan, strat);
    let decision;
    if (res.stop) {
      const node = res.stop;
      const f = node.action === 'open' ? strat.push[node.hero][plan.cls[plan.heroPos]] : strat.call[node.opener][node.hero][plan.cls[plan.heroPos]];
      decision = fakeDecision(plan.no);
      res = resolveHand(plan, strat, f > 0.5 ? 'play' : 'fold');
    }
    if (res.stop) throw new Error('stopped twice');
    const s = now();
    st = finishHand(st, plan, res, decision ? { decision } : { auto: true });
    const json = JSON.stringify(st);
    if (timeEvery && st.no % timeEvery === 0) t.push({ no: st.no, ms: now() - s, bytes: json.length });
  }
  return { st, t };
}
{
  const s9 = withTableSize(gg1000, 9);
  const lens: number[] = [], bytes: number[] = [];
  for (let seed = 1; seed <= 200; seed++) {
    const { st } = playOut(startRun(s9, { ...defaultRunConfig(s9), start: 'mid', avgBb: 20, speed: 'regular' }, seed));
    lens.push(st.no);
    bytes.push(JSON.stringify(st).length);
  }
  record({ id: 'run.length.mid.9max.p90', value: pct(lens, 0.9), unit: 'load', better: 'lower', note: `hands per run from mid (500 left of 1,000, 20bb, regular), fake strategies, 200 seeds: median ${median(lens)}, max ${Math.max(...lens)}; stored JSON median ${(median(bytes) / 1024).toFixed(1)} KB, max ${(Math.max(...bytes) / 1024).toFixed(1)} KB` });
  // Worst case allowed by the engine: a run stopped by MAX_HANDS. Build it by padding a real state's log / decisions
  // to the per-hand density of the longest simulated run, then time one more finishHand + stringify at that size.
  const longest = (() => { let best: RunState | null = null; for (let seed = 1; seed <= 200; seed++) { const { st } = playOut(startRun(s9, { ...defaultRunConfig(s9), start: 'mid', avgBb: 20, speed: 'regular' }, seed)); if (!best || st.no > best.no) best = st; } return best!; })();
  const logPerHand = longest.log.length / longest.no, decPerHand = longest.decisions.length / longest.no;
  const big = startRun(s9, { ...defaultRunConfig(s9), start: 'mid', avgBb: 20, speed: 'regular' }, 1);
  const tmpl = longest.log;
  for (let i = 0; i < Math.round(MAX_HANDS * logPerHand); i++) big.log.push({ ...tmpl[i % tmpl.length], no: Math.floor(i / logPerHand) + 1 });
  for (let i = 0; i < Math.round(MAX_HANDS * decPerHand); i++) big.decisions.push(fakeDecision(Math.floor(i / decPerHand) + 1));
  big.no = MAX_HANDS - 1;
  const json = JSON.stringify(big);
  record({ id: 'run.state.maxHands.kb', value: json.length / 1024, unit: 'KB', better: 'lower', note: `stored run JSON at MAX_HANDS (${MAX_HANDS}): ${big.log.length} log lines (${logPerHand.toFixed(2)}/hand), ${big.decisions.length} decisions (${decPerHand.toFixed(2)}/hand)` });
  const ts: number[] = [];
  for (let i = 0; i < 15; i++) {
    const from = structuredClone(big);
    const plan = dealPlan(from);
    const strat = fakeStrategy(plan.stacks.length);
    let res = resolveHand(plan, strat);
    if (res.stop) res = resolveHand(plan, strat, 'fold');
    if (res.stop) throw new Error('stopped twice');
    const s = now();
    const next = finishHand(from, plan, res, { decision: fakeDecision(plan.no) });
    JSON.stringify(next);
    ts.push(now() - s);
  }
  record({ id: 'run.main.finish.maxHands', value: median(ts), unit: 'ms', better: 'lower', note: 'finishHand (structuredClone of the whole state) + JSON.stringify at MAX_HANDS-sized log / decisions (main thread, per hand)' });
  const td: number[] = [];
  for (let i = 0; i < 15; i++) { const s = now(); dealPlan(structuredClone(big)); td.push(now() - s); }
  record({ id: 'run.main.deal.maxHands', value: median(td), unit: 'ms', better: 'lower', note: 'prepare (structuredClone + dealPlan) at MAX_HANDS-sized state' });
  const tp: number[] = [];
  for (let i = 0; i < 15; i++) { const s = now(); JSON.parse(json); tp.push(now() - s); }
  record({ id: 'run.main.load.maxHands', value: median(tp), unit: 'ms', better: 'lower', note: 'JSON.parse of the stored run at MAX_HANDS (loadRun on module load)' });
}

flush('bench/results/tourneyRun.json');
