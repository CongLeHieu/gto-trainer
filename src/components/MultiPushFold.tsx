import { memo, useEffect, useMemo, useRef } from 'react';
import { openInStudy } from './studyLink';
import { effectiveStack, PUSH_FOLD_REAL_BB, PUSH_FOLD_REAL_NOTE } from '../lib/study';
import { PF_MAX_STACK, PF_MIN_STACK } from '../lib/preflopStudy';
import { RangeGrid } from './RangeGrid';
import { useTournamentSettings } from './TournamentSettings';
import { moduleStore } from './moduleStore';
import { fmtBb } from './display';
import { fmtInt } from '../lib/format';
import { SolveProgress } from './SolveProgress';
import { FGS_LIMITS, FgsSelect, fgsNote } from './FgsSelect';
import { GridPlaceholder } from './GridPlaceholder';
import { computeLatest } from '../lib/compute';
import { rangePercent } from '../lib/hands';
import { bountyRatio, bountyRatioText, bountyRatioWarn, PKO_SEATS_NOTE, PKO_SEATS_TITLE } from '../lib/pkoRatio';
import { effectiveChoice, gameFromSettings, gameKey, hasSeatStacks, PfChoice, SettingsGame } from '../lib/pushfoldMulti';
import { anteLabel, chipOnlyStage, hasBounty, seatedNote } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { MultiPushFoldSolution } from '../lib/worker';
import { Term } from './Term';

const MAX_UNIFORM = 20;

interface Solved { key: string; sg: SettingsGame; choice: PfChoice; res: MultiPushFoldSolution }
// Module-level: kept while the tab / view is unmounted, and a running solve still lands here (QA B-3 R-6).
const store = moduleStore({
  // PKO off by default with uniform stacks (everyone covers everyone: "shove 100%"), on with the settings' stacks (P-2).
  choice: { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false } as PfChoice,
  solved: null as Solved | null,
  opener: 0,
  caller: -1,
  progress: null as [number, number] | null,
  err: '',
  /** Set while a solve runs (busy); aborting it stops the solve in the worker. */
  controller: null as AbortController | null,
});
const setOpener = (opener: number) => store.set({ opener });
const setCaller = (caller: number) => store.set({ caller });
/** End of a solve (done, failed or aborted). */
const done = (patch: Partial<ReturnType<typeof store.get>> = {}) => store.set({ controller: null, progress: null, ...patch });

const pct = (r: number[]) => rangePercent(r).toFixed(1);

export function MultiPushFold() {
  const settings = useTournamentSettings();
  const { choice: stored, solved, opener, caller, progress, err, controller } = store.use();
  const busy = controller !== null;

  const hasStacks = hasSeatStacks(settings);
  // B-20 (QA FIX-2 R-2): a satellite where everyone left has a seat: ICM is meaningless (effectiveChoice solves chipEV).
  const seated = seatedNote(settings);
  const choice = useMemo(() => effectiveChoice(settings, stored), [settings, stored]);
  const bountyEvent = hasBounty(settings.eventType) && !!settings.bounty;
  const sg = useMemo(() => gameFromSettings(settings, choice), [settings, choice]);
  const key = useMemo(() => gameKey(sg.game), [sg]);
  const n = sg.game.stacks.length;
  // The stored mode is kept while ICM is disabled (it applies again when the settings change).
  const update = (c: Partial<PfChoice>) => store.set({ choice: { ...choice, mode: stored.mode, ...c } });
  const setSource = (stackSource: PfChoice['stackSource']) => update({ stackSource, pko: stackSource === 'settings' });

  const solve = () => {
    if (sg.errors.length) return;
    const req = { sg, choice, key };
    const ctl = new AbortController();
    store.set({ controller: ctl, err: '', progress: null });
    computeLatest<MultiPushFoldSolution>('pushfoldMulti', { kind: 'pushfoldMulti', game: sg.game }, ({ result, error }) => {
      done(error !== undefined ? { err: workerErrorMessage(error) } : { solved: { ...req, res: result } });
    }, { onProgress: (d, total) => store.set({ progress: [d, total] }), signal: ctl.signal });
  };
  // The first visit has the table ready (about half a second); later changes wait for "Giải".
  const first = useRef(solve);
  useEffect(() => { const s = store.get(); if (!s.solved && !s.controller) first.current(); }, []);
  const abort = () => {
    controller?.abort();
    done();
  };

  // PKO (per-seat stacks only, B-61): the table's mean bounty vs its mean stack and its shortest stack (QA B-58 P-5).
  const uniform = choice.stackSource === 'uniform';
  const units = sg.game.bounty?.units;
  const ratio = units ? bountyRatio(settings, units, sg.game.stacks.reduce((a, b) => a + b, 0) / n) : null;
  const minStack = Math.min(...sg.game.stacks);
  const shortWarn = !!ratio && ratio.ratio <= 1 && ratio.bb > minStack;

  const icmInfo = choice.mode === 'icm' && !sg.errors.length && (
    <p className="muted small">
      ICM: còn {fmtInt(settings.playersLeft)} người, {fmtInt(settings.payouts.length)} giải trả thưởng;
      {' '}{sg.others > 0 ? `${fmtInt(sg.others)} người ngoài bàn (stack TB ${fmtBb(settings.avgStackBb)}bb, mô hình ${sg.fieldGroups} nhóm stack)` : 'không còn ai ngoài bàn'}.
      {` ${fgsNote(n, sg.game.fgs ?? 0)}`}
    </p>
  );

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Khi mọi người trước đã fold, mỗi vị trí shove hoặc fold; các vị trí sau call hoặc fold, tối đa 1 người call.
          Theo Thiết lập giải: {n} người ở bàn, {anteLabel(settings.ante)}, button ở ghế {sg.seats[n === 2 ? 0 : n - 3]}.
          Sát bàn thật khi stack ≤ {PUSH_FOLD_REAL_BB}bb.
        </p>
        <div className="row" role="radiogroup" aria-label="Nguồn stack">
          <label><input type="radio" name="pf-stack" checked={choice.stackSource === 'uniform'} onChange={() => setSource('uniform')} /> Mọi người cùng stack</label>
          <label title={hasStacks ? '' : 'Nhập stack từng ghế trong Thiết lập giải'}>
            <input type="radio" name="pf-stack" disabled={!hasStacks} checked={choice.stackSource === 'settings'} onChange={() => setSource('settings')} /> Stack từng ghế (thiết lập giải){!hasStacks && ' — chưa nhập'}
          </label>
        </div>
        {choice.stackSource === 'uniform' && (
          <div className="row">
            <label htmlFor="pf-uniform">Stack mỗi người: <b>{choice.uniformBb} bb</b></label>
            <input id="pf-uniform" type="range" min={1} max={MAX_UNIFORM} step={0.5} value={choice.uniformBb} onChange={(e) => update({ uniformBb: +e.target.value })} />
          </div>
        )}
        <div className="row">
          <label>Mô hình EV{' '}
            <select aria-label="Mô hình EV" value={choice.mode} onChange={(e) => update({ mode: e.target.value as PfChoice['mode'] })}>
              <option value="chipEV">chipEV (chip)</option>
              <option value="icm" disabled={!!seated} title={seated || undefined}>ICM ($EV theo bảng thưởng)</option>
            </select>
          </label>
          {choice.mode === 'icm' && <FgsSelect n={n} value={choice.fgs ?? 0} onChange={(fgs) => update({ fgs })} />}
          {bountyEvent && (
            <label title={uniform ? PKO_SEATS_TITLE : undefined}>
              <input type="checkbox" checked={choice.pko} disabled={uniform} onChange={(e) => update({ pko: e.target.checked })} /> Tính bounty {settings.eventType === 'pko' ? 'PKO' : 'KO'}
            </label>
          )}
          {ratio && <span className="muted small pf-bounty">{bountyRatioText(ratio, 'stack TB ở bàn')}{ratio.bb > 0 && <>, ≈ {fmtBb(ratio.bb / minStack)}× stack ngắn nhất ({fmtBb(minStack)}bb)</>}</span>}
          <button className="primary" disabled={busy || sg.errors.length > 0} onClick={solve}>{busy ? 'Đang giải…' : 'Giải'}</button>
          {busy && (
            <>
              <SolveProgress progress={progress} />
              <button onClick={abort}>Huỷ</button>
            </>
          )}
        </div>
        {icmInfo}
        {choice.mode !== 'icm' && !seated && chipOnlyStage(settings) && <p className="warn small">{chipOnlyStage(settings)}: đang tính theo chip, chưa tính tiền thưởng. Chọn ICM ở “Mô hình EV” rồi bấm Giải.</p>}
        {seated && <p className="warn small">{seated}</p>}
        {bountyEvent && uniform && <p className="muted small">{PKO_SEATS_NOTE}</p>}
        {ratio && ratio.ratio > 1 && <p className="warn small">{bountyRatioWarn('stack TB ở bàn')}</p>}
        {shortWarn && <p className="warn small">Bounty TB lớn hơn stack ngắn nhất ({fmtBb(minStack)}bb): mọi ghế <Term id="cover">cover</Term> được ghế đó sẽ shove / call rất rộng khi đụng nó — thực tế trong PKO, nhưng đừng áp range đó cho cả bàn.</p>}
        {sg.errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {err && <p className="error">{err}</p>}
      </div>
      {solved ? <Results solved={solved} stale={solved.key !== key} busy={busy} opener={opener} caller={caller} /> : <GridPlaceholder />}
      <Assumptions />
    </div>
  );
}

interface ResultsProps {
  solved: Solved;
  stale: boolean;
  busy: boolean;
  opener: number;
  caller: number;
}

/** Memoised: only re-renders for a new result, the stale flag or the selected seats (not while a solve reports progress). */
const Results = memo(function Results({ solved, stale, busy, opener, caller }: ResultsProps) {
  const { res, sg, choice } = solved;
  const n = res.n;
  // The stored seats may come from a bigger table: clamped here only.
  const k = Math.min(opener, n - 2);
  const j = caller > k && caller < n ? caller : n - 1;
  // Per-row percentages (shove, BB call), computed once per result.
  const rows = useMemo(() => res.push.map((r, p) => ({ push: pct(r), bbCall: pct(res.call[p][n - 1]) })), [res, n]);
  const stacks = sg.game.stacks;
  const eff = effectiveStack(stacks, { action: 'open', hero: k, opener: k });
  const bb = res.mode === 'icm' ? 'bb tương đương' : 'bb';
  const pickOpener = (x: number) => { setOpener(x); if (caller <= x) setCaller(n - 1); };
  const worstAt = res.exploitabilityBySeat.reduce((b, v, i, a) => (v > a[b] ? i : b), 0);
  const worst = res.exploitabilityBySeat[worstAt] ?? 0;
  const forced = (o: number, c: number) => !!res.forced?.[o]?.[c];
  return (
    <div className="panel pf-results">
      {stale && <p className="warn small">Thiết lập đã thay đổi — kết quả dưới đây là của lần giải trước. {busy ? 'Đang giải thiết lập mới…' : 'Bấm "Giải" để giải lại.'}</p>}
      <div className="row" role="group" aria-label="Vị trí shove">
        {res.labels.slice(0, n - 1).map((label, p) => (
          <button key={p} className={p === k ? 'active' : ''} aria-pressed={p === k} onClick={() => pickOpener(p)}>{label}</button>
        ))}
      </div>
      <div className="two-col">
        <div>
          <h3 className="pf-shove">{res.labels[k]} shove — {rows[k].push}% ({fmtBb(stacks[k])}bb)</h3>
          {eff > PUSH_FOLD_REAL_BB && (
            <p className="warn small">{PUSH_FOLD_REAL_NOTE}{' '}
              <button className="link small" onClick={() => openInStudy({ model: 'chipEV', cls: 0, choice: { stackBb: Math.min(PF_MAX_STACK, Math.max(PF_MIN_STACK, Math.round(eff))), kind: 'rfi', heroFromBb: n - 1 - k, openerFromBb: n - 1 - k, villainFromBb: null } })}>Xem ở Preflop 15–60bb</button>
            </p>
          )}
          <RangeGrid range={res.push[k]} label={`Range shove của ${res.labels[k]}`} action="shove" />
        </div>
        <div>
          <h3 className="pf-call">
            <select aria-label="Người call" value={j} onChange={(e) => setCaller(+e.target.value)}>
              {res.labels.map((label, x) => x > k && <option key={x} value={x}>{label}</option>)}
            </select>
            {' '}call vs {res.labels[k]} shove — {pct(res.call[k][j])}% ({fmtBb(stacks[j])}bb){forced(k, j) && ' — bắt buộc call'}
          </h3>
          <RangeGrid range={res.call[k][j]} label={`Range call của ${res.labels[j]} vs ${res.labels[k]} shove`} action="call" />
          <p className="muted small">
            Khi {res.labels[k]} shove và những người giữa {res.labels[k]} và {res.labels[j]} đã fold.
            {forced(k, j) && ` ${res.labels[j]} không có lựa chọn: blind đã đặt đủ cho stack hiệu dụng (all-in bằng blind), nên luôn call.`}
          </p>
        </div>
      </div>
      <h3>Mọi vị trí</h3>
      <div className="scroll-x">
        <table className="icm-table pf-table">
          <thead>
            <tr>
              <th>Vị trí</th><th>Ghế</th><th className="numc">Stack</th><th className="numc">Shove %</th>
              <th className="numc"><Term id="p-fold-to">P(được fold tới)</Term></th><th className="numc">BB call % vs vị trí này</th>
            </tr>
          </thead>
          <tbody>
            {res.labels.map((label, p) => (
              <tr key={p} className={p === k ? 'hero' : ''}>
                <td>{p < n - 1 ? <button className="link" onClick={() => pickOpener(p)} aria-label={`Xem ${label}`}>{label}</button> : label}</td>
                <td>{sg.seats[p]}</td>
                <td className="numc">{fmtBb(stacks[p])}bb</td>
                <td className="numc">{p < n - 1 ? `${rows[p].push}%` : '—'}</td>
                <td className="numc">{(res.reach[p] * 100).toFixed(1)}%</td>
                <td className="numc">{p < n - 1 ? `${rows[p].bbCall}%${forced(p, n - 1) ? ' (bắt buộc)' : ''}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small pf-summary">
        {res.mode === 'icm' ? 'ICM' : 'chipEV'}{sg.game.fgs ? ` + FGS ${sg.game.fgs} ván` : ''}{sg.game.bounty ? ' + bounty' : ''}, {n} người, {res.cut ? 'stack ngắn: có tính nhiều người cùng call (ước lượng)' : '1 người call (đơn giản hoá)'}
        {choice.stackSource === 'uniform' ? `, mỗi người ${fmtBb(choice.uniformBb)}bb` : ', stack theo thiết lập giải'}.
        {' '}<Term id="exploitability">Exploitability</Term>{res.cut && ' của lời giải một người call'}: <b>{worst.toFixed(4)} {bb}/ván</b> (mục tiêu ≤ {res.target} {bb} ở mỗi vị trí mở, mỗi lần được fold tới; tệ nhất: {res.labels[worstAt]};{' '}
        {res.converged ? 'đã đạt' : 'CHƯA đạt — dừng ở giới hạn vòng lặp'}). Tổng cộng mọi vị trí (theo xác suất được fold tới): {res.exploitability.toFixed(4)} {bb}/ván.
        {' '}{fmtInt(res.iterations.reduce((a, b) => a + b, 0))} vòng CFR+, {Math.round(res.ms)} ms{res.cached ? ' (cache)' : ''}.
      </p>
    </div>
  );
});

function Assumptions() {
  return (
    <details className="panel">
      <summary>Giả định của mô hình (xấp xỉ, không phải solver đầy đủ)</summary>
      <ul className="muted small">
        <li>Chỉ có shove hoặc fold (không min-raise, không limp). Tối đa MỘT người call: người call đầu tiên kết thúc hành động, những người sau fold. Thực tế có overcall / isolate, nên range call ở đây hơi rộng và shove vào nhiều người hơi rộng. Khi stack dưới khoảng 12bb, hoặc có stack ngắn ngồi sau, sai lệch này đáng kể (dưới 6bb thì rất lớn), nên range ở đó được tính lại: mọi ghế điều chỉnh range theo nhau qua hàng nghìn ván chia thử, nhiều người có thể cùng call. Kết quả là ước lượng; exploitability vẫn là của lời giải một người call.</li>
        <li>Equity all-in lấy từ ma trận 169×169 tính trước (Monte Carlo), có card removal giữa người shove và người call (cả khi tính EV call lẫn EV fold); bỏ qua card removal của những người đã fold. Hoà (chia pot) là một kết quả riêng: không ai bị loại, không ai nhận bounty.</li>
        <li>SB 0.5bb, BB 1bb; ante (BB ante do BB trả, hoặc ante cổ điển mỗi người) là tiền chết trong pot. Stack khác nhau: chỉ tranh phần stack hiệu dụng, phần dư (kể cả phần blind lớn hơn stack hiệu dụng) trả lại. Người đã all-in bằng blind (hoặc blind đã đủ cho stack người shove) không có lựa chọn: bắt buộc call.</li>
        <li>chipEV: tối đa hoá số chip. ICM: <Term id="malmuth-harville">Malmuth–Harville</Term> trên stack sau ván (gồm cả người ngoài bàn theo phân bố stack “thực tế” quanh stack TB của thiết lập giải); chọn <Term id="fgs">FGS</Term> thì bàn này chơi thêm vài ván push/fold rồi mới tính ICM ({FGS_LIMITS}; blind không tăng, các bàn khác đứng yên; exploitability không gồm sai số của các ván sau). Kết quả ICM tính bằng % prize pool, exploitability quy đổi ra bb theo giá trị chip trung bình ở bàn. Bubble: ICM làm range call chặt hơn nhiều; range shove ở vị trí cuối có thể rộng hơn vì người call chặt lại.</li>
        <li>PKO/KO: khi người thắng cover và loại người thua, cộng phần bounty nhận ngay bằng tiền. Phần cộng vào bounty trên đầu mình không tính thêm: nó đã nằm trong giá trị của chip còn lại. Ghế chưa nhập bounty mang bounty trung bình của giai đoạn ≈ (số người đăng ký / số người còn lại)^phần tích luỹ (ước lượng; nhập bounty từng ghế trong Thiết lập giải). Chỉ tính bounty khi có stack từng ghế: khi mọi người cùng stack, ai cũng cover nhau nên bounty bị phóng đại. Quy đổi: 1 buy-in = tổng chip đang chơi / (prize pool chưa trả + tổng bounty còn lại), vì chip còn để ăn các bounty về sau.</li>
        <li>Giải bằng CFR+ (regret matching) theo từng vị trí mở, từ SB ngược về UTG; dừng khi exploitability dưới mục tiêu hoặc tới giới hạn vòng lặp (con số exploitability được hiển thị).</li>
      </ul>
    </details>
  );
}
