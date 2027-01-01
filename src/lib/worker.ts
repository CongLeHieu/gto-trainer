/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { solvePushFold, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';
import type { FutureTable, MultiGame, MultiPushFoldResult, TieEquityMatrix } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';
import type { PreflopGame } from './preflop';
import type { BotId } from './play/bots';
import type { HandPlan, HeroStop, RunStrategy } from './tourneyRun';
import { getMatrix, getTieMatrix } from './matrices';
import { lazy } from './lru';
import { cancellableQueue, Reply, safePost, yieldToEvents } from './serial';
import { CachedSolve, cachedSolve, solveCache, Tier } from './solveCache';

/**
 * `cores`: the page's navigator.hardwareConcurrency (compute.ts), the size of the FGS pool (fgsPool.ts; the page
 * value, so a test can force it); `mem`: the page's navigator.deviceMemory (caps the pool on ≤ 4 GB devices).
 */
export type WorkerRequest = { cores?: number; mem?: number } & (
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number }
  | ({ id: number; kind: 'icm' } & IcmRequest)
  | { id: number; kind: 'pushfoldMulti'; game: MultiGame }
  | { id: number; kind: 'study'; games: MultiGame[]; node: StudyNode }
  /**
   * `urgent`: the user waits for this hand: the sub-game is sized for the first node only (drillSolvePlan). `reuse`
   * (Drill lại): a covering cached sub-game is served like an urgent request, without sizing the solve for one node.
   */
  | { id: number; kind: 'drill'; game: MultiGame; nodes: StudyNode[]; count: number; skipDegenerate?: boolean; urgent?: boolean; reuse?: boolean }
  | { id: number; kind: 'preflop'; game: PreflopGame; opener: number; icm?: MultiGame; /** ICM without the chipEV answer beside it. */ lean?: boolean }
  /** The preflop sub-game against a flawed bot of the bot game (play/bots.ts exploitPreflop). */
  | { id: number; kind: 'preflopExploit'; game: PreflopGame; opener: number; bot: BotId; botOpens: boolean }
  | { id: number; kind: 'run'; game: MultiGame; hero: number }
  /** The strategies for playing out the hero's turn (`needsMany`), from the solve of the `run` request. */
  | { id: number; kind: 'runShort'; game: MultiGame; node: StudyNode }
  | { id: number; kind: 'overcall'; plan: HandPlan; strat: RunStrategy; turn: HeroStop });
/** Cooperative cancel of a queued or running solve request (workerClient.ts RequestOptions.coop). */
type CancelMessage = { kind: 'cancel'; target: number };

/** Push/fold result plus the Monte Carlo sample count of the equity matrix it was solved on. */
export type PushFoldSolution = PushFoldResult & { samplesPerPair: number };
/** `ms`: time of the solve that produced it; `cached`: this answer came from the worker cache (no new solve). */
/** `cut`: few bb, the ranges are cut to what they are with any number of callers (shortRanges.ts). */
export type MultiPushFoldSolution = MultiPushFoldResult & { cut: boolean; samplesPerPair: number; ms: number; cached?: boolean };
/** Study view (B-5): the node's report per game (same order as the request), with its solve time / cache flag. */
export type StudySolution = (StudyReport & { ms: number; cached: boolean })[];
/**
 * Drill (B-6): the reports of the first `count` candidate nodes with a real decision (study.ts pickDrillNodes), in
 * candidate order; empty if none.
 */
export type DrillSolution = StudySolution;
/**
 * Tournament run hand (T-7): the whole table's push/fold strategies (every opener and caller, to play the villains) and
 * the reports of the hero's possible nodes (open shove when not the BB, call vs every earlier opener), from one full
 * solve with action EVs at the solver's default target.
 */
/** Ranges cut to real widths (shortRanges.ts); `off`: openers whose solution was far too wide, so its `reports` must not grade. */
export type RunSolution = Pick<MultiPushFoldResult, 'push' | 'call' | 'forced'> & { off: boolean[]; crowd: number[]; reports: StudyReport[]; ms: number; cached: boolean };
/** Preflop Study (B-42 / B-43): one opener sub-game, from the shipped grid or solved (preflopService.ts). */
export type { PreflopSolution } from './preflopService';

// Lazy chunks (matrices.ts), loaded on the first request that needs them. A cancelled solve request (study / drill /
// pushfoldMulti, DRILL-2) keeps this worker; aborting any other kind, or a cancel not answered within CANCEL_GRACE_MS
// (compute.ts), terminates it and starts a fresh one: the chunks and every cache below are then lost (results are the
// same, the next solve is slower). Nash charts are computed by their own worker pool (chartPool.ts), never here (QA B-4 F-1).
const solved = new Map<string, PushFoldSolution>(); // key: `${stack}|${iterations}`
/**
 * Multiway solutions by game (gameKey: payouts hashed), two LRU tiers (solveCache.ts, DRILL-2 B-25): Push/Fold tab and
 * Study solves (with action EVs, tighter target) in main; drill solves in probation until their game is used again.
 * One entry serves both tabs when it covers the request (QA B-5 F-5). Study node reports read a per-solve cache of
 * bubble factors / chip values (study.ts).
 */
const multiSolved = solveCache<CachedSolve<MultiPushFoldResult>>({ main: 24, probation: 16 });
/**
 * Preflop Study requests (own chunk, preflopService.ts): the LRU of sub-games (canonical key, ≈ 0.3 MB each), the
 * shipped grid files (fetched from /preflop/<contentId>/ and prefetched per family unless Save-Data) and on-demand solves.
 */
const getPreflop = lazy(() => Promise.all([import('./preflopService'), getTieMatrix()]).then(([{ preflopService, preflopGridUrl, fetchGridJson }, { m }]) => preflopService({
  m,
  // With a timeout (QA P3-1b R-2): a stalled load falls back to the on-demand solve instead of holding the channel.
  fetchFile: (name) => fetchGridJson(preflopGridUrl(import.meta.env.BASE_URL, name)),
  saveData: () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true,
  warn: (msg) => console.warn(msg),
})));

interface SolveNeed {
  evs: boolean; target: number; maxIterations?: number; onProgress: (done: number, total: number) => void;
  /** Cache tier of the solve (solveCache.ts): main for Study / Push/Fold, probation for the drill. */
  tier: Tier;
  /** The page's logical cores and device memory (FGS pool size). */
  cores?: number;
  mem?: number;
  /** Sub-game solve from this opener (drill requests, drillSolvePlan); default 0 = full solve. */
  fromSeat?: number;
  /** The user waits for this drill hand, or a Drill lại replay: a covering sub-game in the cache is served (cachedSolve). */
  urgent?: boolean;
  /** Cancel point: throws CancelledError once the request is cancelled (between FGS games, before and after CFR). */
  check?: () => void;
}

/** Share of an FGS solve's progress bar for the next hands. */
const FGS_SHARE = 0.95;

/** The game's solve, from the cache when it covers the need (solveCache.ts cachedSolve), else a new solve, cached. */
async function multiSolve(m: TieEquityMatrix, game: MultiGame, need: SolveNeed) {
  const { solveMultiPushFold, gameKey } = await import('./pushfoldMulti');
  const check = need.check ?? (() => {});
  const isCancelled = () => { try { check(); return false; } catch { return true; } };
  const out = await cachedSolve(multiSolved, gameKey(game), need, async (fromSeat) => {
    // ICM + FGS: the next hands are solved first, in this worker's own loop and the FGS pool (same values as inline),
    // cancellable between games; they are almost all of the work. The pool's module is loaded only then.
    let onProgress = need.onProgress;
    let future: FutureTable | null = null;
    if (game.mode === 'icm' && game.fgs) {
      const total = game.stacks.length;
      const report = (share: number) => need.onProgress(share * total, total);
      onProgress = (d, t) => report(FGS_SHARE + ((1 - FGS_SHARE) * d) / t);
      future = await (await import('./fgsPool')).fgsTable(m, game, {
        cores: need.cores, mem: need.mem, fromSeat, isCancelled, onProgress: (x) => report(x * FGS_SHARE),
      });
    }
    // A cancel message is a task: it is seen only once the event loop ran (QA DRILL-2 T-2), here after the table.
    await yieldToEvents();
    check();
    return solveMultiPushFold(m, game, { ...need, fromSeat, onProgress, ...(future ? { future } : {}) });
  });
  // Stored even when the request was cancelled meanwhile (CFR cannot be interrupted): the solve is kept for the cache.
  // The yield lets a cancel that arrived during CFR be seen (T-2), so no node reports are built for it.
  await yieldToEvents();
  check();
  return out;
}

// Solve requests run one at a time, in order (QA DRILL-1 R-1: fgsTable yields to the event loop, so a drill
// pre-solve would otherwise interleave with the hand the user waits for); the FGS pool parallelises inside each solve.
// A `cancel` message is handled outside the queue, so it is seen while a solve waits on the pool (DRILL-2 Part A).
const post = (r: Reply) => postMessage(r);
const solves = cancellableQueue<WorkerRequest>(handle, post);
self.onmessage = (e: MessageEvent<WorkerRequest | CancelMessage>) => {
  const msg = e.data;
  if (msg.kind === 'cancel') solves.cancel(msg.target);
  else if (msg.kind === 'pushfoldMulti' || msg.kind === 'study' || msg.kind === 'drill' || msg.kind === 'run' || msg.kind === 'runShort') void solves.submit(msg);
  else {
    // A result that cannot be posted becomes an error reply, never a hanging request (QA DRILL-2 R-3).
    handle(msg).then((result) => safePost(post, { id: msg.id, result }), (err) => post({ id: msg.id, error: (err as Error).message }));
  }
};

/** The request's result (posted by the caller); `check`: the solve requests' cancel point (cancellableQueue). */
async function handle(msg: WorkerRequest, check?: () => void): Promise<unknown> {
  const onProgress = (done: number, total: number) => postMessage({ id: msg.id, progress: [done, total] });
  if (msg.kind === 'equity') return calcEquity(msg.players, msg.board, msg.dead, msg.samples);
  if (msg.kind === 'icm') return (await import('./icm')).icmReport(msg); // own chunk: only loaded by the ICM tab
  if (msg.kind === 'pushfoldMulti') {
    const [{ DEFAULT_TARGET }, { m, samplesPerPair }] = await Promise.all([import('./pushfoldMulti'), getTieMatrix()]);
    const { res, ms, cached } = await multiSolve(m, msg.game, { evs: false, target: DEFAULT_TARGET, onProgress: (d, t) => onProgress(d, 2 * t), cores: msg.cores, mem: msg.mem, tier: 'main', check }), t0 = performance.now();
    const { evs: _evs, ...result } = res; // a Study solve's EVs stay in the worker
    const [{ shortStrategy }, { rangeWidth }] = await Promise.all([import('./manyCallers'), import('./shortRanges')]);
    const push = res.push.slice(), call = res.call.slice();
    let cut = false;
    for (let k = 0; k < push.length; k++) { // few bb: several callers; about 2 s per opener
      onProgress(push.length + k, 2 * push.length);
      await yieldToEvents();
      check?.();
      const s = shortStrategy(msg.game, res, k);
      if (s) { push[k] = s.push[k]; call[k] = s.call[k]; cut = true; }
    }
    const reach = cut ? res.reach.map((_, p) => push.slice(0, p).reduce((a, row) => a * (1 - rangeWidth(row) / 100), 1)) : res.reach;
    return { ...result, push, call, reach, cut, samplesPerPair, ms: ms + performance.now() - t0, cached } satisfies MultiPushFoldSolution;
  }
  if (msg.kind === 'study' || msg.kind === 'drill') {
    // One path (DRILL-2): same solve options and cache, so a drill spot studied later is a cache hit, and vice versa.
    // A drill solves only the sub-game its nodes need the first time its game is seen (drillSolvePlan, DRILL-1: exact
    // for those nodes); its solves go to the probation tier.
    const [{ reportsFor, STUDY_SOLVE }, { m }] = await Promise.all([import('./study'), getTieMatrix()]);
    const study = msg.kind === 'study';
    const games = study ? msg.games : [msg.game];
    const tier: Tier = study ? 'main' : 'probation';
    const n = games[0]?.stacks.length ?? 0;
    const result: StudySolution = [];
    for (const [i, game] of games.entries()) {
      // Study: progress over all games; a drill passes the solver's own (sub-game) progress.
      const p = study ? (done: number) => onProgress(i * n + done, games.length * n) : onProgress;
      result.push(...await reportsFor(m, game, study ? [msg.node] : msg.nodes, study ? null : msg, (fromSeat) => multiSolve(m, game, { ...STUDY_SOLVE, onProgress: p, cores: msg.cores, mem: msg.mem, fromSeat, tier, check, urgent: !study && (msg.urgent || msg.reuse) })));
    }
    return result satisfies DrillSolution;
  }
  if (msg.kind === 'overcall') return (await import('./overcall')).overcallEv(msg.plan, msg.strat, msg.turn);
  if (msg.kind === 'run') {
    const [{ studyReport }, { DEFAULT_TARGET }, { m }] = await Promise.all([import('./study'), import('./pushfoldMulti'), getTieMatrix()]);
    const { res, ms, cached } = await multiSolve(m, msg.game, { evs: true, target: DEFAULT_TARGET, onProgress, cores: msg.cores, mem: msg.mem, tier: 'probation', check });
    const n = msg.game.stacks.length;
    const nodes: StudyNode[] = Array.from({ length: msg.hero }, (_, k) => ({ action: 'call' as const, hero: msg.hero, opener: k }));
    if (msg.hero < n - 1) nodes.unshift({ action: 'open', hero: msg.hero, opener: msg.hero });
    return { ...(await import('./shortRanges')).realStrategy(msg.game, res), reports: nodes.map((x) => studyReport(m, msg.game, res, x, { bf: false, many: false })), ms, cached } satisfies RunSolution;
  }
  if (msg.kind === 'runShort') {
    const [{ shortStrategy }, { DEFAULT_TARGET }, { m }] = await Promise.all([import('./manyCallers'), import('./pushfoldMulti'), getTieMatrix()]);
    const { res } = await multiSolve(m, msg.game, { evs: true, target: DEFAULT_TARGET, onProgress, cores: msg.cores, mem: msg.mem, tier: 'probation', check });
    return shortStrategy(msg.game, res, msg.node);
  }
  // Shipped grid file or on-demand solve (progress every 10 iterations as [iteration, cap]).
  if (msg.kind === 'preflop') {
    const svc = await getPreflop();
    return msg.icm ? svc.getIcm(msg.game, msg.opener, msg.icm, onProgress, msg.lean) : svc.get(msg.game, msg.opener, onProgress);
  }
  if (msg.kind === 'preflopExploit') {
    const [svc, { exploitPreflop, botOf }, { m }] = await Promise.all([getPreflop(), import('./play/bots'), getTieMatrix()]);
    return exploitPreflop(m, msg.game, await svc.get(msg.game, msg.opener, onProgress), botOf(msg.bot), msg.botOpens);
  }
  const key = `${msg.stack}|${msg.iterations}`;
  let result = solved.get(key);
  if (!result) {
    const { m, samplesPerPair } = await getMatrix();
    result = { ...solvePushFold(m, msg.stack, msg.iterations), samplesPerPair };
    solved.set(key, result);
  }
  return result;
}
