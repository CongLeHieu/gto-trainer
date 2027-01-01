// Preflop Study 15–60bb (B-42, docs/PREFLOP.md §4): one opener sub-game of the tournament settings at a uniform stack,
// solved on demand in the worker (cached there per opener), studied hand by hand — action mix per class, EV of every
// action vs fold, equity vs the villain's range, range summary; first decisions and (B-44) the nodes after a 3-bet /
// 4-bet. chipEV, or (B-44b) ICM on demand compared with chipEV; postflop is approximated ("xấp xỉ").
// The node logic and texts are in lib/preflopStudy.ts; this file is its own lazy chunk.
import { okNote, JAM_DEALT_MAX, modelDoubt } from '../lib/drillPreflop';
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { More } from './More';
import './preflop.css';
import { useOpenSettings, useTournamentSettings } from './TournamentSettings';
import { fmtBb, fmtSecs, pct, PF_COLORS } from './display';
import { ActionLegend, GridHint, HandCell, HandGrid, LegendItem } from './HandGrid';
import { initialSolveState, latestSolver } from './latestSolve';
import { handFocus, moduleStore } from './moduleStore';
import { onStudySpot } from './studyLink';
import { lru } from '../lib/lru';
import { HAND_CLASSES } from '../lib/hands';
import { preflopGameErrors, type PreflopGame, preflopKey, PREFLOP_REACH_EPS } from '../lib/preflop';
import { fnv1a64, onPreflopGridFamily } from '../lib/preflopGrid';
import { preflopIcmFullChain, preflopIcmGame, preflopModelName } from '../lib/preflopIcm';
import { hasSeatStacks, MAX_STACK_BB } from '../lib/pushfoldMulti';
import {
  actionLabel, BEST_TIE_BB, DEEP_JAM_BB, FACING_WHAT, isCallKind, isCallVsJam, isLimpKind, fmtEvBb, icmComparison, IcmComparison, icmComparisonText, icmOffText, icmSituationText, gridFooterText, gridNoteText, heroNote, isAfterRaise, isOpenerHero, type PreflopFacingKind, keepOpener, keepVillain, MissingNode, missingNodeText, besideSeat, besideText, NO_DECISION_TEXT, shovesForShort, SHOVES_FOR_SHORT_TEXT, shortSeats, narrowRangeText, raisesLittle, jamsALot, jamsALotText, foldsLittle, FOLDS_LITTLE_TEXT, sbLoose, SB_LOOSE_TEXT, LIMP_RAISE_NOTE, SMALL_4BET_NOTE, RAISES_LITTLE_TEXT,
  COLD_3BET_NOTE, noOvercallText,
  nearestGridStack, nodeDepth, nodeSolution, nodeTitle, otherStack, otherStackHint, PF_MAX_STACK, PF_MIN_STACK, PF_NODE_GROUPS,
  PF_OFF_GRID_NOTICE, PF_PUSHFOLD_MAX, PF_QUICK_STACKS, PF_SOURCE, pctRow, PreflopChoice, preflopGameFromSettings, PreflopNode,
  preflopNode, preflopReport, PreflopReport, rareText, requestedHero, responderOf, sbText, settingsHeroPosition, shownEv, summaryText, villainOf,
} from '../lib/preflopStudy';
import { positionLabels } from '../lib/chips';
import { HAND_FILTERS, HandFilter, matchesFilter } from '../lib/study';
import { anteLabel, EVENT_LABELS, hasBounty, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';
import type { PreflopSolution } from '../lib/worker';
import { Term } from './Term';

/** The push/fold Study spot matching a preflop node (§4.5). */
export interface PushFoldLink { stackBb: number; action: 'open' | 'call'; heroFromBb: number; openerFromBb: number }

/** `situation`: the ICM situation of an ICM answer (icmSituationText at request time, so a stale answer keeps its own); `model`: what it pays (preflopModelName). */
interface Solved { key: string; node: PreflopNode; res: PreflopSolution; situation?: string; model: string }

type PreflopModel = 'chipEV' | 'icm';


// Module-level: kept while the view is unmounted; a running solve still lands here.
const store = moduleStore({
  choice: { stackBb: 25, kind: 'rfi', heroFromBb: null, openerFromBb: null, villainFromBb: null } as PreflopChoice,
  filter: 'all' as HandFilter,
  /**
   * Payoff model (B-44b): ICM only where the settings allow it, on the shipped grid stacks. A chosen ICM is kept where
   * it does not apply (chipEV shown, with a note; QA B-44b R-2 / T-3) and comes back when it does.
   */
  model: 'chipEV' as PreflopModel,
  /** Count the bounties of a PKO / KO event; only where every seat has its own stack. */
  bounty: true,
  ...initialSolveState<Solved>(),
  /** "Vì sao xấp xỉ?" panel: closed the first time (D-1: the answer first), then as the user left it. */
  whyOpen: false,
});
/**
 * Requests on the 'preflop' channel. Sub-games solved this session are kept on the main thread (copy of the worker's
 * answers): a result that lands after the user moved on is kept but not shown; going back to it needs no request.
 * Except a solve made because the grid file did not load (gridNote 'fetch', QA P3-1b T-4): going back asks the worker,
 * which tries the grid again.
 */
const answers = lru<string, Solved>(8);
const solver = latestSolver<Solved, PreflopSolution>(store, 'preflop', {
  get: (k) => answers.get(k),
  set: (k, v) => { if (v.res.gridNote !== 'fetch') answers.set(k, v); },
});

/** Hand under the pointer / focus and the clicked hand (grid and detail only). */
const { setHover, select, useFocused, useSelected } = handFocus();

/** A drill hand opened in Study (B-45b): its spot, model and hand; `opened`: its result takes the focus, unless the spot was edited first. */
let opened: PreflopChoice | null = null;
onStudySpot(({ choice, model, cls }) => { store.set({ choice, model }); select(cls); opened = choice; });

const update = (patch: Partial<PreflopChoice>) => store.set({ choice: { ...store.get().choice, ...patch } });

/** Huỷ appears for a grid load that takes longer than this (stalled connection; the load itself times out at 8 s). */
const GRID_LOAD_CANCEL_MS = 1500;

/** True once `key` (non-null) has stayed the same for `ms`. */
function useAfter(key: string | null, ms: number): boolean {
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    // Reset when the wait ends, so a later load of the same key waits `ms` again.
    if (key === null) { setDone(null); return; }
    const t = setTimeout(() => setDone(key), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return key !== null && done === key;
}

export function PreflopStudy({ onOpenPushFold }: { onOpenPushFold: (link: PushFoldLink) => void }) {
  const settings = useTournamentSettings();
  const { choice, filter, model, bounty, solved, progress, err, running, cancelledKey, whyOpen } = store.use();
  const perSeat = choice.perSeat === true && hasSeatStacks(settings);
  const game = useMemo(() => preflopGameFromSettings(settings, choice.stackBb, perSeat), [settings, choice.stackBb, perSeat]);
  const n = game.n;
  const heroDefault = settingsHeroPosition(settings, n);
  const node = useMemo(() => preflopNode(n, choice, heroDefault), [n, choice, heroDefault]);
  const errors = useMemo(() => preflopGameErrors(game), [game]);
  // Settings of the shipped grid (B-43): the slider snaps to the grid stacks (instant loads, no debounce); other stacks
  // are solved on demand via "Stack khác". Off the grid: the 1a slider with a debounced auto-solve.
  const onGrid = useMemo(() => onPreflopGridFamily(game), [game]);
  const gridStack = onGrid && PF_QUICK_STACKS.includes(choice.stackBb);
  const icmGame = useMemo(() => preflopIcmGame(settings, choice.stackBb, perSeat), [settings, choice.stackBb, perSeat]);
  /** The seats above the limit of the payoff games, or null. */
  const tooDeep = useMemo(() => {
    const deep = (game.stacks ?? []).flatMap((bb, i) => (bb > MAX_STACK_BB ? [`${positionLabels(n)[i]} có ${fmtBb(bb)}bb`] : []));
    return deep.length ? `${deep.join(', ')}: chỉ tính được ICM và bounty khi mọi stack ≤ ${MAX_STACK_BB}bb` : null;
  }, [game, n]);
  const icmOff = icmOffText('reason' in icmGame ? tooDeep ?? icmGame.reason : null, gridStack || perSeat);
  const canBounty = perSeat && hasBounty(settings.eventType);
  /** Why the bounties of these stacks cannot be counted (a stack above the payoff game's limit), or null. */
  const bountyOff = useMemo(() => {
    const x = canBounty ? preflopIcmGame(settings, choice.stackBb, perSeat, { icm: false, bounty: true }) : null;
    return x && 'reason' in x ? tooDeep ?? x.reason : null;
  }, [settings, choice.stackBb, perSeat, canBounty, tooDeep]);
  const pays = useMemo(() => ({ icm: model === 'icm' && !icmOff, bounty: canBounty && bounty && !bountyOff }), [model, icmOff, canBounty, bounty, bountyOff]);
  /** The payoff game of the model (null: plain chipEV). */
  const icm = useMemo(() => {
    if (!pays.icm && !pays.bounty) return null;
    const x = preflopIcmGame(settings, choice.stackBb, perSeat, pays);
    return 'game' in x ? x.game : null;
  }, [settings, choice.stackBb, perSeat, pays]);
  const key = useMemo(() => preflopKey(game, node.opener) + (icm ? `|icm:${fnv1a64(JSON.stringify(icm))}` : ''), [game, node.opener, icm]);

  const solve = () => {
    if (errors.length) return;
    const situation = icm ? icmSituationText(settings, choice.stackBb, perSeat) : undefined, name = preflopModelName(icm ? pays : { icm: false, bounty: false });
    solver.solve(key, { kind: 'preflop', game, opener: node.opener, ...(icm ? { icm } : {}) }, (res) => ({ key, node, res, situation, model: name }));
  };
  // Solved as soon as the opener sub-game changes (debounced for the stack slider); switching hero among the responders
  // of the same opener, or vs raise ↔ vs all-in, keeps the key: no new solve. Exception: a BB hero with the default
  // opener faces the BTN raise but the SB jam (B-63), so that switch changes the opener and the key.
  solver.useAutoSolve(key, { blocked: errors.length > 0, slider: choice.stackBb, debounceMs: onGrid || perSeat ? 0 : 250, start: solve });

  const fresh = solved?.key === key;
  // Status and Huỷ only for the spot on screen: a cached spot never shows another spot's progress (QA P3-1a T-2 / R-3).
  const busy = running?.key === key;
  // Waiting behind another spot's solve (QA P3-1b R-3): not a grid load, and Huỷ stops that solve.
  const waiting = busy && !running?.started;
  const gridLoad = busy && !waiting && gridStack && !progress && !icm;
  const slowLoad = useAfter(gridLoad ? key : null, GRID_LOAD_CANCEL_MS);
  const shownNode = fresh ? node : solved?.node;
  const report = useMemo(() => (solved && shownNode && nodeSolution(solved.res, shownNode) ? preflopReport(solved.res, shownNode, solved.res.equities) : null),
    [solved, shownNode]);
  // ICM answer: the chipEV answer of the same node beside it (B-44b).
  const cmp = useMemo(() => {
    const chip = solved?.res.icm?.chipEv;
    // Not when only one of the two has a short seat all-in beside the players: those are different spots.
    return report && chip && nodeSolution(chip, report.node) && besideSeat(chip, report.node) === (report.beside ?? null) ? icmComparison(report, preflopReport(chip, report.node, chip.equities)) : null;
  }, [report, solved]);
  // A batch 2 node the solved sub-game does not have at this stack (no small 3-bet / no 4-bet to size).
  const missing = fresh && solved && !report ? missingNodeText({
    kind: node.kind, stackBb: nodeDepth(game, node), hero: positionLabels(n)[node.hero], villain: positionLabels(n)[villainOf(node)],
    threeBet: !!solved.res.vs3bet[responderOf(node)], players: n, line: shortSeats(solved.res, node),
  }) : null;

  return (
    <div>
      <div className="panel pfs-spot">
        <h2 className="sr-only">Lời giải preflop 15–60bb</h2>
        <SettingsLine settings={settings} n={n} />
        <Notices settings={settings} icm={pays.icm} icmOff={icmOff !== null} perSeat={perSeat} bounty={pays.bounty} bountyOff={bountyOff} />
        <Controls game={game} perSeat={perSeat} node={node} choice={choice} onGrid={onGrid} limp={game.sbLimp === true} note={heroNote(n, choice.kind, requestedHero(n, choice, heroDefault), node.hero)} missing={missing}
          modelName={preflopModelName(pays)} model={<ModelChoice model={model} off={icmOff} bounty={canBounty ? pays.bounty : null} bountyOff={bountyOff} perSeat={perSeat} fullChain={preflopIcmFullChain(n, node.opener)} />} />
        {!onGrid && !perSeat && <p className="muted small pf-notice pf-offgrid">{PF_OFF_GRID_NOTICE}</p>}
        {!perSeat && choice.stackBb <= PF_PUSHFOLD_MAX && (
          <p className="small pf-pushfold-note">
            Ở {fmtBb(choice.stackBb)}bb 3-bet nhỏ chỉ có khi ≤ 1/3 stack; phần all-in / fold được giải chính xác.
            {/* Facing a min-raise has no push/fold counterpart (push/fold Study covers open shove and call vs shove; QA P3-1a R-7 / T-5). */}
            {(node.kind === 'rfi' || node.kind === 'vsJam') && <>{' '}Lời giải push/fold (chỉ shove / fold, có ICM + bounty) cho cùng spot:{' '}
              <button onClick={() => onOpenPushFold({
                stackBb: choice.stackBb, action: node.kind === 'rfi' ? 'open' : 'call', heroFromBb: n - 1 - node.hero, openerFromBb: n - 1 - node.opener,
              })}>Mở lời giải push/fold {fmtBb(choice.stackBb)}bb</button></>}
          </p>
        )}
        <div className="row pf-statusrow">
          {waiting ? (
            <>
              <span className="muted small pf-status" role="status">Đang chờ lượt giải trước…</span>
              <button onClick={solver.abort}>Huỷ</button>
            </>
          ) : gridLoad ? (
            // A grid load is sub-second: Huỷ (it restarts the worker and drops every cache, perf F-4) only once it is slow.
            <>
              <span className="muted small pf-status" role="status">Đang tải dữ liệu tính sẵn…</span>
              {slowLoad && <button onClick={solver.abort}>Huỷ</button>}
            </>
          ) : busy ? (
            <>
              <span className="muted small pf-status" role="status">{icm ? `Đang giải ${preflopModelName(pays)}` : 'Đang giải'}… {progress ? `${icm ? 'bước 2: ' : ''}${progress[0]}/${progress[1]} vòng lặp` : icm ? 'bước 1: giá trị fold…' : ''}</span>
              <button onClick={solver.abort}>Huỷ</button>
            </>
          ) : (!fresh || cancelledKey === key) && !errors.length && <button className="primary" onClick={solve}>Giải</button>}
        </div>
        {errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {err && <p className="error">{err}</p>}
      </div>
      {report && solved && <Results r={report} res={solved.res} stale={!fresh} filter={filter} cmp={cmp} situation={solved.situation ?? null} model={solved.model} />}
      {/* After the results, closed with a one-line teaser (D-1: the grid above the fold); the warning's "Vì sao?" link
          opens it and scrolls to it (B-44b U-8). */}
      <details id="pfs-why" className="panel pfs-why" open={whyOpen} onToggle={(e) => store.set({ whyOpen: e.currentTarget.open })}>
        <summary>Vì sao xấp xỉ?<span className="muted small"> — pot có người call là ước lượng, tối đa 3 người vào pot, {icm ? 'ICM' : 'chipEV'}</span></summary>
        <ul className="muted small">
          <li>Pot có người call được tính bằng số đo từ chính solver postflop của app: chúng tôi giải nhiều flop cho các loại pot thường gặp (raise rồi call, 3-bet, 4-bet, SB limp, cold call; stack 15–60bb), xem mỗi tay thực sự lấy được bao nhiêu phần pot khi có và không có vị trí, rồi dùng con số đó ở mọi pot. Đây là số trung bình qua các flop, nên từng tay có thể lệch vài phần trăm pot. Hai chỗ dễ thấy: từ 40bb BB call hơi rộng khi BTN min-raise, và ở 15bb mọi người all-in hơi nhiều.</li>
          <li>Các nhánh all-in hai người tính chính xác (equity all-in 169×169, hoà chia pot, card removal giữa hai người). Pot 3 người là xấp xỉ: phần pot suy từ equity và từ số đo tay đôi với từng đối thủ, chưa giải riêng pot 3 người sau flop.</li>
          <li>Mọi vị trí được call open. Sau một người call, những người sau được squeeze hoặc all-in, và riêng BB được call thêm. Sau một 3-bet, những người sau được all-in, hoặc call cú 3-bet all-in. Chưa có: hai người cold call trở lên trước BB, call hoặc 4-bet nhỏ khi gặp open và 3-bet, 4-bet nhỏ khi gặp squeeze, limp ở vị trí khác SB, và người sau một cú squeeze thì coi như fold.</li>
          <li>SB limp (khi Thiết lập giải để SB “Limp hoặc raise”): SB vào pot với 1bb, BB được check, raise lên một cỡ (3bb; tay đôi 3.5bb) hoặc all-in; gặp raise, SB có fold / call / all-in (không có limp-raise nhỏ). Nhiều tay limp và raise, hay check và raise, gần bằng EV: tần suất chỉ là một trong nhiều cách chơi tốt.</li>
          <li>Cỡ 3-bet: khoảng 3× open khi có vị trí, 4× khi không; nếu lớn hơn 1/3 stack thì thu nhỏ lại (ít nhất 2.5–2.7× open), không vừa nữa thì chỉ còn all-in. 4-bet nhỏ: khoảng 2.2–2.5× 3-bet, tối đa nửa stack; sau 4-bet nhỏ, người 3-bet có fold / call / all-in.</li>
          <li>Mặc định chipEV. Mô hình ICM (khi chọn): payoff theo ICM với bảng trả thưởng, số người còn lại và field của Thiết lập giải (như lời giải push/fold). Stack ở bàn là stack đang xem hoặc stack từng ghế; các bàn khác theo stack trung bình của Thiết lập giải. Người open đang xem và những người phản ứng với họ tính theo ICM. Khi sau người open còn tối đa 2 vị trí open (CO, BTN, SB), các vị trí đó cũng được giải theo ICM; với các vị trí sớm hơn, các vị trí open sau giữ chiến lược chipEV (quá rộng so với ICM), nên giá trị fold của người open hơi cao và range open ICM hơi chặt hơn thực tế (≤ 1 điểm % ở bubble, tới ~4 điểm % ở bàn cuối ≤ 20bb). Giá trị fold của người phản ứng bỏ qua việc bài của họ chặn range của người phía sau (xấp xỉ như phần reach). Bounty chỉ tính khi có stack từng ghế.</li>
          <li>Stack từng ghế (nhập trong Thiết lập giải): mỗi người all-in bằng đúng stack của mình, có side pot. Ai có dưới 4 lần cỡ open thì chỉ open all-in hoặc fold; ai call mà không còn ít nhất bằng số vừa call thì chỉ all-in hoặc fold. Bàn thật vẫn làm được những cách này. Sau một cú all-in ngắn, người sau được call đúng số tiền all-in hoặc all-in đè để đuổi người khác, tối đa 3 người vào pot. Khi một người ngắn đã all-in, hai người còn chip vẫn đánh tiếp với nhau: giá trị phần đó ước lượng như một pot có người call.</li>
          <li>Bounty (giải PKO / KO, chỉ khi có stack từng ghế): ai lấy hết chip của người bị loại thì được cộng giá trị bounty của họ, quy ra bb như lời giải push/fold. Trong pot còn đánh tiếp sau flop, tay càng mạnh càng hay ăn được bounty: tỉ lệ này đo bằng solver postflop của app, rồi chỉ tính một nửa (pot ba người: một phần mười) để range open ở các vị trí đầu và giữa gần với các số PKO mà GTO Wizard công bố (lệch dưới 1 điểm % ở hai vị trí đã so: UTG+1 và HJ). Từ BTN và SB, nhất là khi blind ngắn, mô hình all-in nhiều hơn họ, và ở SB call một open rộng hơn họ.</li>
          <li>ICM: pot có người call cũng có thể đi hết stack sau flop, nên một phần pot được tính như all-in: khoảng 60% ở SPR 1, 20% ở SPR 2, vài phần trăm khi sâu hơn. Phần này giữ nguyên chip trung bình, chỉ thêm rủi ro bị loại; chipEV không đổi. Con số cho stack sâu là ước lượng, nên range call dưới ICM chỉ gần đúng.</li>
        </ul>
      </details>
    </div>
  );
}

function SettingsLine({ settings, n }: { settings: TournamentSettings; n: number }) {
  const openSettings = useOpenSettings();
  const o = settings.open.openBb;
  return (
    <p className="small pf-settings">
      {tableLabel(n)} · {anteLabel(settings.ante)} · open {fmtBb(o)}bb · {sbText(settings, n)}{' '}
      <button className="link small" onClick={() => openSettings()}>Thiết lập giải</button>
    </p>
  );
}

function Notices({ settings, icm, icmOff, perSeat, bounty: counted, bountyOff }: { settings: TournamentSettings; icm: boolean; icmOff: boolean; perSeat: boolean; bounty: boolean; bountyOff: string | null }) {
  const late = settings.stage !== 'early' && settings.stage !== 'mid';
  const bounty = hasBounty(settings.eventType);
  const parts = [
    late && !icm ? `${STAGE_LABELS[settings.stage]}: đang xem chipEV${icmOff ? '.' : ' — chọn ICM trong “Cách tính” để tính ICM.'}` : '',
    bounty && !counted ? `${EVENT_LABELS[settings.eventType]}: chưa tính bounty. ${bountyOff ? `${bountyOff}.` : perSeat ? 'Bật “Tính bounty” trong “Cách tính”.' : 'Chọn “Stack từng ghế” để tính: ai ăn được bounty của ai phụ thuộc stack.'}` : '',
  ].filter(Boolean);
  return (
    <>
      {parts.length > 0 && <p className="warn small pf-notice">Thiết lập giải — {parts.join(' ')}</p>}
    </>
  );
}

/** Opens "Vì sao xấp xỉ?" and scrolls to it (QA B-44b U-8). */
const showWhy = () => {
  store.set({ whyOpen: true });
  // After the panel has opened: it is below the results, and a closed one would leave its text off the screen.
  requestAnimationFrame(() => document.getElementById('pfs-why')?.scrollIntoView({ block: 'start' }));
};

/**
 * chipEV / ICM switch (B-44b): a fieldset (QA B-44b U-13); ICM disabled with the reason tied to it (U-5). The chipEV
 * radio also stores chipEV on click, so it can be picked while it shows checked because ICM does not apply (R-2).
 */
function ModelChoice({ model, off, bounty, bountyOff, perSeat, fullChain }: { model: PreflopModel; off: string | null; bounty: boolean | null; bountyOff: string | null; perSeat: boolean; fullChain: boolean }) {
  const icmShown = model === 'icm' && !off;
  const pickChip = () => store.set({ model: 'chipEV' });
  return (
    <fieldset className="row pf-model">
      <legend>Mô hình:</legend>
      <label><input type="radio" name="pfs-model" checked={!icmShown} onChange={pickChip} onClick={pickChip} /> chipEV</label>
      <label><input type="radio" name="pfs-model" checked={icmShown} disabled={off !== null} onChange={() => store.set({ model: 'icm' })}
        aria-describedby={off ? 'pfs-model-off' : icmShown ? 'pfs-model-note' : undefined} /> ICM (so sánh với chipEV)</label>
      {off && <span id="pfs-model-off" className="muted small pf-model-off">{off}{model === 'icm' && ' Đang hiển thị chipEV; ICM bật lại khi áp dụng được.'}</span>}
      {bounty !== null && <label><input type="checkbox" checked={bounty} disabled={bountyOff !== null} aria-describedby={bountyOff ? 'pfs-bounty-off' : undefined} onChange={(e) => store.set({ bounty: e.target.checked })} /> Tính bounty</label>}
      {bounty !== null && bountyOff && <span id="pfs-bounty-off" className="muted small pf-model-off">{bountyOff}.</span>}
      {(icmShown || bounty) && (
        <span id="pfs-model-note" className="muted small pf-model-note">
          Tính trên máy bạn ({perSeat && !fullChain ? 'có thể tới một phút hoặc hơn: phải giải cả các vị trí open phía sau' : 'vài giây'}). {fullChain
            ? `Các vị trí open sau người open cũng tính theo ${preflopModelName({ icm: icmShown, bounty: bounty === true })}.`
            : `Xấp xỉ: các vị trí open sau người open vẫn theo chipEV${icmShown ? ', nên range open ICM hơi chặt hơn thực tế' : ', chưa tính bounty'}.`}{' '}
          <button type="button" className="link small" onClick={showWhy}>Vì sao xấp xỉ?</button>
        </span>
      )}
    </fieldset>
  );
}

/**
 * The snapping slider's pick: also when the value equals the thumb's (an off-grid stack sits at its nearest grid stack,
 * QA P3-1b T-3 / R-7: choosing that notch loads the grid stack). Idempotent (called from change, input and pointer-up).
 * All three are needed: choosing the thumb's own notch does not change the input's value, so React's onChange
 * (deduplicated on the value) does not fire; onInput (keyboard, programmatic) and onPointerUp (click, drag) do.
 */
const pickGridStack = (value: string) => {
  const s = PF_QUICK_STACKS[+value];
  if (s !== undefined && s !== store.get().choice.stackBb) update({ stackBb: s });
};

/** Villain select label: the villain's role at the node (QA B-44a U-7). */
const villainSelectLabel = (kind: PreflopNode['kind']) => (isAfterRaise(kind) ? `Người ${FACING_WHAT[kind as PreflopFacingKind]}` : 'Người open');

function Controls({ game, perSeat, node, choice, onGrid, limp, note, missing, modelName, model }: {
  game: PreflopGame; perSeat: boolean; node: PreflopNode; choice: PreflopChoice; onGrid: boolean; limp: boolean; note: string | null; missing: MissingNode | null; modelName: string; /** chipEV / ICM / bounty. */ model: ReactNode;
}) {
  const { n } = game, labels = positionLabels(n);
  const settings = useTournamentSettings(), openSettings = useOpenSettings(), hasStacks = hasSeatStacks(settings);
  // The stacks entered from the link here are the ones to look at.
  const wantStacks = useRef<string | null>(null);
  useEffect(() => {
    if (wantStacks.current === null || !hasStacks || JSON.stringify(settings.stacks) === wantStacks.current) return;
    wantStacks.current = null;
    update({ perSeat: true });
  }, [settings, hasStacks]);
  const [other, setOther] = useState('');
  const custom = otherStack(other);
  const hint = otherStackHint(other);
  const offGridStack = onGrid && !PF_QUICK_STACKS.includes(choice.stackBb);
  const snap = nearestGridStack(choice.stackBb);
  const openerHero = isOpenerHero(node.kind);
  const villainLabel = villainSelectLabel(node.kind);
  const seats = (from: number, to: number) => labels.map((l, p) => [l, p] as const).slice(from, to);
  const nodeRow = (list: (typeof PF_NODE_GROUPS)[number][1]) => (
    <div className="row">
      {list.map(([k, l]) => <label key={k}><input type="radio" name="pfs-node" checked={choice.kind === k} onChange={() => update({ kind: k })} /> {l}</label>)}
    </div>
  );
  const heroes = isLimpKind(node.kind) ? [[labels[node.hero], node.hero] as const]
    : isCallKind(node.kind) ? labels.map((l, p) => [l, p] as const).filter(([, p]) => (openerHero ? p < n - 2 : node.hero === node.caller ? p > 0 && p < n - 1 : p > 1))
      : openerHero ? labels.slice(0, n - 1).map((l, p) => [l, p] as const) : labels.slice(1).map((l, i) => [l, i + 1] as const);
  return (
    <>
      {perSeat ? (
        <p className="small pf-seat-stacks">{game.stacks!.map((s, p) => <span key={p} className={p === node.hero ? 'pf-seat-hero' : ''}>{labels[p]} <b>{fmtBb(s)}bb</b></span>)}</p>
      ) : <div className="row">
        <label htmlFor="pfs-stack">Stack mỗi người: <b>{fmtBb(choice.stackBb)} bb</b>{offGridStack && ' (giải trực tiếp)'}</label>
        {onGrid ? (
          <input id="pfs-stack" type="range" min={0} max={PF_QUICK_STACKS.length - 1} step={1} value={snap}
            aria-valuetext={offGridStack ? `${fmtBb(choice.stackBb)} bb (giải trực tiếp)` : `${PF_QUICK_STACKS[snap]} bb`}
            onChange={(e) => pickGridStack(e.target.value)} onInput={(e) => pickGridStack(e.currentTarget.value)}
            onPointerUp={(e) => pickGridStack(e.currentTarget.value)} />
        ) : (
          <input id="pfs-stack" type="range" min={PF_MIN_STACK} max={PF_MAX_STACK} step={1} value={choice.stackBb} onChange={(e) => update({ stackBb: +e.target.value })} />
        )}
        <span role="group" aria-label="Stack nhanh">
          {PF_QUICK_STACKS.map((s) => (
            <button key={s} className={choice.stackBb === s ? 'active' : ''} aria-pressed={choice.stackBb === s} onClick={() => update({ stackBb: s })}>{s}</button>
          ))}
        </span>
      </div>}
      <div className="pf-nodes" role="radiogroup" aria-label="Tình huống">
        {nodeRow(PF_NODE_GROUPS[0][1])}
        {/* The rarer lines are folded away, so on a phone the table stays near the choices. */}
        <details className="pf-node-group" open={!PF_NODE_GROUPS[0][1].some(([k]) => k === choice.kind)}>
          <summary className="small">Tình huống khác: bị raise lại{n > 2 && ', cold call, squeeze'}{limp && ', SB limp'}</summary>
          {/* The limp nodes only where the SB may limp (or one is still chosen after the settings changed). */}
          {PF_NODE_GROUPS.slice(1).filter(([, list]) => list.some(([k]) => k === node.kind) || (isLimpKind(list[0][0]) ? limp : isCallKind(list[0][0]) ? n > 2 : true)).map(([name, list]) => (
            <div key={name} role="group" aria-label={name}>
              <span className="muted small">{name}</span>
              {nodeRow(list)}
            </div>
          ))}
        </details>
      </div>
      {/* Right under the node choice that caused it, with a way out (QA B-44a U-3). */}
      {missing && (
        <p className="small st-rare pf-missing" role="note">
          {missing.text}{' '}
          <button className="link small" onClick={() => update({ kind: missing.target, heroFromBb: n - 1 - node.hero, openerFromBb: n - 1 - node.opener })}>Xem “{missing.targetLabel}”</button>
        </p>
      )}
      <div className="row">
        <label>Vị trí hero{' '}
          <select aria-label="Vị trí hero" value={n - 1 - node.hero}
            onChange={(e) => update({ heroFromBb: +e.target.value, openerFromBb: keepOpener(n, choice, +e.target.value), villainFromBb: keepVillain(choice, +e.target.value) })}>
            {heroes.map(([l, p]) => <option key={l} value={n - 1 - p}>{l}</option>)}
          </select>
        </label>
        {note && <span className="muted small pf-hero-note">{note}</span>}
        {isCallKind(node.kind) && (
          <>
            {!openerHero && <SeatSelect label="Người open" seats={seats(0, node.caller!)} value={node.opener} n={n} onPick={(openerFromBb) => update({ openerFromBb })} />}
            {node.hero !== node.caller && <SeatSelect label={node.kind === 'cold3bet' ? 'Người 3-bet' : node.kind === 'coldJam' ? 'Người 3-bet shove' : 'Người call'} seats={seats(node.opener + 1, responderOf(node))} value={node.caller!} n={n} onPick={(callerFromBb) => update({ callerFromBb })} />}
            {node.hero !== responderOf(node) && <SeatSelect label="Người squeeze" seats={seats(node.caller! + 1, n)} value={responderOf(node)} n={n} onPick={(villainFromBb) => update({ villainFromBb })} />}
          </>
        )}
        {openerHero && node.kind !== 'rfi' && !isLimpKind(node.kind) && !isCallKind(node.kind) && (
          <label>{villainLabel}{' '}
            <select aria-label={villainLabel} value={n - 1 - responderOf(node)} onChange={(e) => update({ villainFromBb: +e.target.value })}>
              {labels.map((l, p) => [l, p] as const).slice(node.hero + 1).map(([l, p]) => <option key={l} value={n - 1 - p}>{l}</option>)}
            </select>
          </label>
        )}
        {!openerHero && !isLimpKind(node.kind) && !isCallKind(node.kind) && (
          <label>{villainLabel}{' '}
            <select aria-label={villainLabel} value={n - 1 - node.opener} onChange={(e) => update({ openerFromBb: +e.target.value })}>
              {labels.slice(0, node.hero).map((l, p) => <option key={l} value={n - 1 - p}>{l}</option>)}
            </select>
          </label>
        )}
      </div>
      <More line={`theo ${modelName === 'chipEV' ? 'chip (chipEV)' : modelName}, ${perSeat ? 'stack từng ghế' : 'mọi người cùng stack'}`}>
        <div className="row" role="radiogroup" aria-label="Nguồn stack">
          <label><input type="radio" name="pfs-source" checked={!perSeat} onChange={() => update({ perSeat: false })} /> Mọi người cùng stack</label>
          <label><input type="radio" name="pfs-source" disabled={!hasStacks} checked={perSeat} onChange={() => update({ perSeat: true })} /> Stack từng ghế (thiết lập giải){!hasStacks && ' — chưa nhập'}</label>
          <button className="link small" onClick={() => { wantStacks.current = JSON.stringify(settings.stacks ?? null); openSettings('stacks'); }}>{hasStacks ? 'Sửa stack' : 'Nhập stack từng ghế'}</button>
        </div>
        {onGrid && !perSeat && (
          <span className="pf-other">
            <label>Stack khác: <input type="number" min={PF_MIN_STACK} max={PF_MAX_STACK} step={1} value={other} aria-label="Stack khác (bb)"
              onChange={(e) => setOther(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && custom !== null) update({ stackBb: custom }); }} /></label>
            <button disabled={custom === null} title={hint ?? undefined} onClick={() => custom !== null && update({ stackBb: custom })}>{custom === null ? 'Giải stack này' : `Giải ${custom}bb`}</button>
            {hint && <span className="muted small pf-other-hint" role="note">{hint}</span>}
          </span>
        )}
        {model}
      </More>
    </>
  );
}

/** A seat picker of the lines after a cold call; `onPick` gets the seat counted from the BB. */
function SeatSelect({ label, seats, value, n, onPick }: { label: string; seats: (readonly [string, number])[]; value: number; n: number; onPick: (fromBb: number) => void }) {
  return (
    <label>{label}{' '}
      <select aria-label={label} value={n - 1 - value} onChange={(e) => onPick(+e.target.value)}>
        {seats.map(([l, p]) => <option key={l} value={n - 1 - p}>{l}</option>)}
      </select>
    </label>
  );
}

interface ResultsProps { r: PreflopReport; res: PreflopSolution; stale: boolean; filter: HandFilter; cmp: IcmComparison | null; situation: string | null; model: string }

const Results = memo(function Results({ r, res, stale, filter, cmp, situation, model }: ResultsProps) {
  const inFilter = useMemo(() => HAND_CLASSES.map((h) => matchesFilter(h, filter)), [filter]);
  const opener = r.labels[r.node.opener];
  const title = useRef<HTMLHeadingElement>(null);
  // Opened from a drill: show and focus its result, not the top of the form (QA B-45b D-5/D-6).
  useEffect(() => {
    if (stale || !opened) return;
    const same = store.get().choice === opened;
    opened = null;
    if (!same) return;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: 'start' });
  }, [r, stale]);
  return (
    <div className="panel pfs-results">
      {stale && <p className="warn small">Tình huống đã thay đổi — đang hiển thị lời giải trước.</p>}
      {res.gridNote && <p className="small pf-gridnote">{gridNoteText(res.gridNote)}</p>}
      <h3 className="pf-title" ref={title} tabIndex={-1}>{nodeTitle(r, model)} <span className="pf-source" title={PF_SOURCE[res.source].tip}>{PF_SOURCE[res.source].label}</span></h3>
      {res.icm && (
        // QA B-44b U-7 / R-1 / P-5: which ICM situation, and the approximations of this answer.
        <p className="small muted pf-icm-situation">
          {model} · {situation}{res.icm.chain === 'chipEV' ? ' · vị trí open sau theo chipEV (xấp xỉ)' : ''}
        </p>
      )}
      {r.rare ? <p className="small st-rare" role="note">{rareText(r)}</p> : <>
        {r.actions.length === 1 && <p className="small pf-narrow" role="note">{NO_DECISION_TEXT}</p>}
        {shovesForShort(r) && <p className="small pf-narrow" role="note">{SHOVES_FOR_SHORT_TEXT}</p>}
        {r.beside !== undefined && <p className="small pf-narrow" role="note">{besideText(r, r.beside)}</p>}
        {r.node.kind === 'vsCall' && r.node.hero !== r.labels.length - 1 && <p className="small pf-narrow" role="note">{noOvercallText(r.labels[r.node.hero])}</p>}
        {r.node.kind === 'cold3bet' && <p className="small pf-narrow" role="note">{COLD_3BET_NOTE}</p>}
        {(r.node.kind === 'vsSqueeze' || r.node.kind === 'callVsSqueeze') && r.stackBb >= 50 && <p className="small pf-narrow" role="note">{SMALL_4BET_NOTE}</p>}
        {r.stackBb >= DEEP_JAM_BB && raisesLittle(r) && <p className="small pf-narrow" role="note">{RAISES_LITTLE_TEXT}</p>}
        {jamsALot(r) && <p className="small pf-narrow" role="note">{jamsALotText(r)}</p>}
        {foldsLittle(r) && <p className="small pf-narrow" role="note">{FOLDS_LITTLE_TEXT}</p>}
        {sbLoose(r) && <p className="small pf-narrow" role="note">{SB_LOOSE_TEXT}</p>}
        {r.node.kind === 'vsIso' && !r.actions.includes('raise') && <p className="small pf-narrow" role="note">{LIMP_RAISE_NOTE}</p>}
        {r.narrow && <p className="small pf-narrow" role="note">{narrowRangeText(r.labels[villainOf(r.node)], r.openerFreq)}</p>}
        <p className="small pf-summary">{summaryText(r)}</p>
        {cmp && <p className="small pf-compare">{icmComparisonText(cmp, r.node.kind, model)}</p>}
        <div className="row lk-filter" role="group" aria-label="Lọc tay bài">
          {HAND_FILTERS.map(([f, l]) => (
            <button key={f} className={filter === f ? 'active' : ''} aria-pressed={filter === f} onClick={() => store.set({ filter: f })}>{l}</button>
          ))}
        </div>
        {r.stackBb > (JAM_DEALT_MAX[r.node.kind] ?? Infinity) && (
          <p className="small pf-model-note">Ngoài đời hiếm ai all-in sâu như vậy. Range all-in của mô hình ở đây rộng hơn thật, nên đừng call rộng theo bảng này; drill cũng không chia tình huống này.</p>
        )}
        <div className="grid-split">
          <Grid r={r} title={nodeTitle(r, model)} inFilter={inFilter} moved={cmp?.moved ?? null} />
          <div className="grid-side">
            <Legend r={r} moved={!!cmp?.movedCount} />
            <Detail r={r} chipFreq={cmp?.chipFreq ?? null} model={model} />
          </div>
        </div>
      </>}
      <p className="small muted pf-footer">
        {res.source === 'grid' ? gridFooterText(res.exploitability, opener, res.iterations, res.converged) : <>
          <Term id="exploitability">Exploitability</Term> {res.exploitability.toFixed(4)} bb{res.icm ? ` tương đương (${model})` : ''} / khi fold tới {opener} · {res.iterations} vòng lặp · {fmtSecs(res.ms)}{res.cached ? ' (cache)' : ''}
          {!res.converged && ` — chưa đạt mục tiêu ${res.target} bb`}
        </>}
      </p>
    </div>
  );
});

function Legend({ r, moved }: { r: PreflopReport; moved: boolean }) {
  const items: LegendItem[] = r.actions.map((a, i) => ({ label: actionLabel(r.node.kind, a, r.sizes[i]), color: PF_COLORS[a] }));
  // Fold (the first action when there is one) goes last, as in every other legend.
  if (r.actions[0] === 'fold') items.push(items.shift()!);
  if (r.reach?.some((x) => x < PREFLOP_REACH_EPS)) {
    items.push({ label: 'Không đến được', className: 'pf-away-swatch', title: `Tay ${r.labels[r.node.hero]} gần như không mang tới tình huống này (đã fold hoặc chọn nhánh khác trước đó)` });
  }
  if (moved) items.push({ label: 'Đổi ≥ 20% so với chipEV', className: 'pf-moved-swatch' });
  return <ActionLegend items={items} />;
}

/** The hero (almost) never brings this class to the node (batch 2 nodes): its row is a best response, shown dimmed. */
const unreached = (r: PreflopReport, h: number) => r.reach !== null && r.reach[h] < PREFLOP_REACH_EPS;

function Grid({ r, title, inFilter, moved }: { r: PreflopReport; title: string; inFilter: boolean[]; moved: boolean[] | null }) {
  const cells = useMemo(() => HAND_CLASSES.map(({ index: h, label }): HandCell => {
    // Whole percentages summing to 100 per row (QA P3-1b P-7); "<1%" for an action taken less than that.
    const pcts = pctRow(r.actions.map((_, i) => r.freq[i][h]));
    const bars = r.actions.map((a, i) => ({ a, f: r.freq[i][h], p: pcts[i] })).filter((b) => b.f > 0);
    const away = unreached(r, h);
    const mv = !away && !!moved?.[h];
    return {
      className: 'pf-cell' + (away ? ' pf-away' : '') + (mv ? ' pf-moved' : ''),
      aria: `${label}: ${bars.map((b) => `${actionLabel(r.node.kind, b.a)} ${b.p > 0 ? b.p : '<1'}%`).join(', ')}${away ? ' (không đến được tình huống này)' : ''}${mv ? ' (đổi so với chipEV)' : ''}`,
      content: <>
        <span className="pf-bars" aria-hidden="true">
          {!away && bars.map((b) => <span key={b.a} style={{ width: `${b.f * 100}%`, background: PF_COLORS[b.a] }} />)}
        </span>
        <span className={'pf-hand' + (away ? '' : ' on-fill-label')}>{label}</span>
      </>,
    };
  }), [r, moved]);
  return <HandGrid label={title} cells={cells} inFilter={inFilter} className="pf-grid" hl={useFocused()} selected={useSelected()} onHover={setHover} onSelect={select} />;
}

function Detail({ r, chipFreq, model }: { r: PreflopReport; chipFreq: (number | null)[][] | null; model: string }) {
  const h = useFocused();
  if (h < 0) return <p className="small pf-detail"><GridHint /></p>;
  const hand = HAND_CLASSES[h];
  const eq = r.equityVsOpener?.[h];
  const away = unreached(r, h);
  // All-in nodes are settled at showdown: no realization caveat there (QA B-44a U-8).
  const jamNode = isCallVsJam(r.node.kind);
  const doubt = modelDoubt(r, h).ok;
  const tied = (i: number) => !doubt.includes(r.actions[i]) && r.evVsFold[r.best[h]][h] - r.evVsFold[i][h] < BEST_TIE_BB;
  return (
    <div className="pf-detail" aria-live="polite">
      {away && (
        <p className="small st-rare pf-away-note">
          {hand.label} gần như không bao giờ tới đây ({r.labels[r.node.hero]} đã fold hoặc chọn nhánh khác với {hand.label} trước đó). Bảng dưới là phản ứng tốt nhất giả định, chỉ để tham khảo.
        </p>
      )}
      <div className="scroll-x">
        <table className="icm-table st-table">
          <thead>
            {/* QA B-44b U-3 / P-4 / U-4: what each column holds; the parenthetical on its own line so the table fits 375px. */}
            <tr>
              <th>{hand.label} · {hand.combos.length} combo</th>
              <th className="numc">{chipFreq ? `Tần suất ${model}` : 'Tần suất'}</th>
              {chipFreq && <th className="numc">Tần suất chipEV</th>}
              <th className="numc">{chipFreq ? `EV ${model}` : 'EV'}<br /><span className="muted small">({chipFreq ? 'bb tương đương, ' : ''}{r.actions.length === 1 ? 'đã all-in sẵn' : `so với ${r.base}`})</span></th>
              <th />
            </tr>
          </thead>
          <tbody>
            {r.actions.map((a, i) => (
              <tr key={a}>
                <td><span className="nc-swatch" style={{ background: PF_COLORS[a] }} /> {actionLabel(r.node.kind, a, r.sizes[i])}</td>
                <td className="numc">{pct(r.freq[i][h], 1)}</td>
                {chipFreq && <td className="numc muted">{chipFreq[i][h] === null ? '—' : pct(chipFreq[i][h]!, 1)}</td>}
                <td className={'numc' + (shownEv(r.evVsFold[i][h]) > 0 ? ' ok' : shownEv(r.evVsFold[i][h]) < 0 ? ' error' : '')}>{fmtEvBb(r.evVsFold[i][h])}</td>
                <td className="pf-best">{r.actions.length === 1 ? '' : r.best[h] === i ? <><span aria-hidden="true">★</span><span className="pf-best-text"> tốt nhất{away ? ' (giả định)' : ''}</span></> : doubt.includes(r.actions[i]) ? <span className="muted">cũng ổn</span> : tied(i) ? <span className="muted">≈ ngang EV</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {doubt.length > 0 && !away && <p className="small">{okNote(Math.max(...doubt.map((a) => r.evVsFold[r.best[h]][h] - r.evVsFold[r.actions.indexOf(a)][h])))}</p>}
      {r.node.kind !== 'rfi' && (
        <p className="small">
          Equity vs range {FACING_WHAT[r.node.kind]} của {r.labels[villainOf(r.node)]}: <b>{eq !== undefined && Number.isFinite(eq) ? pct(eq, 1) : '—'}</b>
          <span className="muted"> — equity all-in (đã tính card removal{jamNode ? '' : ', chưa tính hiện thực hoá'})</span>
        </p>
      )}
    </div>
  );
}
