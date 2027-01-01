// State of "Tra cứu → Sau flop": the spot and question of the report, and the hand being walked through, street by street. Lives in the
// module, so it is there when the player comes back to the view.
import { compute } from '../lib/compute';
import { cardToString } from '../lib/cards';
import raw from '../lib/play/flop-report.json';
import { FlopReport, IcmStage, nextRange, OWN_FLOP_LIMITS, ownFlopConfig, PackedReport, realHands, reportKey, sameFlop, stageGame, stageWorth, unpackReport } from '../lib/play/flopLookup';
import { decodeFlop, flopFileName, lossOf, SolvedFlop } from '../lib/play/flopSet';
import { bbSeat, FLOP_SPOTS, LIVE_LIMITS, liveConfig, playGame, PlaySpot } from '../lib/play/spots';
import { mapCard, PostflopConfig, PostflopSolution, reachAlong, SAME_SUITS, SuitMap } from '../lib/postflop/postflop';
import { preflopSpot } from '../lib/postflop/preflopSpot';
import type { CalledPot } from '../lib/preflop';
import type { PreflopSolution } from '../lib/preflopService';
import { loadFlop } from './flopFiles';
import { liveSolve } from './liveSolve';
import type { TournamentSettings } from '../lib/tournament';
import { moduleStore } from './moduleStore';

const packed = raw.pots as unknown as Record<string, PackedReport>;
const reports = new Map<string, FlopReport>();
/** The report of a pot; null: its flops are not solved. */
export function reportOf(spot: PlaySpot, pot: CalledPot): FlopReport | null {
  const key = reportKey(spot, pot);
  if (!reports.has(key) && packed[key]) reports.set(key, unpackReport(packed[key]));
  return reports.get(key) ?? null;
}
export const LOOKUP_SPOTS = FLOP_SPOTS.filter((s) => s.pots.some((p) => reportOf(s, p)));

export type LookupModel = 'chips' | IcmStage;
/** A street of the hand: its solution, and the nodes walked through. */
export interface StreetAt {
  board: number[];
  pot: number;
  stack: number;
  sol: PostflopSolution;
  path: number[];
  /** What every action of a node loses against the best one, [action][hand] (bb), given the opponent's reach. */
  loss(node: number, villain: Float64Array): Promise<Float64Array>;
  /** Solved here and now (not a shipped flop). */
  live: boolean;
  /** Chips, or the prizes at a stage of the tournament. */
  model: LookupModel;
  /** What the results are worth on later streets, when not chips. */
  worth?: ReturnType<typeof stageWorth>;
  /** The same flop played for chips, to compare (samePath). */
  chips?: PostflopSolution;
}
export interface LookupState {
  spot: string;
  pot: CalledPot;
  /** The report's question (ReportLine.key); null: the usual one of the pot. */
  line: string | null;
  /** Board type the list of flops is narrowed to. */
  type: string | null;
  /** Chips, or the prizes at this stage of the tournament. */
  model: LookupModel;
  streets: StreetAt[];
  /** What is being solved or loaded. */
  busy: { text: string; slow: boolean; since: number } | null;
  error: string;
}
export const lookup = moduleStore<LookupState>({ spot: 'btn40', pot: 'srp', line: null, type: null, model: 'chips', streets: [], busy: null, error: '' });
export const spotNow = (s: Pick<LookupState, 'spot'>): PlaySpot => LOOKUP_SPOTS.find((x) => x.id === s.spot) ?? LOOKUP_SPOTS[0];

let job: AbortController | null = null;
/** A street solved again for the losses of a hand, after the worker went on to another one. */
let again: AbortController | null = null;
export function stopLookup() {
  if (!lookup.get().streets.length) place = null; // nothing was opened
  again?.abort();
  job?.abort();
  job = null;
  lookup.set({ busy: null });
}
/** Runs one load or solve at a time; `f` returns the streets to show. */
async function run(text: string, slow: boolean, f: (signal: AbortSignal) => Promise<StreetAt[]>) {
  again?.abort();
  job?.abort();
  const mine = (job = new AbortController());
  lookup.set({ busy: { text, slow, since: Date.now() }, error: '' });
  try {
    const streets = await f(mine.signal);
    if (!mine.signal.aborted) lookup.set({ streets, busy: null });
  } catch (e) {
    place = null;
    if (!mine.signal.aborted) lookup.set({ error: (e as Error).message, busy: null });
  }
  if (job === mine) job = null;
}

export function pickSpot(spot: PlaySpot, pot: CalledPot) {
  stopLookup();
  const pots = spot.pots.filter((p) => reportOf(spot, p));
  lookup.set({ spot: spot.id, pot: pots.includes(pot) ? pot : pots[0], line: null, type: null, streets: [], error: '', ...(spot.players === 2 ? { model: 'chips' } : {}) });
}
/** Where the list stood when a flop was opened from it, and which one. */
let place: { k: number; y: number } | null = null;
export const takePlace = () => { const x = place; place = null; return x; };
export function closeHand() {
  stopLookup();
  lookup.set({ streets: [], error: '' });
}

/** The street the worker solved last: only its losses can be asked without solving it again. null while it solves, and after a stopped solve. */
let latest: PostflopConfig | null = null;
async function solved(config: PostflopConfig, limits: Parameters<typeof liveSolve>[1], signal: AbortSignal, model: LookupModel): Promise<StreetAt> {
  latest = null;
  let s = await liveSolve(config, limits, signal);
  latest = config;
  /** By node: a street is always walked with the same hands. */
  const known = new Map<number, Float64Array>();
  return {
    board: config.board, pot: config.pot, stack: config.stack, sol: s.sol, path: [0], live: true, model,
    loss: async (node, villain) => {
      const was = known.get(node), n = s.sol.nodes[node];
      if (was) return was;
      if (latest !== config) {
        again?.abort();
        again = new AbortController();
        latest = null;
        s = await liveSolve(config, limits, again.signal);
        latest = config;
      }
      const loss = lossOf(await s.actionEv(node, villain), n.type === 'decision' ? s.sol.hands[n.player].length : 1);
      known.set(node, loss);
      return loss;
    },
  };
}
const shipped = (f: SolvedFlop): StreetAt => ({
  board: f.flop, pot: f.pot, stack: f.stack, sol: realHands(f.sol), path: [0], live: false, model: 'chips',
  loss: async (node) => f.loss.get(node) ?? new Float64Array(0),
});

/** The `i`-th flop of the report, its suits renamed by `suits`. */
const fetchFlop = async (spot: string, pot: CalledPot, i: number, suits: SuitMap) => decodeFlop(await loadFlop(flopFileName({ id: spot }, pot, i)), suits);
/** Opens a flop of the report: as shipped for chips, solved in the browser for prizes. */
export function openFlop(i: number, settings: TournamentSettings, suits: SuitMap = SAME_SUITS) {
  const { spot, pot, model } = lookup.get();
  place = { k: i, y: scrollY };
  if (model === 'chips') void run('Đang tải flop…', false, async () => [shipped(await fetchFlop(spot, pot, i, suits))]);
  else solveFlop(reportOf(spotNow(lookup.get()), pot)!.flops[i].flop.map((c) => mapCard(suits, c)), settings, { i, suits });
}
/** Opens any flop: the shipped one when there is one with the same cards up to the suits' names, else solved in the browser. */
export function openOwn(cards: number[], settings: TournamentSettings) {
  const st = lookup.get(), spot = spotNow(st), { pot } = st, same = sameFlop(reportOf(spot, pot)?.flops ?? [], cards);
  if (same) openFlop(same.index, settings, same.suits);
  else solveFlop(cards, settings);
}
/** `chips`: the same flop among the shipped ones. */
function solveFlop(cards: number[], settings: TournamentSettings, chips?: { i: number; suits: SuitMap }) {
  const st = lookup.get(), spot = spotNow(st), { pot, model } = st;
  void run(`Đang giải flop ${cards.map(cardToString).join(' ')}…`, true, async (signal) => {
    const icm = model === 'chips' ? null : stageGame(settings, spot, model);
    if (icm && 'reason' in icm) throw new Error(icm.reason);
    const worth = icm ? stageWorth(icm.game, spot) : undefined;
    const game = playGame(spot), res = await compute<PreflopSolution>({ kind: 'preflop', game, opener: spot.opener, ...(icm ? { icm: icm.game, lean: true } : {}) });
    signal.throwIfAborted();
    const s = preflopSpot(game, res, bbSeat(spot), pot);
    if (!s) throw new Error('Trong lời giải preflop, không có tay nào đi tới pot này.');
    const at = await solved({ ...ownFlopConfig(s, pot, cards), utility: worth?.(s.pot, s.stack) }, OWN_FLOP_LIMITS, signal, model);
    const was = chips && realHands((await fetchFlop(spot.id, pot, chips.i, chips.suits)).sol);
    return [{ ...at, worth, ...(was ? { chips: was } : {}) }];
  });
}

/** Cuts the walk back to node `k` of street `s`, then on to `child`. */
export function walkTo(s: number, k: number, child?: number) {
  const streets = lookup.get().streets.slice(0, s + 1), path = streets[s].path.slice(0, k + 1);
  stopLookup();
  streets[s] = { ...streets[s], path: child === undefined ? path : [...path, child] };
  lookup.set({ streets, error: '' });
}
/** The turn or river card: the next street is solved from the hands that got there. */
export function dealNext(card: number) {
  const { streets } = lookup.get(), at = streets[streets.length - 1], { x } = at.sol.nodes[at.path[at.path.length - 1]];
  const board = [...at.board, card], street = board.length === 4 ? 'turn' : 'river';
  void run(`Đang giải ${street}…`, false, async (signal) => {
    const reach = reachAlong(at.sol, at.path);
    const [a, b] = [nextRange(at.sol, 0, reach[0], board), nextRange(at.sol, 1, reach[1], board)];
    if (!a || !b) throw new Error('Theo lời giải, không có tay nào đi tới đây: chọn nhánh khác.');
    const pot = at.pot + x[0] + x[1], stack = at.stack - Math.max(...x);
    const config = liveConfig({ board, pot, stack, ranges: [a, b], utility: at.worth?.(pot, stack) });
    return [...streets, { ...(await solved(config, LIVE_LIMITS[street], signal, at.model)), worth: at.worth }];
  });
}
