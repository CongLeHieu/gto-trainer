// Study view (B-5): one short-stack push/fold spot of the tournament settings, studied hand by hand — strategy grid,
// EV of each action, equity, range summary, filters, borderline hands; chipEV vs ICM and with vs without bounty side by
// side. Solved in the worker (all nodes of the game at once, cached there); the node maths is in lib/study.ts.
import './study.css';
import { PUSH_FOLD_REAL_BB, PUSH_FOLD_REAL_NOTE } from '../lib/study';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { LazySlot } from './ErrorBoundary';
import { initialSolveState, latestSolver } from './latestSolve';
import { lazyRetry } from './lazyRetry';
import { More } from './More';
import { SolveProgress } from './SolveProgress';
import { FGS_LIMITS, FgsSelect, fgsNote } from './FgsSelect';
import type { PushFoldLink } from './PreflopStudy';
import { ActionLegend, GridHint, HandCell, HandGrid } from './HandGrid';
import { actionColor, RangeGrid } from './RangeGrid';
import { onStudySpot, openInStudy } from './studyLink';
import { useOpenSettings, useTournamentSettings } from './TournamentSettings';
import { diverging, fmtBb, fmtBf, pct } from './display';
import { fmtInt } from '../lib/format';
import { handFocus, moduleStore } from './moduleStore';
import { HAND_CLASSES, rangePercent } from '../lib/hands';
import { bountyRatio, bountyRatioText, bountyRatioWarn, PKO_SEATS_NOTE, PKO_SEATS_TITLE } from '../lib/pkoRatio';
import { bountyBb, gameKey, hasSeatStacks, positionLabels } from '../lib/pushfoldMulti';
import {
  borderline, BORDERLINE_BB, editChoice, effectiveStack, EV_TIE_BB, evBandCounts, formatDiff, formatEv, HAND_FILTERS, HandFilter, matchesFilter,
  plays, poolInBuyIns, rangeSummary, RARE_NODE, reportDiff, settingsHeroLabel, signed, titleStack, StrategyDiff, StudyChoice, StudyCompare, studyGames,
  StudyGames, StudyNode, StudyReport, STUDY_SOLVE,
} from '../lib/study';
import { anteLabel, chipOnlyStage, EVENT_LABELS, seatedNote, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';
import type { StudySolution } from '../lib/worker';
import { Term } from './Term';

const MAX_UNIFORM = 20;
const BOUNTY_CMP_NOTE = 'So sánh có ↔ không bounty cần stack từng ghế (Thiết lập giải): khi mọi người cùng stack, ai cũng cover nhau nên hiệu ứng bounty bị phóng đại.';
const FOLD_COLOR = 'var(--act-fold)';
const BORDERLINE = 12;

type Report = StudySolution[number];
interface Solved { key: string; reports: StudySolution; labels: string[]; compare: StudyCompare; pool: number; bountyBb: number | null; perSeat: boolean }

// Module-level: kept while the tab is unmounted; a running solve still lands here. `choice` / `compare`: what the user
// picked (studyGames derives what is actually solved).
const store = moduleStore({
  /** Study mode (B-42): the push/fold view or the preflop 15–60bb view (its own lazy chunk). */
  view: 'pushfold' as 'pushfold' | 'preflop',
  choice: { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: null, openerFromBb: 2 } as StudyChoice,
  compare: 'none' as StudyCompare,
  filter: 'all' as HandFilter,
  ...initialSolveState<Solved>(),
});
/** Requests on the 'study' channel (Giải / Huỷ / automatic solve, shared with the preflop view: latestSolve.ts). */
const solver = latestSolver<Solved, StudySolution>(store, 'study');
/** Hand under the pointer / focus and the clicked hand (grids and detail table only). */
const { setHover, select, useFocused, useSelected } = handFocus();

const freqText = (f: number) => `${Math.round(f * 100)}%`;
const actionWord = (r: Pick<StudyReport, 'node'>) => (r.node.action === 'open' ? 'shove' : 'call');

/** Title of a node: "BTN shove khi được fold tới" / "BB call vs SB shove". */
export function nodeTitle(labels: string[], node: StudyNode): string {
  return node.action === 'open'
    ? `${labels[node.hero]} shove khi được fold tới`
    : `${labels[node.hero]} call vs ${labels[node.opener]} shove${node.hero > node.opener + 1 ? ' (người giữa đã fold)' : ''}`;
}

const PreflopStudy = lazyRetry(() => import('./PreflopStudy').then((m) => ({ default: m.PreflopStudy })));
const VIEWS = [['pushfold', 'Push/fold ≤ 20bb'], ['preflop', 'Preflop 15–60bb']] as const;
const showPreflop = () => store.set({ view: 'preflop' });
/** A drill hand opened in Study (B-45b) is a preflop spot; PreflopStudy reads the spot itself. */
onStudySpot(showPreflop);

/** Study tab: the push/fold view (B-5) or the preflop view (B-42), switched at the top. */
export function StudyTab() {
  const settings = useTournamentSettings();
  const { view } = store.use();
  // "Mở Study push/fold {S}bb" from the preflop view: the same hero / opener as a push/fold node at the same uniform stack.
  const openPushFold = ({ stackBb, action, heroFromBb, openerFromBb }: PushFoldLink) => store.set({
    view: 'pushfold', compare: 'none',
    choice: editChoice(settings, store.get().choice, { stackSource: 'uniform', uniformBb: stackBb, action, heroFromBb, openerFromBb }),
  });
  return (
    <div>
      <div className="row" role="group" aria-label="Loại lời giải">
        {VIEWS.map(([v, l]) => (
          <button key={v} className={view === v ? 'active' : ''} aria-pressed={view === v} onMouseEnter={v === 'preflop' ? PreflopStudy.preload : undefined}
            onClick={() => store.set({ view: v })}>{l}</button>
        ))}
      </div>
      {view === 'pushfold' ? <PushFoldStudy /> : (
        <LazySlot fallback={<p className="muted">Đang tải…</p>}><PreflopStudy onOpenPushFold={openPushFold} /></LazySlot>
      )}
    </div>
  );
}

function PushFoldStudy() {
  const settings = useTournamentSettings();
  const { choice, compare, filter, solved, progress, err, running, cancelledKey } = store.use();
  const sp = useMemo(() => studyGames(settings, choice, compare), [settings, choice, compare]);
  const key = useMemo(() => JSON.stringify([sp.games.map((g) => gameKey(g.game)), sp.node]), [sp]);
  const n = sp.games[0].game.stacks.length;
  const bountyValue = sp.bountyEvent ? bountyBb(settings) : null;

  const solve = () => {
    if (sp.errors.length) return;
    const meta = { key, labels: sp.labels, compare: sp.compare, pool: poolInBuyIns(settings), bountyBb: bountyValue, perSeat: sp.choice.stackSource === 'settings' };
    solver.solve(key, { kind: 'study', games: sp.games.map((g) => g.game), node: sp.node }, (reports) => ({ ...meta, reports }),
      sp.games.filter((g) => g.game.fgs).map((g) => gameKey(g.game)).join());
  };

  // Study browser: the spot is solved as soon as it changes (debounced only for the stack slider, F-4). Results come from
  // the worker cache when the game was solved before (another node of it, or a previous visit).
  solver.useAutoSolve(key, { blocked: sp.errors.length > 0, slider: choice.uniformBb, debounceMs: 200, start: solve, stopOnLeave: true });

  return (
    <div>
      <div className="panel study-spot">
        <h2 className="sr-only">Lời giải push/fold ≤ 20bb</h2>
        <p className="muted small">
          Theo Thiết lập giải: {tableLabel(n)}, {anteLabel(settings.ante)}, {EVENT_LABELS[settings.eventType]}, {STAGE_LABELS[settings.stage]},
          {' '}{fmtInt(settings.fieldSize)} người (còn {fmtInt(settings.playersLeft)}).
        </p>
        <SpotControls settings={settings} sp={sp} />
        <div className="row">
          {running ? (
            <>
              <SolveProgress progress={progress} />
              <button onClick={solver.abort}>Huỷ</button>
            </>
          ) : (solved?.key !== key || cancelledKey === key) && !sp.errors.length && <button className="primary" onClick={solve}>Giải</button>}
        </div>
        {sp.errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {err && <p className="error">{err}</p>}
      </div>
      {solved && <Results solved={solved} stale={solved.key !== key} filter={filter} />}
      <details className="panel">
        <summary>Giả định (xấp xỉ, không phải solver đầy đủ)</summary>
        <ul className="muted small">
          <li>Mô hình push/fold: chỉ shove hoặc fold, tối đa một người call (như Tra cứu → Bảng push/fold). Sát bàn thật khi stack ≤ {PUSH_FOLD_REAL_BB}bb; sâu hơn thì min-raise / limp tốt hơn.</li>
          <li>Khi stack dưới khoảng 6bb, hoặc có stack ngắn ngồi sau, nhiều người cùng call là chuyện thường và mô hình một người call không còn đúng. Ở đó app để mọi ghế điều chỉnh range theo nhau qua hàng nghìn ván chia thử, rồi tính EV từng tay với range đó, có side pot, ICM và bounty (chưa cộng FGS, chưa tính cược sau flop cho side pot). Đây là ước lượng: EV một tay thường lệch khoảng 0.1bb, có khi hơn; tay sát mức thì hai cách chơi đều được.</li>
          <li>EV: chipEV = stack sau ván (hiển thị lời / lỗ so với stack trước ván, bb). ICM = $EV <Term id="malmuth-harville">Malmuth–Harville</Term>, % prize pool và số buy-in (giải PKO: phần prize pool không gồm bounty); chênh lệch EV còn quy ra “≈ bb”: theo giá trị chip trung bình ở bàn (chip TB bàn) và theo giá trị biên của chip hero (chip hero — với stack lớn, mỗi chip của hero thường đáng ít hơn chip trung bình).</li>
          <li>ICM + <Term id="fgs">FGS</Term>: giá trị của mỗi kết quả là $EV sau khi bàn này chơi thêm vài ván push/fold nữa ({FGS_LIMITS}; button xoay, bỏ qua luật button chết, mọi người chơi theo Nash, cũng tối đa một người call), rồi mới tính ICM. Blind không tăng, không ai bị chuyển bàn, các bàn khác đứng yên: gần bubble nhiều bàn, stack ngắn fold thật ra tốt hơn một chút so với mô hình vì bàn khác cũng loại người. Exploitability chỉ đo ván này, không gồm sai số của các ván sau (EV lệch tới khoảng 0.01bb). Bubble factor vẫn là của ICM thường.</li>
          <li>Lời giải đạt exploitability ≤ {STUDY_SOLVE.target}bb mỗi vị trí mở (chặt như bảng Nash). Ô có |EV − EV fold| &lt; {EV_TIE_BB}bb được tô sọc “≈ hoà EV”: hai hành động gần như bằng EV, tần suất hỗn hợp ở đó không có ý nghĩa thực tế; các ô khác hiển thị hành động thuần theo dấu của chênh lệch EV.</li>
          {sp.bountyEvent && <li>Bounty: chỉ tính khi có stack từng ghế (ai <Term id="cover">cover</Term> ai). Ghế chưa nhập bounty mang bounty trung bình của giai đoạn ≈ (số người đăng ký / số người còn lại)^phần tích luỹ — ước lượng; nhập bounty từng ghế trong Thiết lập giải để chính xác hơn.</li>}
          <li>Equity: all-in equity từ ma trận 169×169 (có card removal giữa hai người, hoà tính một nửa). Khi open shove: equity khi bị call, theo xác suất từng người phía sau call.</li>
          <li>Range summary tính theo số combo; “EV so với fold” là trung bình trên mọi tay được chia (không tính card removal với người khác).</li>
        </ul>
      </details>
    </div>
  );
}

/** Up to this stack the coming big blind decides much: FGS that does not reach it is warned about (QA B-68 P-1). */
const FGS_WARN_BB = 6;

/** The spot selectors: node, positions, stacks, EV model, bounty and comparison. Render from the effective choice (sp). */
function SpotControls({ settings, sp }: { settings: TournamentSettings; sp: StudyGames }) {
  const { node, choice: c } = sp;
  const stacks = sp.games[0].game.stacks;
  const n = stacks.length;
  const labels = positionLabels(n);
  const hasStacks = hasSeatStacks(settings);
  const openSettings = useOpenSettings();
  // Opened the settings from the "Nhập stack từng ghế" link: use the per-seat stacks once they are saved.
  const wantSeatStacks = useRef(false);
  useEffect(() => {
    if (hasStacks && wantSeatStacks.current) { wantSeatStacks.current = false; update({ stackSource: 'settings' }); }
  }, [hasStacks]);
  const update = (patch: Partial<StudyChoice>) => store.set({ choice: editChoice(settings, store.get().choice, patch) });
  const heroOptions = node.action === 'open' ? labels.slice(0, n - 1) : labels.slice(1);
  const heroOffset = node.action === 'open' ? 0 : 1;
  const deep = c.stackSource === 'settings' && stacks.some((x) => x > MAX_UNIFORM);
  const uniform = c.stackSource === 'uniform';
  // PKO on (B-61): the table's mean bounty vs the node's effective stack.
  const units = sp.games[0].game.bounty?.units;
  const ratio = units ? bountyRatio(settings, units, effectiveStack(stacks, node)) : null;
  const icm = sp.games.some((g) => g.game.mode === 'icm');
  const fgs = Math.max(...sp.games.map((g) => g.game.fgs ?? 0));
  // B-20: a satellite where everyone left has a seat: ICM (and the chipEV ↔ ICM comparison) is meaningless.
  const seated = seatedNote(settings), late = chipOnlyStage(settings);
  const compares: [StudyCompare, string][] = [['none', 'Một lời giải'], ['icm', 'So sánh chipEV ↔ ICM'], ['fgs', 'So sánh ICM ↔ FGS'], ...(sp.bountyEvent ? [['bounty', 'So sánh có ↔ không bounty'] as [StudyCompare, string]] : [])];
  return (
    <>
      <div className="row" role="radiogroup" aria-label="Tình huống">
        <label><input type="radio" name="st-action" checked={c.action === 'open'} onChange={() => update({ action: 'open' })} /> Open shove</label>
        <label><input type="radio" name="st-action" checked={c.action === 'call'} onChange={() => update({ action: 'call' })} /> Gặp shove</label>
      </div>
      <div className="row">
        <label>Hero{' '}
          <select aria-label="Vị trí hero" value={c.heroFromBb === null ? 'settings' : String(n - 1 - node.hero)}
            onChange={(e) => update({ heroFromBb: e.target.value === 'settings' ? null : +e.target.value })}>
            <option value="settings">Theo thiết lập ({settingsHeroLabel(settings, sp)})</option>
            {heroOptions.map((l, i) => <option key={l} value={n - 1 - (i + heroOffset)}>{l}</option>)}
          </select>
        </label>
        {node.action === 'call' && (
          <label>Người shove{' '}
            <select aria-label="Người shove" value={n - 1 - node.opener} onChange={(e) => update({ openerFromBb: +e.target.value })}>
              {labels.slice(0, node.hero).map((l, p) => <option key={l} value={n - 1 - p}>{l}</option>)}
            </select>
          </label>
        )}
        {!uniform && <span className="muted small">stack hiệu dụng {fmtBb(effectiveStack(stacks, node))}bb</span>}
      </div>
      {!deep && node.action === 'open' && effectiveStack(stacks, node) > PUSH_FOLD_REAL_BB && (
        <p className="warn small">{PUSH_FOLD_REAL_NOTE}{effectiveStack(stacks, node) >= 14 && <> <button className="link small" onClick={() => openInStudy({ model: 'chipEV', cls: 0, choice: { stackBb: Math.max(15, Math.round(effectiveStack(stacks, node))), kind: 'rfi', heroFromBb: n - 1 - node.hero, openerFromBb: n - 1 - node.hero, villainFromBb: null } })}>Xem Preflop 15–60bb</button></>}</p>
      )}
      {deep && (
        <p className="warn small">
          Có stack trên {MAX_UNIFORM}bb: mô hình push/fold (chỉ shove hoặc fold) kém chính xác khi sâu hơn {MAX_UNIFORM}bb — kết quả chỉ để tham khảo.{' '}
          <button onClick={showPreflop}>Xem Preflop 15–60bb</button>
        </p>
      )}
      {c.stackSource === 'uniform' && (
        <div className="row">
          <label htmlFor="st-uniform">Stack mỗi người: <b>{c.uniformBb} bb</b></label>
          <input id="st-uniform" type="range" min={1} max={MAX_UNIFORM} step={0.5} value={c.uniformBb} onChange={(e) => update({ uniformBb: +e.target.value })} />
        </div>
      )}
      {fgs > 0 && node.action === 'open' && node.hero >= fgs && stacks[node.hero] <= FGS_WARN_BB && (
        <p className="warn small">{labels[node.hero]} chỉ trả big blind sau {node.hero + 1} ván, ngoài tầm {fgs} ván đang tính: range stack ngắn ở đây có thể chặt hơn thực tế.</p>
      )}
      {ratio && ratio.ratio > 1 && <p className="warn small">{bountyRatioWarn('stack hiệu dụng')}</p>}
      {seated && <p className="warn small">{seated}</p>}
      {/* What the answer leaves out is said outside the fold (QA RD-6 D-1). */}
      {late && !icm && !seated && <p className="warn small">{late}: đang tính theo chip, chưa tính tiền thưởng. <button className="link small" onClick={() => update({ mode: 'icm' })}>Tính theo ICM</button></p>}
      {/* Uniform stacks: no bounty at all (B-61), which also rules out the comparison. */}
      {sp.bountyEvent && uniform && <p className="warn small">Chưa tính bounty. {PKO_SEATS_NOTE} {hasStacks && <button className="link small" onClick={() => update({ stackSource: 'settings' })}>Dùng stack từng ghế</button>}</p>}
      {sp.bountyEvent && !uniform && !units && sp.compare !== 'bounty' && <p className="warn small">Chưa tính bounty. <button className="link small" onClick={() => update({ pko: true })}>Tính bounty</button></p>}
      <More line={[sp.compare === 'none' ? names(c.mode, fgs, units !== undefined) : `đang ${compares.find(([x]) => x === sp.compare)![1].replace('So', 'so')}`, uniform ? 'mọi người cùng stack' : 'stack từng ghế'].join(', ')}>
        <div className="row" role="radiogroup" aria-label="Nguồn stack">
          <label><input type="radio" name="st-stack" checked={c.stackSource === 'uniform'} onChange={() => update({ stackSource: 'uniform' })} /> Mọi người cùng stack</label>
          <label title={hasStacks ? '' : 'Nhập stack từng ghế trong Thiết lập giải'}>
            <input type="radio" name="st-stack" disabled={!hasStacks} checked={c.stackSource === 'settings'} onChange={() => update({ stackSource: 'settings' })} />
            {' '}Stack từng ghế (thiết lập giải){!hasStacks && ' — chưa nhập'}
          </label>
          {!hasStacks && <button className="link small" onClick={() => { wantSeatStacks.current = true; openSettings('stacks'); }}>Nhập stack từng ghế</button>}
        </div>
        <div className="row">
          <label>Mô hình EV{' '}
            <select aria-label="Mô hình EV" value={sp.compare === 'fgs' ? 'icm' : c.mode} disabled={sp.compare === 'icm' || sp.compare === 'fgs'} onChange={(e) => update({ mode: e.target.value as StudyChoice['mode'] })}>
              <option value="chipEV">chipEV (chip)</option>
              <option value="icm" disabled={!!seated} title={seated || undefined}>ICM ($EV theo bảng thưởng)</option>
            </select>
          </label>
          {icm && <FgsSelect n={n} value={fgs} comparing={sp.compare === 'fgs'} onChange={(x) => update({ fgs: x })} />}
          {sp.bountyEvent && (
            <label title={uniform ? PKO_SEATS_TITLE : undefined}>
              <input type="checkbox" checked={sp.compare === 'bounty' || c.pko} disabled={uniform || sp.compare === 'bounty'} onChange={(e) => update({ pko: e.target.checked })} /> Tính bounty {settings.eventType === 'pko' ? 'PKO' : 'KO'}
            </label>
          )}
          {ratio && <span className="muted small st-bounty">{bountyRatioText(ratio, 'stack hiệu dụng')}</span>}
        </div>
        {icm && !seated && <p className="muted small">{fgsNote(n, fgs)}</p>}
        <div className="row" role="group" aria-label="So sánh">
          {compares.map(([x, l]) => (
            <button key={x} className={sp.compare === x ? 'active' : ''} aria-pressed={sp.compare === x} onClick={() => store.set({ compare: x })}
              disabled={(x === 'bounty' && !sp.bountyCompare) || ((x === 'icm' || x === 'fgs') && !!seated)}
              title={x === 'bounty' && !sp.bountyCompare ? BOUNTY_CMP_NOTE : (x === 'icm' || x === 'fgs') && seated ? seated : undefined}>{l}</button>
          ))}
        </div>
      </More>
    </>
  );
}

/** The EV model in words. */
const names = (mode: StudyChoice['mode'], fgs: number, bounty: boolean) => (mode === 'icm' ? (fgs ? 'theo ICM và FGS' : 'theo ICM') : 'theo chip (chipEV)') + (bounty ? ', có bounty' : '');

interface ResultsProps { solved: Solved; stale: boolean; filter: HandFilter }

const Results = memo(function Results({ solved, stale, filter }: ResultsProps) {
  const { reports, labels: names, compare, pool } = solved;
  const main = reports[0];
  // Nodes not reached at equilibrium: no strategy to study there (R-1 / P-2).
  const live = reports.map((r) => !r.rare);
  const diff = useMemo(() => (reports.length === 2 ? reportDiff(reports[0], reports[1]) : null), [reports]);
  const inFilter = useMemo(() => HAND_CLASSES.map((h) => matchesFilter(h, filter)), [filter]);
  const title = nodeTitle(main.labels, main.node);
  const anyLive = live.some(Boolean);
  return (
    <div className="panel study-results">
      {stale && <p className="warn small">Tình huống đã thay đổi — đang hiển thị lời giải trước.</p>}
      <h3 className="st-title">{title} — {titleStack(main.stacks, main.node, solved.perSeat)}{reports.length === 1 ? ` — ${names[0]}` : ''}</h3>
      {anyLive && (
        <div className="row lk-filter" role="group" aria-label="Lọc tay bài">
          {HAND_FILTERS.map(([f, l]) => (
            <button key={f} className={filter === f ? 'active' : ''} aria-pressed={filter === f} onClick={() => store.set({ filter: f })}>{l}</button>
          ))}
        </div>
      )}
      {anyLive && reports.length > 1 && <StudyLegend r={main} />}
      <div className={reports.length === 1 && anyLive ? 'grid-split' : undefined}>
      <div className={reports.length > 1 ? 'st-grids st-grids-3' : 'st-grids'}>
        {reports.map((r, i) => (
          <div key={i}>
            {reports.length > 1 && <h3 className="st-sub">{names[i]}</h3>}
            {r.rare ? <RareNode r={r} /> : <>
              <StudyGrid r={r} inFilter={inFilter} name={names[i]} />
              <Summary r={r} />
            </>}
          </div>
        ))}
        {diff && (
          <div>
            <h3 className="st-sub">Khác biệt ({names[1]} so với {names[0]})</h3>
            <p className="small st-summary">
              {names[0]} {diff.pctA.toFixed(1)}% → {names[1]} {diff.pctB.toFixed(1)}%. Đổi hành động: <b>{diff.onlyA.length + diff.onlyB.length}</b> tay
              {' '}({diff.onlyA.length} chỉ {actionWord(main)} ở {names[0]}, {diff.onlyB.length} chỉ ở {names[1]}).
            </p>
            <DiffGrid diff={diff} a={reports[0].shown} b={reports[1].shown} inFilter={inFilter} label={`Khác biệt: ${names[1]} so với ${names[0]}`} />
            <ActionLegend items={[
              { label: `${names[1]} ${actionWord(main)} nhiều hơn`, color: diverging(true, 1) },
              { label: `${names[1]} ${actionWord(main)} ít hơn`, color: diverging(false, 1) },
              { label: 'không đổi', color: 'var(--cell)' },
              { label: 'đổi hành động chính', className: 'st-changed-swatch' },
            ]} />
          </div>
        )}
      </div>
      {anyLive && (
        <div className="grid-side">
          {reports.length === 1 && <StudyLegend r={main} />}
          <HandDetail reports={reports.filter((r) => !r.rare)} names={names.filter((_, i) => live[i])} pool={pool} />
          {reports.length === 1 && <Borderline r={main} name="" filter={filter} pool={pool} />}
        </div>
      )}
      </div>
      {compare === 'icm' && <IcmExplain a={reports[0]} b={reports[1]} name={names[1]} />}
      {compare === 'fgs' && diff && <FgsExplain a={reports[0]} b={reports[1]} changed={diff.onlyA.length + diff.onlyB.length} />}
      {compare === 'bounty' && <BountyExplain r={reports[0]} bountyBb={solved.bountyBb} />}
      {reports.length > 1 && (
        <div className="two-col">
          {reports.map((r, i) => !r.rare && <Borderline key={i} r={r} name={names[i]} filter={filter} pool={pool} />)}
        </div>
      )}
      {reports.length === 1 && <Villain r={main} />}
      <p className="small muted">
        {main.converged ? 'Đã hội tụ' : 'CHƯA hội tụ (dừng ở giới hạn vòng lặp)'}: <Term id="exploitability">exploitability</Term> {main.exploitability.toFixed(4)} {main.mode === 'icm' ? <Term id="bb-equiv">bb tương đương</Term> : 'bb'}
        {' '}ở vị trí mở {main.labels[main.node.opener]}{main.many && ' (của lời giải một người call; EV ở trên là ước lượng từ các ván chia thử)'}; {reports.map((r) => `${Math.round(r.ms)} ms${r.cached ? ' (cache)' : ''}`).join(' + ')}.
      </p>
    </div>
  );
});

/** A call node the equilibrium (almost) never reaches: the solver's strategy there is untrained (R-1 / P-2). */
function RareNode({ r }: { r: Report }) {
  const opener = r.labels[r.node.opener];
  const p = r.nodeReach * 100;
  return (
    <div className="small st-rare" role="note">
      <p><b>{r.nodeReach > 0 ? 'Tình huống rất hiếm ở cân bằng' : 'Tình huống không thể xảy ra ở cân bằng'}</b>
        {r.nodeReach > 0 ? ` (khi được fold tới ${opener}: xác suất ${opener} shove và mọi người giữa fold ≈ ${p < 0.001 ? '< 0.001' : p.toFixed(3)}%, dưới ${RARE_NODE * 100}%)` : ` (${opener} không bao giờ shove, hoặc một người giữa luôn / bắt buộc call)`}.</p>
      <p>Solver gần như không bao giờ tới đây nên chiến lược của {r.labels[r.node.hero]} ở tình huống này không có ý nghĩa thực tế — không hiển thị bảng range. Hãy chọn người shove khác, hero khác hoặc đổi stack.</p>
    </div>
  );
}

function Summary({ r }: { r: Report }) {
  const s = useMemo(() => rangeSummary(r), [r]);
  const b = useMemo(() => evBandCounts(r), [r]);
  return (
    <p className="small st-summary">
      {r.forced ? <b>Bắt buộc call (blind đã đủ cho stack hiệu dụng)</b> : <>
        <b>{s.pct.toFixed(1)}%</b> tay {actionWord(r)} ({s.combos.toFixed(1)}/1326 combo) · {b.play} tay {actionWord(r)}, {b.tie} ≈ hoà EV (hỗn hợp), {b.fold} fold
        {' '}· EV so với luôn fold: {s.evVsFold >= 0 ? '+' : ''}{s.evVsFold.toFixed(3)}bb/ván{r.mode === 'icm' ? ' (bb tương đương)' : ''}
      </>}
      {Number.isFinite(r.breakEven) && <> · equity cần để call ≈ <b>{pct(r.breakEven, 1)}</b></>}
      {' '}· P(tới tình huống này) {pct(r.reach, 1)}
    </p>
  );
}

/** A 13×13 Study grid; the focused hand (hover / keyboard / click) is outlined. */
function Grid({ cells, inFilter, className, label }: { cells: HandCell[]; inFilter: boolean[]; className: string; label: string }) {
  return <HandGrid label={label} cells={cells} inFilter={inFilter} className={className} hl={useFocused()} selected={useSelected()} onHover={setHover} onSelect={select} />;
}

/** Hand label and the small second line of a Study cell. */
const cellText = (label: string, sub: string) => <>
  <span className="st-hand on-fill-label">{label}</span>
  {sub && <span className="st-freq on-fill-label">{sub}</span>}
</>;

function StudyLegend({ r }: { r: Report }) {
  const color = actionColor(r);
  return (
    <ActionLegend items={[
      { label: r.node.action === 'open' ? 'Shove' : 'Call', color },
      { label: 'Fold', color: FOLD_COLOR },
      { label: `≈ hoà EV (|EV ${actionWord(r)} − EV fold| < ${EV_TIE_BB}bb, số = % ${actionWord(r)} ${r.many ? 'ước lượng' : 'của solver'})`, color, className: 'st-tie' },
    ]} />
  );
}

function StudyGrid({ r, inFilter, name }: { r: Report; inFilter: boolean[]; name: string }) {
  const cells = useMemo(() => {
    const color = actionColor(r);
    return HAND_CLASSES.map(({ index: h, label }): HandCell => {
      const tie = r.band[h] === 'tie';
      return {
        className: 'st-cell' + (tie ? ' st-tie' : ''), style: { backgroundColor: r.band[h] === 'fold' ? FOLD_COLOR : color },
        content: cellText(label, tie ? String(Math.round(r.freq[h] * 100)) : ''),
        aria: `${label}: ${actionWord(r)} ${freqText(r.shown[h])}${tie ? ', ≈ hoà EV' : ''}`,
      };
    });
  }, [r]);
  return <Grid cells={cells} inFilter={inFilter} className="st-grid" label={`${nodeTitle(r.labels, r.node)} (${name})`} />;
}

function DiffGrid({ diff, a, b, inFilter, label }: { diff: StrategyDiff; a: number[]; b: number[]; inFilter: boolean[]; label: string }) {
  const cells = useMemo(() => HAND_CLASSES.map(({ index: h, label: hand }): HandCell => {
    const d = diff.delta[h];
    const changed = plays(a[h]) !== plays(b[h]);
    return {
      className: 'st-cell' + (changed ? ' st-changed' : ''), style: { backgroundColor: Math.abs(d) < 0.005 ? 'var(--cell)' : diverging(d > 0, 0.35 + 0.65 * Math.abs(d)) },
      content: cellText(hand, Math.abs(d) >= 0.005 ? signed(d * 100, 0) : ''),
      aria: `${hand}: ${d >= 0 ? '+' : '−'}${Math.round(Math.abs(d) * 100)}%${changed ? ', đổi hành động' : ''}`,
    };
  }), [diff, a, b]);
  return <Grid cells={cells} inFilter={inFilter} className="st-grid st-diff" label={label} />;
}

function HandDetail({ reports, names, pool }: { reports: StudySolution; names: string[]; pool: number }) {
  const h = useFocused();
  if (h < 0) return <p className="small st-detail"><GridHint /></p>;
  const hand = HAND_CLASSES[h];
  const r0 = reports[0];
  const act = actionWord(r0);
  return (
    <div className="st-detail" aria-live="polite">
      <div className="scroll-x">
        <table className="icm-table st-table">
          <thead>
            <tr>
              <th>{hand.label} ({hand.combos.length} combo)</th>
              <th className="numc">{act} %</th><th className="numc">EV {act}</th><th className="numc">EV fold</th>
              <th className="numc">EV {act} − fold</th><th className="numc">Equity{r0.node.action === 'open' ? ' khi bị call' : ` vs range ${r0.labels[r0.node.opener]}`}</th>
              {r0.pCalled && <th className="numc">P(bị call)</th>}
            </tr>
          </thead>
          <tbody>
            {reports.map((r, i) => (
              <tr key={i}>
                <td>{names[i]}</td>
                <td className="numc">{r.forced ? 'bắt buộc' : `${freqText(r.shown[h])}${r.band[h] === 'tie' ? ' (≈ hoà EV)' : ''}`}</td>
                <td className="numc">{formatEv(r, r.evAction[h], pool)}</td>
                <td className="numc">{formatEv(r, r.evFold[h], pool)}</td>
                <td className={'numc' + (r.diffBb[h] > 0 ? ' ok' : r.diffBb[h] < 0 ? ' error' : '')}>{formatDiff(r, r.diffBb[h], pool)}</td>
                <td className="numc">{Number.isFinite(r.equity[h]) ? pct(r.equity[h], 1) : '—'}</td>
                {r.pCalled && <td className="numc">{pct(r.pCalled[h], 1)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Borderline({ r, name, filter, pool }: { r: Report; name: string; filter: HandFilter; pool: number }) {
  const list = useMemo(() => borderline(r, BORDERLINE, filter, BORDERLINE_BB), [r, filter]);
  if (r.forced) return null;
  return (
    <div className="st-borderline">
      <h3>Tay sát ngưỡng{name && ` — ${name}`}</h3>
      <p className="muted small">
        Các tay có |EV {actionWord(r)} − EV fold| nhỏ nhất, tối đa {BORDERLINE_BB}bb{r.mode === 'icm' ? ' (bb tương đương)' : ''} (quyết định khó nhất, sai ít tốn EV nhất){filter !== 'all' ? ', trong bộ lọc' : ''}.
      </p>
      {list.length === 0 ? <p className="small st-none">Không có tay nào sát ngưỡng: mọi tay{filter !== 'all' ? ' trong bộ lọc' : ''} đều cách ngưỡng hơn {BORDERLINE_BB}bb.</p> : (
        <div className="scroll-x"><table className="icm-table st-table">
          <thead><tr><th>Tay</th><th className="numc">{actionWord(r)} %</th><th className="numc">EV {actionWord(r)} − fold</th></tr></thead>
          <tbody>
            {list.map((h) => (
              <tr key={h}>
                <td><button className="link" onClick={() => select(h)}>{HAND_CLASSES[h].label}</button></td>
                <td className="numc">{freqText(r.shown[h])}</td>
                <td className="numc">{formatDiff(r, r.diffBb[h], pool)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

/** A range weighted by the folds in between: the rest of a cell is not only the opener's fold (QA UX-2 P-1). */
const BETWEEN_FOLD = ['Shove và tới lượt hero (độ rộng = xác suất)', 'Không tới tình huống này'] as const;

/** Opponent ranges: open node: every responder's call range (P-6); call node: the opener's range at this node (after the folds). */
const Villain = memo(function Villain({ r }: { r: Report }) {
  const [pick, setPick] = useState(-1);
  const [open, setOpen] = useState(false);
  const isOpen = r.node.action === 'open';
  const resp = isOpen ? (r.responders.find((x) => x.pos === pick) ?? r.responders[r.responders.length - 1]) : undefined;
  const range = resp ? resp.range : r.villainRange ?? [];
  const who = r.labels[resp ? resp.pos : r.villain ?? r.node.opener];
  const between = isOpen ? (resp && resp.pos > r.node.hero + 1 ? ', những người giữa đã fold' : '') : r.node.hero > r.node.opener + 1 ? ' và những người giữa fold' : '';
  const what = isOpen ? `${who} call vs ${r.labels[r.node.hero]} shove${between}` : `${who} shove khi được fold tới${between}`;
  const p = useMemo(() => rangePercent(range), [range]);
  return (
    // The grid is rendered only while open; a click on the summary opens it at once (toggle events come a task later).
    <details className="st-villain" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="small" onClick={(e) => setOpen(!(e.currentTarget.parentElement as HTMLDetailsElement).open)}>Range đối thủ: {what} — {p.toFixed(1)}%</summary>
      {isOpen && r.responders.length > 1 && (
        <label className="small">Người call{' '}
          <select aria-label="Người call" value={resp?.pos} onChange={(e) => setPick(+e.target.value)}>
            {r.responders.map((x) => <option key={x.pos} value={x.pos}>{r.labels[x.pos]}</option>)}
          </select>
        </label>
      )}
      {!isOpen && between && <p className="muted small">Trọng số mỗi tay = xác suất {who} shove tay đó và mọi người giữa fold.</p>}
      {open && <RangeGrid range={range} label={`Range đối thủ: ${what}`} action={isOpen ? 'call' : 'shove'}
        meaning={!isOpen && between ? BETWEEN_FOLD : undefined} />}
    </details>
  );
});

function FgsExplain({ a, b, changed }: { a: Report; b: Report; changed: number }) {
  // How much the next hands move the decision itself: mean change of EV(action) − EV(fold) over every hand dealt.
  const d = HAND_CLASSES.reduce((s, h, i) => s + (h.combos.length / 1326) * (b.diffBb[i] - a.diffBb[i]), 0);
  const act = actionWord(b);
  const hero = b.labels[b.node.hero];
  // Played out with many callers (manyCallers.ts): plain ICM after the hand, so the difference is not what the next hands are worth.
  if (a.many || b.many) return (
    <div className="st-explain">
      <h3>Vì sao FGS khác ICM</h3>
      <p className="small">Ở stack này app chia thử từng ván với nhiều người có thể cùng call, và cách tính đó chưa cộng FGS. Vì vậy chênh lệch ở trên không cho biết các ván sau đáng giá bao nhiêu.</p>
    </div>
  );
  return (
    <div className="st-explain">
      <h3>Vì sao FGS khác ICM</h3>
      {!a.rare && !b.rare && Number.isFinite(d) && (
        <p className="small">
          {Math.abs(d) < 0.01
            ? <>Các ván sau gần như không làm đổi so sánh giữa {act} và fold của {hero}.</>
            : <>Tính cả ván sau, {act} của {hero} {d > 0 ? 'được lợi' : 'thiệt'} thêm trung bình <b>{Math.abs(d).toFixed(2)}bb</b> (bb tương đương) so với fold.</>}
          {' '}{changed === 0 ? 'Không tay nào đổi hành động: mức này quá nhỏ để đổi quyết định.' : `${changed} tay đổi hành động.`}
        </p>
      )}
      <p className="small muted">
        FGS khác ICM nhiều nhất khi stack rất ngắn (khoảng 2–5bb) và sắp tới lượt big blind: fold xong vẫn phải trả blind, nên shove sớm có lợi hơn. Ghế vừa qua blind được xem người khác trả trước, nên có thể chờ.
      </p>
    </div>
  );
}

function IcmExplain({ a, b, name }: { a: Report; b: Report; name: string }) {
  // Primary lesson (P-3): the equity this call needs, chipEV vs ICM (pot odds with dead money vs $ values).
  const be = !a.rare && !b.rare && Number.isFinite(a.breakEven) && Number.isFinite(b.breakEven);
  const r = b;
  return (
    <div className="st-explain">
      <h3>Vì sao ICM khác chipEV</h3>
      {be && (
        <p className="small">
          Equity cần để {r.labels[r.node.hero]} call vs range {r.labels[r.node.opener]}: chipEV <b>{pct(a.breakEven, 1)}</b> → {name} <b>{pct(b.breakEven, 1)}</b>
          {' '}({b.breakEven >= a.breakEven ? '+' : '−'}{(Math.abs(b.breakEven - a.breakEven) * 100).toFixed(1)} điểm %). So sánh với equity của từng tay trong bảng chi tiết.
        </p>
      )}
      {Number.isFinite(r.heroChipValue) && r.heroChipValue > 0 && (
        <p className="small muted">
          Giá trị một chip của {r.labels[r.node.hero]} ≈ {(r.heroChipValue / r.chipValue).toFixed(2)}× chip trung bình ở bàn: “≈ bb chip hero” = chênh lệch $EV quy ra chip của chính hero.
        </p>
      )}
      {r.bf.length > 0 && (
        <table className="icm-table st-table">
          <thead><tr><th>All-in</th><th className="numc"><Term id="bubble-factor">Bubble factor</Term></th><th className="numc"><Term id="risk-premium">Risk premium</Term></th></tr></thead>
          <tbody>
            {r.bf.map((x) => (
              <tr key={x.vs}>
                <td>{r.labels[r.node.hero]} vs {r.labels[x.vs]}</td>
                <td className="numc">{fmtBf(x.bf)}</td>
                <td className="numc">{Number.isFinite(x.rp) ? `+${pct(x.rp, 1)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="small muted">
        Thông tin phụ. Bubble factor = $EV mất khi thua all-in ÷ $EV được khi thắng (stack trước ván, all-in cho stack nhỏ hơn, không tính blind / ante).
        Risk premium là phần equity cần thêm so với 50% <i>khi không có tiền chết</i> — với blind / ante trong pot, con số thực tế là “equity cần để call” ở trên.
        Vì vậy range call theo ICM thường chặt hơn; range shove có thể rộng hơn ở vị trí cuối vì người call chặt lại, hoặc chặt hơn khi bị cover bởi stack lớn.
      </p>
    </div>
  );
}

function BountyExplain({ r, bountyBb }: { r: Report; bountyBb: number | null }) {
  return (
    <div className="st-explain">
      <h3>Ảnh hưởng của bounty</h3>
      <p className="small muted">
        {bountyBb !== null && <>Một bounty khởi điểm ≈ <b>{fmtBb(bountyBb)}bb</b> (chỉ phần tiền nhận ngay). </>}
        Bounty chỉ được nhận khi người thắng <b>cover</b> người thua (loại được họ): khi đó call / shove rộng hơn vì có thêm “tiền chết”.
        Người bị cover không nhận bounty, nhưng đối thủ call họ rộng hơn, nên họ shove chặt hơn một chút.
        {r.stacks.every((s) => s === r.stacks[0]) && ' Mọi người cùng stack: ai cũng cover nhau — hiệu ứng bounty bị phóng đại; nên nhập stack từng ghế.'}
        {' '}Giả định: ghế chưa nhập bounty mang bounty trung bình của giai đoạn (ước lượng theo số người còn lại).
      </p>
    </div>
  );
}
