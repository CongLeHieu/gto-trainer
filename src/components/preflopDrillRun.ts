// Run engine of the preflop drill 15–60bb (B-45 / B-45b), without UI: module stores (a running drill survives tab
// switches), the next hand prepared while the user answers, levels, RNG / timebank, "Drill lại", session and history.
//
// Sub-games come from the worker's 'preflop' request (shipped grid or on-demand solve; ICM on demand), as in Preflop
// Study. Requests are never aborted (a preflop abort restarts the worker and drops its caches): the drill keeps one
// request in flight (QA B-45 F-2 / R-3), a queued request of an older drill is never sent, and a stale answer is dropped
// by its generation number. A node is prepared for a level; its hand is dealt, and its modes and roll fixed, when shown.
import { decisionClock } from './decisionClock';
import { logDecision, logSkipped } from './decisionLog';
import { modeToggles } from './ModeToggles';
import { moduleStore } from './moduleStore';
import { compute, ComputeRequest } from '../lib/compute';
import { loadPreflopDecisions, onRestored, savePreflopDecision, SessionExpiredError } from '../lib/db';
import { debouncedStore } from '../lib/debouncedStore';
import { isGood, mergeHistoryRows, withoutDecision } from '../lib/drill';
import { adaptStep, defaultLevelState, DrillLevel, DrillModes, LevelChange, levelModes, LevelState, parseLevelState } from '../lib/drillLevel';
import {
  actionLabels, dealClass, hardClassesPf, defaultPfdConfig, drawUnit, parsePfdConfig, PfdConfig, PfdConfigError, pfdIcmOffText, PfdModel, pfdNotes, pfdPrice, PFD_NO_SPOT, pfdPrompt, PfdScore, type PfdUnit,
  pfdSizes, pfdUnits, SeatState, seatStates, spotName, subgameCandidates, usableReport,
} from '../lib/drillPreflop';
import { joinPfdHistory, parsePfdHistory, pfdDecision, PfdDecision, PfdReplay, PFD_HISTORY_MAX, pfdLevelKey, PFD_LOCAL_KEY, readPfdDecision } from '../lib/drillPreflopHistory';
import { clearDealable, dealPfd, drawRoll, pfdLevelConfig, PFD_LEVELS, PFD_PROMOTE_MEDIAN_MS, PfdRng, scorePfd } from '../lib/drillPreflopLevel';
import { preflopGameErrors, preflopSizes } from '../lib/preflop';
import { preflopIcmGame } from '../lib/preflopIcm';
import { priceText } from '../lib/pots';
import { drawResteal, restealClasses, restealConfig, restealSide } from '../lib/resteal';
import { bountyOpen, bountyToCall, drawUneven, nearestStack, oneAnswer, PER_TABLE, pickUneven, rareOpen, softBounty, softUneven, TABLES, unevenClasses, unevenConfig, unevenUnits } from '../lib/unevenStacks';
import { icmSituationText, nodeSolution, preflopGameFromSettings, PreflopNode, preflopReport, PreflopReport, villainOf, besideText, icmOffText, isCallVsJam, shovesForShort, SHOVES_FOR_SHORT_TEXT } from '../lib/preflopStudy';
import { browserStore } from '../lib/settingsStorage';
import { bountyPayoff } from '../lib/pushfoldMulti';
import { hasBounty, type TournamentSettings } from '../lib/tournament';
import { Dealt, dealWeighted } from '../lib/trainer';
import { newId } from '../lib/uuid';
import type { PreflopSolution } from '../lib/worker';
import { workerErrorMessage } from '../lib/workerError';

/** A solved node ready to deal. */
export interface Solved {
  r: PreflopReport;
  hard: readonly number[];
  /** Exercise "Stack lệch": the hands dealt at the node and the table (action order). */
  uneven?: {
    deal: readonly number[]; stacks: readonly number[]; bounties: readonly number[] | null;
    /** A 1× bounty, bb. */
    bountyBb: number | null;
    /** The villain's bounty in the call of his all-in, and the price of the call with it in the pot, 0..1. */
    call: number; need: number | null;
    /** The biggest bounty to win in a pot still played (unevenStacks.ts bountyOpen). */
    open: number;
  };
  /** The settings the run was on when it was prepared (`settings`: what it was solved for). */
  base: TournamentSettings;
  settings: TournamentSettings;
  labels: string[];
  stackBb: number;
  /** Every seat's stack after the ante (what an all-in puts in; QA B-45 U-11 / P-7). */
  live: number[];
  prompt: string;
  seats: SeatState[];
  notes: string[];
  /** Chips in front of every seat, antes, and every chip on the table. */
  chips: { bets: number[]; antes: number; table: number };
  /** Pot, amount to call and equity needed (pots.ts priceText). */
  price: string;
  /** 'ICM' when the answer is ICM; `situation` names its stage / players / stacks; `icmOff`: ICM was asked but is off here. */
  model: 'chipEV' | 'ICM';
  situation: string | null;
  icmOff: string | null;
  source: PreflopSolution['source'];
  /** The level it was prepared for (null: Tự chọn or a replay). */
  level: DrillLevel | null;
  replay?: PfdReplay;
  /** Another decision of the same solved sub-game (null: none left), dealt when the next hand's solve is not ready (B-133). */
  more?: () => Solved | null;
  /** The drawn (stack, decision) pair: not drawn twice in a row. */
  key?: string;
}
/** A dealt hand; `roll`: RNG mode only; `pos`: a replay's number and the run's size. */
export interface Shown extends Solved { deal: Dealt; modes: DrillModes; roll?: number; pos?: [number, number] }
export interface Answered { score: PfdScore; rng?: PfdRng; timeout: boolean }
/** `focus`: a drill of the daily plan (T-8), run on its own config as Tự chọn whatever the level; `id` tags its decisions. */
interface Active { config: PfdConfig; settings: TournamentSettings; focus?: { id: string; name: string } }
/** Open report: the current session, or a past one by id. */
interface ReportView { id: string; owner: string }

const CONFIG_KEY = 'gto.pfDrillConfig';
const storedConfig = (): PfdConfig | null => {
  try { return parsePfdConfig(JSON.parse(browserStore.getItem(CONFIG_KEY) ?? 'null')); } catch { return null; }
};
/** Version stored with the config since the levels exist; without it the config is from before them (read at load: setDraft adds it). */
const CONFIG_V = 2;
const preLevelConfig = ((): boolean => {
  try { return storedConfig() !== null && JSON.parse(browserStore.getItem(CONFIG_KEY)!).v !== CONFIG_V; } catch { return false; }
})();

export const store = moduleStore({
  draft: storedConfig() ?? defaultPfdConfig(),
  active: null as Active | null,
  cur: null as Shown | null,
  answer: null as Answered | null,
  loading: false,
  err: '',
  /** false for a config problem: the same config fails the same way, so no "Thử lại" (QA B-45 R-1 / R-2). */
  retry: true,
  sessionId: newId(),
  session: [] as PfdDecision[],
  saveErr: '',
  report: null as ReportView | null,
  /** Result of the last "Drill lại"; `left` > 0: stopped with that many mistakes not replayed. */
  replayDone: null as { good: number; n: number; skipped: number; left: number } | null,
});

/** Per user ('' signed out): the level state and the history rows (any order). */
export const levelStore = moduleStore({ state: defaultLevelState(), banner: null as LevelChange });
export const historyStore = moduleStore({ rows: [] as PfdDecision[], loading: false, err: '' });
export const modeStore = modeToggles('gto.pfDrillModes');
export const clock = decisionClock();

// ---------------------------------------------------------------------------------------------
// User: level state and history
// ---------------------------------------------------------------------------------------------

const LOCAL_KEY = PFD_LOCAL_KEY;
const writes = debouncedStore(browserStore);
if (typeof window !== 'undefined') {
  addEventListener('pagehide', writes.flush);
  document.addEventListener('visibilitychange', () => document.hidden && writes.flush());
}

/** The user whose level and history are loaded (null: none yet, or their history failed to load). */
let user: string | null = null;
let levelUser: string | null = null;

/** Loads the level and history of `uid` ('' signed out) unless they are the loaded ones; called when the view shows. */
export function loadUser(uid: string) {
  if (levelUser !== uid) {
    writes.flush(); // the old user's pending writes first
    if (store.get().active?.focus) quit(); // a plan drill is the old user's
    if (levelUser !== null) { newSession(); store.set({ report: null, saveErr: '' }); } // the session is the old user's (QA R-1)
    levelUser = uid;
    const raw = browserStore.getItem(pfdLevelKey(uid));
    // A player from before the levels (an old stored config, no level yet) keeps that config: Tự chọn, stored now, because
    // the config loses its old form on the next change.
    if (raw === null && preLevelConfig) setLevelState({ ...defaultLevelState(), level: null });
    else levelStore.set({ state: parseLevelState(raw), banner: null });
  }
  if (user === uid) return;
  user = uid;
  if (!uid) {
    historyStore.set({ rows: parsePfdHistory(browserStore.getItem(LOCAL_KEY)), loading: false, err: '' });
    return;
  }
  historyStore.set({ rows: [], loading: true, err: '' });
  loadPreflopDecisions(PFD_HISTORY_MAX, readPfdDecision).then(
    // Rows saved while loading are kept.
    (rows) => { if (user === uid) historyStore.set({ rows: mergeHistoryRows(rows, historyStore.get().rows), loading: false }); },
    (e: Error) => { if (user === uid) { user = null; historyStore.set({ loading: false, err: `Không tải được lịch sử: ${e.message}` }); } },
  );
}

// Another tab wrote the signed-out history (QA T-1): its rows, plus this tab's own that it does not have yet.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === LOCAL_KEY && user === '') historyStore.set({ rows: joinPfdHistory(parsePfdHistory(e.newValue), e.newValue === null ? [] : store.get().session) });
  });
}

export function setLevelState(state: LevelState, banner: LevelChange = null) {
  levelStore.set({ state, banner });
  if (levelUser !== null) writes.set(pfdLevelKey(levelUser), () => JSON.stringify(state));
}

function save(record: PfdDecision, uid: string) {
  if (!uid) {
    const rows = [...historyStore.get().rows, record].slice(-PFD_HISTORY_MAX);
    historyStore.set({ rows });
    writes.set(LOCAL_KEY, () => JSON.stringify(historyStore.get().rows));
    // The session is still being restored: the decision moves to the account once it is known (B-66c).
    onRestored(async (id) => {
      if (!id || !await saveToAccount(record, id)) return;
      removeLocal(record);
      logDecision({ src: 'preflop', uid: id, rec: record }); // the account's plan may have loaded before the save
    });
    return;
  }
  void saveToAccount(record, uid).then((ok) => { if (ok) store.set({ saveErr: '' }); });
}

/**
 * Saves a decision to account `uid` and shows it in its history; false (and the reason shown) when it was not saved. Never rejects.
 * A success leaves an earlier error up: hands moved after the restore are saved in a row, one of them may have failed.
 */
async function saveToAccount(record: PfdDecision, uid: string): Promise<boolean> {
  try {
    const saved = await savePreflopDecision(uid, record);
    // Merged by id: a history load that was in flight may already hold this row.
    if (saved && levelUser === uid) historyStore.set({ rows: mergeHistoryRows(historyStore.get().rows, [{ ...record, ...saved }]).slice(0, PFD_HISTORY_MAX) });
    return true;
  } catch (e) {
    store.set({
      saveErr: e instanceof SessionExpiredError
        ? 'Không lưu được kết quả: phiên đăng nhập đã hết hạn. Đăng nhập lại để lưu vào tài khoản.'
        : `Không lưu được kết quả: ${(e as Error).message}`,
    });
    return false;
  }
}

/** Drops a decision that moved to the account from the local history (B-66c): the rows in memory may be the account's by now. */
function removeLocal(record: PfdDecision) {
  writes.flush();
  const rows = withoutDecision(parsePfdHistory(browserStore.getItem(LOCAL_KEY)), record);
  browserStore.setItem(LOCAL_KEY, JSON.stringify(rows));
  if (user === '') historyStore.set({ rows });
}

export const setDraft = (patch: Partial<PfdConfig>) => {
  const draft = { ...store.get().draft, ...patch };
  store.set({ draft });
  browserStore.setItem(CONFIG_KEY, JSON.stringify({ ...draft, v: CONFIG_V }));
};

/** "Phiên mới": the next answers are a new session (the old one stays in the history). */
export function newSession() {
  const { report, sessionId } = store.get();
  store.set({ session: [], sessionId: newId(), replayDone: null, ...(report?.id === sessionId ? { report: null } : {}) });
}

// ---------------------------------------------------------------------------------------------
// Preparing hands
// ---------------------------------------------------------------------------------------------

/** After this many requests without a usable node of the drawn kind, other kinds of the fetched sub-game are taken too. */
const OTHER_KINDS_AFTER = 2;

/** The level the run is dealt at (null: Tự chọn). */
const runLevel = (a: Active | null): DrillLevel | null => (a?.focus ? null : levelStore.get().state.level);

/** Generation of the running drill: answers of an older one are dropped. `pending`: the next hand being prepared. */
let gen = 0;
let pending: Promise<Solved> | null = null;
/** The latest prepare: an older one of the same generation (a level change re-queues) sends no further request (QA R-2). */
let turn = 0;
/** The generation whose showNext waits for `pending` (-1: none): a second click while dealing does nothing. */
let waiting = -1;
/** `pending` has its answer: the next hand comes at once. */
let ready = false;
/** Hands dealt in a row from the sub-game on screen while the next one is solved: at most MORE_MAX, so the stacks and seats keep changing. */
let extra = 0;
const MORE_MAX = 2;
/** Draws again this often when the drawn decision is the one on screen (a config may hold only that one). */
const REDRAWS = 5;
/** The drill's requests run one at a time: each waits for the previous one; a queued one of an older drill is not sent. */
let inflight: Promise<unknown> = Promise.resolve();
/**
 * (stack, node) pairs found not worth drilling, for these settings and model (QA B-45 R-1 / F-3: never asked again);
 * `clear`: also the ones without clear hands of two actions, which only Cấp 1 needs; `resteal`: the seats that hardly re-shove.
 */
let deadFor: { settings: TournamentSettings; model: PfdModel; all: Set<string>; clear: Set<string>; resteal: Set<string> } | null = null;
const deadSets = (settings: TournamentSettings, model: PfdModel) => {
  if (!deadFor || deadFor.settings !== settings || deadFor.model !== model) deadFor = { settings, model, all: new Set(), clear: new Set(), resteal: new Set() };
  return deadFor;
};

/** "Drill lại": the mistakes still to prepare (`queue`) and not answered or skipped yet (`left`). */
interface ReplayRun { queue: PfdReplay[]; left: number; n: number; good: number; skipped: number }
let rp: ReplayRun | null = null;

function endReplay() {
  if (rp && rp.n + rp.skipped > 0) store.set({ replayDone: { good: rp.good, n: rp.n, skipped: rp.skipped, left: rp.left } });
  rp = null;
}
/** A replayed mistake is answered (`good`) or skipped (undefined); the last one ends the run. */
function settle(run: ReplayRun, good?: boolean) {
  if (rp !== run) return;
  run.left--;
  if (good === undefined) run.skipped++; else { run.n++; if (good) run.good++; }
  if (!run.left) endReplay();
}

function request(t: number, msg: ComputeRequest): Promise<PreflopSolution> {
  const run = inflight.catch(() => {}).then(() => {
    if (t !== turn) throw new Error('stale');
    return compute<PreflopSolution>(msg);
  });
  inflight = run;
  return run;
}

/** The opener's sub-game at a stack, chipEV or ICM (`icmOff`: why ICM is off). `uneven`: at the settings' own stacks, and whether the bounties count. */
async function subgame(t: number, settings: TournamentSettings, stackBb: number, opener: number, model: PfdModel, uneven?: { bounty: boolean }) {
  const game = preflopGameFromSettings(settings, stackBb, !!uneven);
  let icmOff: string | null = null;
  let icm = null;
  if (model === 'icm') {
    const ig = preflopIcmGame(settings, stackBb, !!uneven, { icm: true, bounty: !!uneven?.bounty });
    icmOff = uneven ? ('reason' in ig ? icmOffText(ig.reason, true) : null) : pfdIcmOffText('reason' in ig ? ig.reason : null, game);
    if (!icmOff && 'game' in ig) icm = ig.game;
  }
  const withIcm = !!icm;
  if (uneven?.bounty && !icm) {
    const ig = preflopIcmGame(settings, stackBb, true, { icm: false, bounty: true });
    if ('reason' in ig) throw new PfdConfigError(ig.reason);
    icm = ig.game;
  }
  const res = await request(t, { kind: 'preflop', game, opener, ...(icm ? { icm, lean: true } : {}) });
  /** What a 1× bounty, and each seat's, is worth to the player who takes it, in the unit of the EVs. */
  const units = uneven?.bounty ? icm!.bounty!.units : null, bountyBb = units && bountyPayoff(icm!, 1) / (res.icm?.chipValue ?? 1), paid = units?.map((u) => u * bountyBb!);
  /** The hand's story at `node` of this sub-game. */
  const at = (node: PreflopNode, r: PreflopReport, close: readonly number[], level: DrillLevel | null, base: TournamentSettings): Solved => {
    const z = pfdSizes(res, node), { n } = game, live = preflopSizes(game, 0).allIn, covers = (p: number) => live[node.hero] >= live[p];
    const pr = pfdPrice(game, node, z), open = paid ? bountyOpen(r, covers, paid) : 0, call = paid ? bountyToCall(r, covers, paid) : 0;
    const notes = pfdNotes(n, node, r.actions, r.stackBb, game.sbLimp);
    const dealt = uneven ? unevenClasses(r, open) : null, hard = dealt ? close.filter((h) => dealt.includes(h)) : close;
    if (r.beside !== undefined) notes.push(besideText(r, r.beside));
    if (uneven && node.kind === 'vsRaise' && node.hero === n - 2 && n > 2) notes.push('Ở SB, lời giải này call rộng hơn các solver lớn: tay call mỏng thì fold cũng ổn.');
    if (uneven && node.kind === 'rfi' && node.hero >= n - 3 && r.actions.includes('raise')) notes.push('Ở BTN và SB, mô hình này all-in nhiều hơn bàn thật. Raise nhỏ mà vẫn lời hơn fold thì chỉ bị tính tối đa mức Hơi lệch.');
    const folds = r.summary.find((x) => x.action === 'fold')?.pct ?? 0, bbThird = node.kind === 'vsCall' && node.hero === n - 1;
    if (uneven && bbThird && folds > 60) notes.push('Ở BB với giá rẻ thế này, lời giải fold nhiều hơn bàn thật: call thêm những tay sát nút chỉ bị tính tối đa mức Hơi lệch.');
    if (bbThird && folds < 5) notes.push('Ở BB khi đã có người call, lời giải này gần như không fold; bàn thật vẫn fold những tay yếu nhất.');
    if (open && r.actions.includes('fold')) notes.push('Lời giải đã tính bounty của người ít chip hơn bạn. Phần bounty ăn được sau flop là ước tính, nên ở tay sát nút giữa fold và chơi tiếp, chọn khác lời giải chỉ bị tính tối đa mức Hơi lệch.');
    if (shovesForShort(r)) notes.push(SHOVES_FOR_SHORT_TEXT);
    return {
      r, hard, base, settings, labels: res.labels, stackBb: uneven ? nearestStack(r.stackBb) : stackBb, live,
      prompt: pfdPrompt(n, node, z, game.stacks?.[node.hero] ?? stackBb, node.kind === 'vsJam' && r.actions.includes('allin')),
      seats: seatStates(n, node, z), chips: { bets: pr.bets, antes: pr.antes, table: pr.total }, notes, price: priceText(pr, withIcm, r.actions.includes('call'), isCallVsJam(node.kind) && node.hero < n - 1 && seatStates(n, node, z).some((x, p) => p > node.hero && x.cls === 'wait')), model: withIcm ? 'ICM' : 'chipEV',
      situation: withIcm ? icmSituationText(settings, stackBb, !!uneven) : null, icmOff, source: res.source, level,
      ...(dealt ? { uneven: {
        deal: dealt, stacks: game.stacks!, open, call, bounties: units, bountyBb,
        need: call && !withIcm ? pr.toCall / (pr.pot + pr.toCall + call) : null,
      } } : {}),
    };
  };
  return { res, at };
}

/** The next mistake of the replay run that is still a decision, or null when none is left. */
async function prepareReplay(run: ReplayRun, t: number): Promise<Solved | null> {
  while (rp === run && run.queue.length) {
    const it = run.queue[0]; // taken off once its sub-game is there, so a failed request is retried
    const ok = !preflopGameErrors(preflopGameFromSettings(it.settings, it.stackBb, !!it.uneven)).length && !(it.uneven?.bounty && !hasBounty(it.settings.eventType));
    const sub = ok ? await subgame(t, it.settings, it.stackBb, it.node.opener, it.model, it.uneven) : null;
    if (t !== turn) throw new Error('stale');
    run.queue.shift();
    const sol = sub && nodeSolution(sub.res, it.node);
    if (sub && sol && sol.actions.length > 1) {
      const r = preflopReport(sub.res, it.node, sub.res.equities);
      if (r.evVsFold.every((e) => Number.isFinite(e[it.cls]))) return { ...sub.at(it.node, r, [], null, it.settings), replay: it };
    }
    settle(run);
    logSkipped(it.card);
  }
  return null;
}

/**
 * One node to deal: the replay run's next one, else a (stack, node) pair among the live ones of the config at the
 * current level, its opener sub-game (worker) and the first usable candidate of that sub-game. A pair without a usable
 * node is remembered as dead; when none is left the config cannot deal (PfdConfigError, no retry). Ends: every iteration
 * kills at least the drawn pair.
 */
async function prepare(a: Active, t: number, rand: () => number = Math.random): Promise<Solved> {
  const { config: base, settings } = a;
  const replayed = rp && await prepareReplay(rp, t);
  if (replayed) return replayed;
  if (base.uneven) return prepareUneven(a, t, rand);
  const level = runLevel(a);
  const config = pfdLevelConfig(base, level);
  const n = settings.tableSize;
  const gameAt = (stackBb: number) => preflopGameFromSettings(settings, stackBb);
  for (const s of config.stacks) {
    const errs = preflopGameErrors(gameAt(s));
    if (errs.length) throw new PfdConfigError(errs[0]);
  }
  const units = pfdUnits(n, config, gameAt);
  const { all, clear, resteal } = deadSets(settings, config.model);
  for (let miss = 0; ; miss++) {
    const dead = level === 1 ? new Set([...all, ...clear]) : config.resteal ? new Set([...all, ...resteal]) : all;
    const draw = () => (config.resteal ? drawResteal(units, dead, n, rand) : drawUnit(units, dead, rand, config.natural)), shown = store.get().cur?.key;
    let u = draw();
    for (let i = 0; i < REDRAWS && u && u.key === shown; i++) u = draw();
    if (!u) throw new PfdConfigError(PFD_NO_SPOT);
    const { res, at } = await subgame(t, settings, u.stackBb, u.node.opener, config.model);
    const used = new Set<string>();
    /** The first usable one of these decisions of the sub-game; the others are remembered as dead. */
    const pick = (from: PfdUnit[]): Solved | null => {
      for (const c of from) {
        if (used.has(c.key)) continue;
        used.add(c.key);
        const x = usableReport(res, c.node, res.equities);
        const jams = x && config.resteal ? restealClasses(x.r) : null;
        if (!x) all.add(c.key);
        else if (config.resteal) {
          if (jams) return { ...at(c.node, x.r, restealSide(jams, rand), level, settings), key: c.key };
          resteal.add(c.key);
        }
        else if (level === 1 && !clearDealable(x.r)) clear.add(c.key);
        else return { ...at(c.node, x.r, x.hard, level, settings), key: c.key };
      }
      return null;
    };
    const first = pick(subgameCandidates(units, dead, u, miss >= OTHER_KINDS_AFTER, rand));
    // Each opener has one open and many answers to it: the open comes first, or fast play would ask hardly any (realism B-133 R-1).
    if (first) return { ...first, more: () => pick(subgameCandidates(units, dead, u!, true, rand).sort((a, b) => +(b.node.kind === 'rfi') - +(a.node.kind === 'rfi'))) };
  }
}

/** The table the exercise "Stack lệch" is asking about: PER_TABLE questions from one solve. */
let table: { settings: TournamentSettings; model: PfdModel; sub: Awaited<ReturnType<typeof subgame>>; units: PfdUnit[]; left: number } | null = null;

/** A question at the table in use, else at a new one (stacks and bounties drawn, one opener's sub-game solved). */
async function prepareUneven({ config, settings }: Active, t: number, rand: () => number): Promise<Solved> {
  const { model, kinds } = config, bounty = hasBounty(settings.eventType);
  for (let i = 0; i < TABLES;) {
    if (!table || table.settings !== settings || table.model !== model || !table.left || !table.units.length) {
      i++;
      const own = drawUneven(settings, rand);
      // With few players left all but one can be under the solver's 10bb: another table, the settings are fine.
      if (preflopGameErrors(preflopGameFromSettings(own, 0, true)).length) continue;
      const all = unevenUnits(own, kinds, model === 'icm'), first = pickUneven(all, rand);
      if (!first) continue;
      const sub = await subgame(t, own, first.stackBb, first.node.opener, model, { bounty });
      table = { settings, model, sub, units: all.filter((u) => u.node.opener === first.node.opener), left: PER_TABLE };
    }
    const { sub, units } = table, u = pickUneven(units, rand)!;
    units.splice(units.indexOf(u), 1);
    const x = usableReport(sub.res, u.node, sub.res.equities), s = x && !rareOpen(sub.res, u.node) && sub.at(u.node, x.r, x.hard, null, settings);
    if (!s || s.uneven!.deal.length < MIN_DEAL || oneAnswer(s.r)) continue;
    table.left--;
    return s;
  }
  throw new PfdConfigError('Ở thiết lập giải này gần như bàn nào cũng chỉ có một đáp án (thường là fold), nên bài này không đủ câu để hỏi. Đổi giai đoạn hoặc loại giải trong Thiết lập giải, hoặc chọn chipEV.');
}
/** Fewer hands than this to deal at a node: the answer would be known before the cards. */
const MIN_DEAL = 20;

/** Deals a prepared node at its level and the current modes (a replay: its class, RNG as it was played, no timebank). */
function deal(s: Solved): Shown {
  if (s.replay) {
    const { cls, hard, rng } = s.replay;
    return { ...s, deal: { ...dealWeighted([cls], 1), hard }, modes: { rng, timebank: null }, ...(rng ? { roll: drawRoll() } : {}), ...(rp ? { pos: [rp.n + 1, rp.n + rp.left] as [number, number] } : {}) };
  }
  const modes = s.level === null ? levelModes(null, modeStore.get()) : PFD_LEVELS[s.level].modes;
  const share = pfdLevelConfig(store.get().active!.config, s.level).hardShare;
  if (s.uneven) {
    const close = s.hard.length > 0 && Math.random() < share;
    return { ...s, modes, deal: dealClass(s.r, close ? s.hard : s.uneven.deal, close), ...(modes.rng ? { roll: drawRoll() } : {}) };
  }
  return { ...s, modes, deal: dealPfd(s.r, s.level, share, modes.rng, s.hard), ...(modes.rng ? { roll: drawRoll() } : {}) };
}

function queue(a: Active) {
  const p = pending = prepare(a, ++turn);
  ready = false;
  const done = () => { if (pending === p) ready = true; };
  p.then(done, done); // shown (or dropped) by showNext
}

/** The next hand. The current one stays on screen, dimmed, until it arrives (QA B-45 U-1: no layout collapse). */
export function showNext() {
  const a = store.get().active;
  if (!a || waiting === gen) return;
  const { cur, answer: answered } = store.get();
  if (pending && !ready && !rp && cur?.more && answered && extra < MORE_MAX && cur.base === a.settings && cur.level === runLevel(a)) {
    const s = cur.more();
    if (s) {
      extra++;
      store.set({ cur: deal({ ...s, more: cur.more }), answer: null, err: '' });
      return;
    }
  }
  if (!pending) queue(a);
  const g = gen;
  waiting = g;
  store.set({ loading: true, err: '' });
  pending!.then((s) => {
    if (g !== gen) return;
    waiting = -1;
    // Prepared for another level or other settings (changed meanwhile): prepared again.
    const now = store.get().active!;
    if (!s.replay && (s.level !== runLevel(now) || s.base !== now.settings)) { pending = null; showNext(); return; }
    extra = 0;
    store.set({ cur: deal(s), answer: null, loading: false });
    queue(now); // the next hand, while this one is answered
  }, (e: Error) => {
    if (g !== gen) return;
    waiting = -1;
    pending = null;
    const config = e instanceof PfdConfigError;
    store.set({ cur: null, answer: null, loading: false, retry: !config, err: config ? e.message : workerErrorMessage(e.message, 'Thử lại') });
  });
}

// A level change prepares the next hand again at once (not during a replay: its queue does not depend on the level).
let lastLevel = levelStore.get().state.level;
levelStore.subscribe(() => {
  const { level } = levelStore.get().state;
  if (level === lastLevel) return;
  lastLevel = level;
  const a = store.get().active;
  if (a && !a.focus && pending && waiting !== gen && !rp) queue(a);
});

/**
 * Starts (or re-deals) the drill; a replay run stops. A plain "Chia lại" with the same config and settings keeps the
 * hand being prepared (QA B-45 F-2: it is just as valid, and its request is already running). `focus`: a plan drill.
 */
export function start(config: PfdConfig, settings: TournamentSettings, focus?: Active['focus']) {
  const a = store.get().active;
  if (rp || store.get().cur?.replay || !a || a.config !== config || a.settings !== settings) {
    endReplay();
    gen++;
    pending = null;
    store.set({ active: { config, settings, ...(focus ? { focus } : {}) } });
  }
  showNext();
}

/** The resteal exercise (lib/resteal.ts), at the user's EV model. */
export const RESTEAL = { id: 'resteal', name: 'Resteal 15–25bb' };
export const startResteal = (settings: TournamentSettings) => start(restealConfig(store.get().draft.model), settings, RESTEAL);

/** The exercise "Stack lệch" (lib/unevenStacks.ts). */
export const UNEVEN = { id: 'uneven', name: 'Stack lệch' };
export const startUneven = (settings: TournamentSettings) => start(unevenConfig(store.get().draft.model), settings, UNEVEN);

/** The run keeps the settings it started on: a step of the daily plan. */
const fixedRun = (a: Active) => !!a.focus && a.focus.id !== RESTEAL.id && a.focus.id !== UNEVEN.id;

/**
 * The tournament settings changed while a drill runs (B-93): the hand on screen stays, the next one is dealt on the new ones and the session
 * goes on. A step of the daily plan keeps its own.
 */
export function applySettings(settings: TournamentSettings) {
  const a = store.get().active;
  if (!a || a.settings === settings || fixedRun(a)) return;
  const next = { ...a, settings };
  store.set({ active: next });
  if (pending && waiting !== gen && !rp) queue(next);
}

/** "Drill lại": these mistakes first, then the running drill goes on (none running: the draft config). */
export function startReplay(items: PfdReplay[], settings: TournamentSettings) {
  endReplay();
  gen++;
  pending = null;
  rp = { queue: items.slice(), left: items.length, n: 0, good: 0, skipped: 0 };
  const st = store.get();
  store.set({ active: st.active ?? { config: st.draft, settings }, report: null, replayDone: null });
  showNext();
}

/** Leaves the plan's drill ("Thoát bài"): no run is active, the session keeps its answers. */
export function quit() {
  endReplay();
  gen++;
  turn++;
  pending = null;
  store.set({ active: null, cur: null, answer: null, loading: false, err: '' });
}

/** Records the answer: action `i` of the node, or 'timeout' (the timebank ran out). */
export function answer(i: number | 'timeout') {
  const st = store.get();
  const { cur } = st;
  if (!cur || st.answer || st.loading || (i !== 'timeout' && !(i >= 0 && i < cur.r.actions.length))) return;
  // A click that lands after the time is up, before the tick that fires the timeout, is a timeout too (QA T-B T-2).
  const timed = clock.stop(cur);
  const timeout = i === 'timeout' || !!timed?.expired;
  const { score: graded, rng } = scorePfd(cur.r, cur.deal.cls, timeout ? 'timeout' : i as number, cur.roll), score = cur.uneven ? softUneven(softBounty(graded, cur.r, cur.uneven.open), cur.r, cur.deal.cls) : graded;
  const record = pfdDecision({
    sessionId: st.sessionId, node: cur.r.node, stackBb: cur.stackBb, model: cur.model === 'ICM' ? 'icm' : 'chipEV', settings: cur.settings, cls: cur.deal.cls,
    hard: cur.deal.hard, actions: cur.r.actions, labels: actionLabels(cur.r), title: spotName(cur.r), score, level: cur.level, replay: !!cur.replay, rng, timeout,
    ...(cur.uneven ? { table: cur.uneven } : {}), tb: cur.modes.timebank, ms: timed?.ms, drill: st.active?.focus?.id,
  });
  logDecision({ src: 'preflop', uid: levelUser ?? '', rec: record });
  store.set({ answer: { score, rng, timeout }, session: [...st.session, record] });
  if (cur.replay && rp) settle(rp, isGood(score.grade));
  const lv = levelStore.get();
  const step = adaptStep(lv.state, record, PFD_PROMOTE_MEDIAN_MS);
  if (step.state !== lv.state) setLevelState(step.state, step.change);
  else if (lv.banner) levelStore.set({ banner: null });
  save(record, levelUser ?? '');
}
