// Study view (B-5): one short-stack push/fold spot of the tournament settings, studied hand by hand — strategy grid,
// EV of each action, equity, range summary, filters, borderline hands; chipEV vs ICM and with vs without bounty side by
// side. Solved in the worker (all nodes of the game at once, cached there); the node maths is in lib/study.ts.
import { Dispatch, memo, SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import { RangeGrid } from './RangeGrid';
import { useTournamentSettings } from './TournamentSettings';
import { moduleStore } from './moduleStore';
import { computeLatest } from '../lib/compute';
import { HAND_CLASSES } from '../lib/hands';
import { bountyBb, effectiveChoice, gameKey, hasSeatStacks, positionLabels } from '../lib/pushfoldMulti';
import {
  borderline, BORDERLINE_BB, bountyCompareAvailable, EV_TIE_BB, evBand, evBandCounts, formatDiff, formatEv, HAND_FILTERS, HandFilter,
  matchesFilter, plays, poolInBuyIns, rangeSummary, RARE_NODE, settingsHero, strategyDiff, StudyChoice, StudyCompare, studyGames, StudyNode,
  StudyReport,
} from '../lib/study';
import { anteLabel, EVENT_LABELS, STAGE_LABELS, tableLabel } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { StudySolution } from '../lib/worker';

const MAX_UNIFORM = 20;
const BOUNTY_CMP_NOTE = 'So sánh có ↔ không bounty cần stack từng ghế (Thiết lập giải): khi mọi người cùng stack, ai cũng cover nhau nên hiệu ứng bounty bị phóng đại.';
const FOLD_COLOR = '#2b3642';
const BORDERLINE = 12;

type Report = StudySolution[number];
interface Solved { key: string; reports: StudySolution; labels: string[]; compare: StudyCompare; pool: number; bountyBb: number | null }

// Module-level: kept while the tab is unmounted; a running solve still lands here.
const store = moduleStore({
  choice: { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: null, openerFromBb: 2 } as StudyChoice,
  compare: 'none' as StudyCompare,
  filter: 'all' as HandFilter,
  selected: -1,
  solved: null as Solved | null,
  progress: null as [number, number] | null,
  err: '',
  /**
   * Key of the latest request (busy) and the controller shared by the requests in flight / queued since the last idle
   * moment: Huỷ aborts them all in the worker. A spot change does NOT abort (that would restart the worker and drop its
   * caches, QA B-5 F-2/F-3): computeLatest queues the new spot behind the running solve, whose result is cached.
   */
  running: null as { key: string; ctl: AbortController } | null,
  /** A cancelled request is not started again automatically (until the spot changes). */
  cancelledKey: '',
});
type State = ReturnType<typeof store.get>;
const done = (patch: Partial<State> = {}) => store.set({ running: null, progress: null, ...patch });
/** Pending automatic solve (debounced for the stack slider); a manual Solve clears it (QA B-5 R-3). */
let autoTimer: ReturnType<typeof setTimeout> | undefined;

const fmtBb = (x: number) => String(Number(x.toFixed(2)));
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const freqText = (f: number) => `${Math.round(f * 100)}%`;
const actionWord = (r: Pick<StudyReport, 'node'>) => (r.node.action === 'open' ? 'shove' : 'call');
const actionColor = (r: Pick<StudyReport, 'node'>) => (r.node.action === 'open' ? 'var(--raise)' : 'var(--call)');

/** Title of a node: "BTN shove khi được fold tới" / "BB call vs SB shove". */
export function nodeTitle(labels: string[], node: StudyNode): string {
  return node.action === 'open'
    ? `${labels[node.hero]} shove khi được fold tới`
    : `${labels[node.hero]} call vs ${labels[node.opener]} shove${node.hero > node.opener + 1 ? ' (người giữa đã fold)' : ''}`;
}

export function StudyTab() {
  const settings = useTournamentSettings();
  const { choice, compare, filter, selected, solved, progress, err, running, cancelledKey } = store.use();
  const hasStacks = hasSeatStacks(settings);
  // What is actually solved (per-seat stacks chosen but removed from the settings → uniform, no bounty): the controls
  // show and edit this (QA B-5 T-1).
  const eff = effectiveChoice(settings, choice);
  // With ↔ without bounty only with per-seat stacks (uniform stacks: everyone covers everyone, B-3 P-2 / B-5 R-6).
  const bountyCmp = bountyCompareAvailable(settings, choice);
  const cmp: StudyCompare = compare === 'bounty' && !bountyCmp ? 'none' : compare;
  const sp = useMemo(() => studyGames(settings, choice, cmp), [settings, choice, cmp]);
  const key = useMemo(() => JSON.stringify([sp.games.map((g) => gameKey(g.game)), sp.node]), [sp]);
  const first = sp.games[0];
  const n = first.game.stacks.length;
  const labels = positionLabels(n);
  const { node } = sp;
  const update = (c: Partial<StudyChoice>) => store.set({ choice: { ...choice, ...eff, ...c } });
  const bountyValue = sp.bountyEvent ? bountyBb(settings) : null;
  // The bounty comparison falls back to a single solve when the event has no bounty (studyGames).
  const shownCompare: StudyCompare = cmp === 'bounty' && !sp.bountyEvent ? 'none' : cmp;

  const solve = () => {
    clearTimeout(autoTimer);
    const st = store.get();
    if (sp.errors.length || st.running?.key === key) return;
    const ctl = st.running?.ctl ?? new AbortController();
    const meta = { key, labels: sp.labels, compare: shownCompare, pool: poolInBuyIns(settings), bountyBb: bountyValue };
    store.set({ running: { key, ctl }, err: '', progress: null, cancelledKey: '' });
    computeLatest<StudySolution>('study', { kind: 'study', games: sp.games.map((g) => g.game), node }, ({ result, error }) => {
      done(error !== undefined ? { err: workerErrorMessage(error) } : { solved: { ...meta, reports: result } });
    }, { onProgress: (d, t) => store.set({ progress: [d, t] }), signal: ctl.signal });
  };
  const abort = () => {
    running?.ctl.abort();
    done({ cancelledKey: key });
  };

  // Study browser: the spot is solved as soon as it changes (debounced only for the stack slider, F-4). Results come from
  // the worker cache when the game was solved before (another node of it, or a previous visit).
  const lastBb = useRef(choice.uniformBb);
  useEffect(() => {
    const slider = lastBb.current !== choice.uniformBb;
    lastBb.current = choice.uniformBb;
    const st = store.get();
    if (sp.errors.length || st.solved?.key === key || st.running?.key === key || st.cancelledKey === key) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(solve, slider ? 200 : 0);
    return () => clearTimeout(autoTimer);
  }, [key, sp.errors.length, cancelledKey]);

  const heroOptions = node.action === 'open' ? labels.slice(0, n - 1) : labels.slice(1);
  const heroOffset = node.action === 'open' ? 0 : 1;
  const openerOptions = labels.slice(0, node.hero);
  const stacks = first.game.stacks;
  // Effective stack: call node = min(hero, opener); open node = min(hero, the biggest stack behind) (R-4).
  const effStack = Math.min(stacks[node.hero], node.action === 'call' ? stacks[node.opener] : Math.max(...stacks.slice(node.hero + 1)));
  // "Theo thiết lập": which position the settings' hero seat is and which one is solved (clamped to the node, R-5).
  const seatPos = first.seats.indexOf(settings.heroSeat);
  const settingsPos = settingsHero(settings, first);
  const settingsText = seatPos < 0
    ? `ghế ${settings.heroSeat} không ở bàn → ${labels[choice.heroFromBb === null ? node.hero : settingsPos]}`
    : `ghế ${settings.heroSeat}: ${labels[seatPos]}${choice.heroFromBb === null && node.hero !== seatPos ? ` → ${labels[node.hero]}` : ''}`;
  const deep = eff.stackSource === 'settings' && stacks.some((x) => x > MAX_UNIFORM);

  return (
    <div>
      <div className="panel study-spot">
        <h2>Study — push/fold ≤ 20bb</h2>
        <p className="muted small">
          Chọn một tình huống, xem chiến lược Nash push/fold theo từng tay bài: tần suất, EV của mỗi hành động, equity, range.
          Theo thiết lập giải: {tableLabel(n)}, {anteLabel(settings.ante)}, {EVENT_LABELS[settings.eventType]}, {STAGE_LABELS[settings.stage]},
          {' '}{settings.fieldSize.toLocaleString('vi-VN')} người (còn {settings.playersLeft.toLocaleString('vi-VN')}).
          Đổi các mục này trong Thiết lập giải.
        </p>
        <div className="row" role="radiogroup" aria-label="Tình huống">
          <label><input type="radio" name="st-action" checked={choice.action === 'open'} onChange={() => update({ action: 'open' })} /> Open shove (được fold tới)</label>
          <label><input type="radio" name="st-action" checked={choice.action === 'call'} onChange={() => update({ action: 'call' })} /> Facing shove (call / fold)</label>
        </div>
        <div className="row">
          <label>Hero{' '}
            <select aria-label="Vị trí hero" value={choice.heroFromBb === null ? 'settings' : String(n - 1 - node.hero)}
              onChange={(e) => update({ heroFromBb: e.target.value === 'settings' ? null : +e.target.value })}>
              <option value="settings">Theo thiết lập ({settingsText})</option>
              {heroOptions.map((l, i) => <option key={l} value={n - 1 - (i + heroOffset)}>{l}</option>)}
            </select>
          </label>
          {node.action === 'call' && (
            <label>vs shove từ{' '}
              <select aria-label="Người shove" value={n - 1 - node.opener} onChange={(e) => update({ openerFromBb: +e.target.value })}>
                {openerOptions.map((l, p) => <option key={l} value={n - 1 - p}>{l}</option>)}
              </select>
            </label>
          )}
          <span className="muted small">→ <b>{nodeTitle(labels, node)}</b>, stack hiệu dụng {fmtBb(effStack)}bb</span>
        </div>
        <div className="row" role="radiogroup" aria-label="Nguồn stack">
          <label><input type="radio" name="st-stack" checked={eff.stackSource === 'uniform'} onChange={() => update({ stackSource: 'uniform', pko: false })} /> Mọi người cùng stack</label>
          <label title={hasStacks ? '' : 'Nhập stack từng ghế trong Thiết lập giải'}>
            <input type="radio" name="st-stack" disabled={!hasStacks} checked={eff.stackSource === 'settings'} onChange={() => update({ stackSource: 'settings', pko: true })} />
            {' '}Stack từng ghế (thiết lập giải){!hasStacks && ' — chưa nhập'}
          </label>
        </div>
        {deep && <p className="warn small">Có stack trên {MAX_UNIFORM}bb: mô hình push/fold (chỉ all-in hoặc fold) kém chính xác khi sâu hơn {MAX_UNIFORM}bb — kết quả chỉ để tham khảo.</p>}
        {eff.stackSource === 'uniform' && (
          <div className="row">
            <label htmlFor="st-uniform">Stack mỗi người: <b>{choice.uniformBb} bb</b></label>
            <input id="st-uniform" type="range" min={1} max={MAX_UNIFORM} step={0.5} value={choice.uniformBb} onChange={(e) => update({ uniformBb: +e.target.value })} />
          </div>
        )}
        <div className="row">
          <label>Mô hình EV{' '}
            <select aria-label="Mô hình EV" value={choice.mode} disabled={compare === 'icm'} onChange={(e) => update({ mode: e.target.value as StudyChoice['mode'] })}>
              <option value="chipEV">chipEV (chip)</option>
              <option value="icm">ICM ($EV theo bảng thưởng)</option>
            </select>
          </label>
          {sp.bountyEvent && (
            <label><input type="checkbox" checked={shownCompare === 'bounty' || eff.pko} disabled={shownCompare === 'bounty'} onChange={(e) => update({ pko: e.target.checked })} /> Tính bounty {settings.eventType === 'pko' ? 'PKO' : 'KO'}</label>
          )}
        </div>
        <div className="row" role="group" aria-label="So sánh">
          {([['none', 'Một lời giải'], ['icm', 'So sánh chipEV ↔ ICM'], ...(sp.bountyEvent ? [['bounty', 'So sánh có ↔ không bounty']] : [])] as [StudyCompare, string][]).map(([c, l]) => (
            <button key={c} className={shownCompare === c ? 'active' : ''} aria-pressed={shownCompare === c} onClick={() => store.set({ compare: c })}
              disabled={c === 'bounty' && !bountyCmp} title={c === 'bounty' && !bountyCmp ? BOUNTY_CMP_NOTE : undefined}>{l}</button>
          ))}
        </div>
        {sp.bountyEvent && !bountyCmp && <p className="muted small">{BOUNTY_CMP_NOTE}</p>}
        <div className="row">
          {running ? (
            <>
              <span className="muted small" role="status">Đang giải… {progress ? `bước ${progress[0]}/${progress[1]}` : ''}</span>
              <button onClick={abort}>Huỷ</button>
            </>
          ) : (solved?.key !== key || cancelledKey === key) && !sp.errors.length && <button className="primary" onClick={solve}>Solve</button>}
        </div>
        {sp.errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {err && <p className="error">{err}</p>}
      </div>
      {solved && <Results solved={solved} stale={solved.key !== key} filter={filter} selected={selected} />}
      <div className="panel">
        <h3>Giả định (xấp xỉ, không phải solver đầy đủ)</h3>
        <ul className="muted small">
          <li>Mô hình push/fold: chỉ all-in hoặc fold, tối đa một người call (như tab Push/Fold). Hợp lý khi stack ≤ 20bb; sâu hơn thì min-raise / limp tốt hơn.</li>
          <li>EV: chipEV = stack sau ván (hiển thị lời / lỗ so với stack trước ván, bb). ICM = $EV Malmuth–Harville, % prize pool và số buy-in (giải PKO: phần prize pool không gồm bounty); chênh lệch EV còn quy ra “≈ bb”: theo giá trị chip trung bình ở bàn (chip TB bàn) và theo giá trị biên của chip hero (chip hero — với stack lớn, mỗi chip của hero thường đáng ít hơn chip trung bình).</li>
          <li>Lời giải đạt exploitability ≤ 0.0002bb mỗi vị trí mở (chặt như bảng Nash). Ô có |EV − EV fold| &lt; {EV_TIE_BB}bb được tô sọc “≈ hoà EV”: hai hành động gần như bằng EV, tần suất hỗn hợp ở đó không có ý nghĩa thực tế; các ô khác hiển thị hành động thuần theo dấu của chênh lệch EV.</li>
          {sp.bountyEvent && <li>Bounty: mỗi ghế mặc định 1× bounty khởi điểm (trừ khi nhập bounty từng ghế trong Thiết lập giải). Ở giữa / cuối giải bounty trung bình thường lớn hơn (≈ số người đăng ký / số người còn lại × phần tích luỹ), nên hiệu ứng bounty ở đây có thể bị đánh giá thấp.</li>}
          <li>Equity: all-in equity từ ma trận 169×169 (có card removal giữa hai người, hoà tính một nửa). Khi open shove: equity khi bị call, theo xác suất từng người phía sau call.</li>
          <li>Range summary tính theo số combo; “EV so với fold” là trung bình trên mọi tay được chia (không tính card removal với người khác).</li>
        </ul>
      </div>
    </div>
  );
}

interface ResultsProps { solved: Solved; stale: boolean; filter: HandFilter; selected: number }

const Results = memo(function Results({ solved, stale, filter, selected }: ResultsProps) {
  const [hover, setHover] = useState(-1);
  const { reports, labels: names, compare, pool } = solved;
  const main = reports[0];
  const shown = hover >= 0 ? hover : selected;
  // Nodes not reached at equilibrium: no strategy to study there (R-1 / P-2).
  const live = reports.map((r) => !r.rare);
  // Compared as shown (P-1): pure action outside the EV-tie band, so solver noise on clear hands is not a "change".
  const diff = useMemo(() => {
    if (reports.length < 2 || reports.some((r) => r.rare)) return null;
    const [a, b] = reports.map((r) => HAND_CLASSES.map(({ index: h }) => shownFreq(r, h)));
    return { ...strategyDiff(a, b), a, b };
  }, [reports]);
  const inFilter = useMemo(() => HAND_CLASSES.map((h) => matchesFilter(h, filter)), [filter]);
  const title = nodeTitle(main.labels, main.node);
  const anyLive = live.some(Boolean);
  return (
    <div className="panel study-results">
      {stale && <p className="warn small">Tình huống đã thay đổi — đang hiển thị lời giải trước.</p>}
      <h3 className="st-title">{title} — {fmtBb(main.stacks[main.node.hero])}bb{reports.length === 1 ? ` — ${names[0]}` : ''}</h3>
      {anyLive && (
        <div className="row" role="group" aria-label="Lọc tay bài">
          {HAND_FILTERS.map(([f, l]) => (
            <button key={f} className={filter === f ? 'active' : ''} aria-pressed={filter === f} onClick={() => store.set({ filter: f })}>{l}</button>
          ))}
        </div>
      )}
      <div className={reports.length > 1 ? 'st-grids st-grids-3' : 'st-grids'}>
        {reports.map((r, i) => (
          <div key={i}>
            {reports.length > 1 && <h3 className="st-sub">{names[i]}</h3>}
            {r.rare ? <RareNode r={r} /> : <>
              <Summary r={r} />
              <StudyGrid r={r} inFilter={inFilter} shown={shown} setHover={setHover} />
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
            <DiffGrid delta={diff.delta} a={diff.a} b={diff.b} inFilter={inFilter} shown={shown} setHover={setHover} />
            <p className="small muted st-legend">
              <span className="nc-swatch" style={{ backgroundColor: 'rgba(63,182,139,.9)' }} /> {names[1]} {actionWord(main)} nhiều hơn{' '}
              <span className="nc-swatch" style={{ backgroundColor: 'rgba(229,72,77,.9)' }} /> {names[1]} {actionWord(main)} ít hơn · viền: đổi hành động chính
            </p>
          </div>
        )}
      </div>
      {anyLive && <>
        <p className="small muted st-legend">
          <span className="nc-swatch" style={{ background: actionColor(main) }} /> {actionWord(main)}{' '}
          <span className="nc-swatch" style={{ background: FOLD_COLOR }} /> fold{' '}
          <span className="nc-swatch" style={{ background: tieBg(actionColor(main)) }} /> ≈ hoà EV (|EV {actionWord(main)} − EV fold| &lt; {EV_TIE_BB}bb, số = % {actionWord(main)} của solver)
          {' '}· rê chuột / chạm để xem chi tiết
        </p>
        <HandDetail reports={reports.filter((r) => !r.rare)} names={names.filter((_, i) => live[i])} h={shown} pool={pool} />
      </>}
      {compare === 'icm' && <IcmExplain a={reports[0]} b={reports[1]} />}
      {compare === 'bounty' && <BountyExplain r={reports[0]} bountyBb={solved.bountyBb} />}
      <div className={reports.length > 1 ? 'two-col' : ''}>
        {reports.map((r, i) => !r.rare && <Borderline key={i} r={r} name={reports.length > 1 ? names[i] : ''} filter={filter} pool={pool} />)}
      </div>
      {reports.length === 1 && <Villain r={main} />}
      <p className="small muted">
        {main.converged ? 'Đã hội tụ' : 'CHƯA hội tụ (dừng ở giới hạn vòng lặp)'}: exploitability {main.exploitability.toFixed(4)} {main.mode === 'icm' ? 'bb tương đương' : 'bb'}
        {' '}ở vị trí mở {main.labels[main.node.opener]}; {reports.map((r) => `${Math.round(r.ms)} ms${r.cached ? ' (cache)' : ''}`).join(' + ')}.
        {reports.some((r) => r.icmApprox) && ' ICM: field đã đơn giản hoá (xấp xỉ).'}
      </p>
    </div>
  );
});

/** A call node the equilibrium (almost) never reaches: the solver's strategy there is untrained (R-1 / P-2). */
function RareNode({ r }: { r: Report }) {
  const opener = r.labels[r.node.opener];
  const pct = r.nodeReach * 100;
  return (
    <div className="small st-rare" role="note">
      <p><b>{r.nodeReach > 0 ? 'Tình huống rất hiếm ở cân bằng' : 'Tình huống không thể xảy ra ở cân bằng'}</b>
        {r.nodeReach > 0 ? ` (khi được fold tới ${opener}: xác suất ${opener} shove và mọi người giữa fold ≈ ${pct < 0.001 ? '< 0.001' : pct.toFixed(3)}%, dưới ${RARE_NODE * 100}%)` : ` (${opener} không bao giờ shove, hoặc một người giữa luôn / bắt buộc call)`}.</p>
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
      {Number.isFinite(r.breakEven) && <> · equity cần để call ≈ <b>{pct1(r.breakEven)}</b></>}
      {' '}· P(tới tình huống này) {pct1(r.reach)}
    </p>
  );
}

interface GridProps { inFilter: boolean[]; shown: number; setHover: Dispatch<SetStateAction<number>> }

/** Hatched cell: the two actions are about equal in EV. */
const tieBg = (color: string) => `repeating-linear-gradient(135deg, ${color} 0 4px, ${FOLD_COLOR} 4px 8px)`;
/** Frequency shown for a class: the solver's mix inside the EV-tie band, else the pure action (P-1). */
const shownFreq = (r: Report, h: number) => {
  const band = evBand(r.freq[h], r.diffBb[h]);
  return band === 'tie' ? r.freq[h] : band === 'play' ? 1 : 0;
};

function StudyGrid({ r, inFilter, shown, setHover }: GridProps & { r: Report }) {
  const color = actionColor(r);
  return (
    <div className="grid st-grid" onMouseLeave={() => setHover(-1)}>
      {HAND_CLASSES.map(({ index: h, label }) => {
        const band = evBand(r.freq[h], r.diffBb[h]);
        const tie = band === 'tie';
        const bg = band === 'play' ? color : band === 'fold' ? FOLD_COLOR : tieBg(color);
        return (
          <Cell key={h} h={h} label={label} sub={tie ? String(Math.round(r.freq[h] * 100)) : ''} bg={bg} dim={!inFilter[h]} hl={shown === h}
            aria={`${label}: ${actionWord(r)} ${freqText(shownFreq(r, h))}${tie ? ', ≈ hoà EV' : ''}`} setHover={setHover} />
        );
      })}
    </div>
  );
}

function DiffGrid({ delta, a, b, inFilter, shown, setHover }: GridProps & { delta: number[]; a: number[]; b: number[] }) {
  return (
    <div className="grid st-grid st-diff" onMouseLeave={() => setHover(-1)}>
      {HAND_CLASSES.map(({ index: h, label }) => {
        const d = delta[h];
        const bg = Math.abs(d) < 0.005 ? FOLD_COLOR : d > 0 ? `rgba(63,182,139,${0.25 + 0.75 * Math.abs(d)})` : `rgba(229,72,77,${0.25 + 0.75 * Math.abs(d)})`;
        const changed = plays(a[h]) !== plays(b[h]);
        return (
          <Cell key={h} h={h} label={label} sub={Math.abs(d) >= 0.005 ? `${d > 0 ? '+' : '−'}${Math.round(Math.abs(d) * 100)}` : ''} bg={bg}
            dim={!inFilter[h]} hl={shown === h} changed={changed} aria={`${label}: ${d >= 0 ? '+' : '−'}${Math.round(Math.abs(d) * 100)}%${changed ? ', đổi hành động' : ''}`} setHover={setHover} />
        );
      })}
    </div>
  );
}

interface CellProps { h: number; label: string; sub: string; bg: string; dim: boolean; hl: boolean; changed?: boolean; aria: string; setHover: Dispatch<SetStateAction<number>> }

const Cell = memo(function Cell({ h, label, sub, bg, dim, hl, changed, aria, setHover }: CellProps) {
  return (
    <button
      type="button"
      className={'cell st-cell' + (dim ? ' st-dim' : '') + (hl ? ' hl' : '') + (changed ? ' st-changed' : '')}
      style={{ background: bg }}
      aria-label={aria}
      title={aria}
      onMouseEnter={() => setHover(h)}
      onFocus={() => setHover(h)}
      onBlur={() => setHover(-1)}
      onClick={() => store.set({ selected: h })}
    >
      <span className="st-hand">{label}</span>
      {sub && <span className="st-freq">{sub}</span>}
    </button>
  );
});

function HandDetail({ reports, names, h, pool }: { reports: StudySolution; names: string[]; h: number; pool: number }) {
  if (h < 0) return <p className="small muted st-detail">Rê chuột hoặc chạm vào một ô để xem tần suất, EV và equity của tay bài.</p>;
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
                <td className="numc">{r.forced ? 'bắt buộc' : `${freqText(shownFreq(r, h))}${evBand(r.freq[h], r.diffBb[h]) === 'tie' ? ' (≈ hoà EV)' : ''}`}</td>
                <td className="numc">{formatEv(r, r.evAction[h], pool)}</td>
                <td className="numc">{formatEv(r, r.evFold[h], pool)}</td>
                <td className={'numc' + (r.diffBb[h] > 0 ? ' ok' : r.diffBb[h] < 0 ? ' error' : '')}>{formatDiff(r, r.diffBb[h], pool)}</td>
                <td className="numc">{Number.isFinite(r.equity[h]) ? pct1(r.equity[h]) : '—'}</td>
                {r.pCalled && <td className="numc">{pct1(r.pCalled[h])}</td>}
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
                <td><button className="link" onClick={() => store.set({ selected: h })}>{HAND_CLASSES[h].label}</button></td>
                <td className="numc">{freqText(shownFreq(r, h))}</td>
                <td className="numc">{formatDiff(r, r.diffBb[h], pool)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

function Villain({ r }: { r: Report }) {
  // Open node: every responder's call range (P-6); call node: the opener's range at this node (after the folds).
  const [pick, setPick] = useState(-1);
  const resp = r.responders.find((x) => x.pos === pick) ?? r.responders[r.responders.length - 1];
  const range = r.node.action === 'open' && resp ? resp.range : r.villainRange;
  const who = r.labels[r.node.action === 'open' && resp ? resp.pos : r.villain];
  const between = r.node.action === 'open' ? (resp && resp.pos > r.node.hero + 1 ? ', những người giữa đã fold' : '') : r.node.hero > r.node.opener + 1 ? ' và những người giữa fold' : '';
  const what = r.node.action === 'open' ? `${who} call vs ${r.labels[r.node.hero]} shove${between}` : `${who} shove khi được fold tới${between}`;
  const p = useMemo(() => rangeSummary({ freq: range, diffBb: [] }).pct, [range]);
  return (
    <details className="st-villain">
      <summary className="small">Range đối thủ: {what} — {p.toFixed(1)}%</summary>
      {r.node.action === 'open' && r.responders.length > 1 && (
        <label className="small">Người call{' '}
          <select aria-label="Người call" value={resp?.pos} onChange={(e) => setPick(+e.target.value)}>
            {r.responders.map((x) => <option key={x.pos} value={x.pos}>{r.labels[x.pos]}</option>)}
          </select>
        </label>
      )}
      {r.node.action === 'call' && between && <p className="muted small">Trọng số mỗi tay = xác suất {who} shove tay đó và mọi người giữa fold.</p>}
      <RangeGrid range={range} color={r.node.action === 'open' ? 'var(--call)' : 'var(--raise)'} />
    </details>
  );
}

function IcmExplain({ a, b }: { a: Report; b: Report }) {
  // Primary lesson (P-3): the equity this call needs, chipEV vs ICM (pot odds with dead money vs $ values).
  const be = !a.rare && !b.rare && Number.isFinite(a.breakEven) && Number.isFinite(b.breakEven);
  const r = b;
  return (
    <div className="st-explain">
      <h3>Vì sao ICM khác chipEV</h3>
      {be && (
        <p className="small">
          Equity cần để {r.labels[r.node.hero]} call vs range {r.labels[r.node.opener]}: chipEV <b>{pct1(a.breakEven)}</b> → ICM <b>{pct1(b.breakEven)}</b>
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
          <thead><tr><th>All-in</th><th className="numc">Bubble factor</th><th className="numc">Risk premium</th></tr></thead>
          <tbody>
            {r.bf.map((x) => (
              <tr key={x.vs}>
                <td>{r.labels[r.node.hero]} vs {r.labels[x.vs]}</td>
                <td className="numc">{Number.isFinite(x.bf) ? x.bf.toFixed(2) : x.bf === Infinity ? '∞' : '—'}</td>
                <td className="numc">{Number.isFinite(x.rp) ? `+${(x.rp * 100).toFixed(1)}%` : '—'}</td>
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
        {bountyBb !== null && <>Một bounty khởi điểm ≈ <b>{fmtBb(bountyBb)}bb</b> (tiền nhận ngay + 50% phần cộng vào bounty trên đầu mình). </>}
        Bounty chỉ được nhận khi người thắng <b>cover</b> người thua (loại được họ): khi đó call / shove rộng hơn vì có thêm “tiền chết”.
        Người bị cover không nhận bounty, nhưng đối thủ call họ rộng hơn, nên họ shove chặt hơn một chút.
        {r.stacks.every((s) => s === r.stacks[0]) && ' Mọi người cùng stack: ai cũng cover nhau — hiệu ứng bounty bị phóng đại; nên nhập stack từng ghế.'}
        {' '}Giả định: mỗi ghế mang 1× bounty khởi điểm trừ khi nhập bounty từng ghế; ở giữa / cuối giải bounty trung bình thường lớn hơn, nên hiệu ứng thực tế có thể mạnh hơn.
      </p>
    </div>
  );
}
