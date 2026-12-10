import { Dispatch, memo, SetStateAction, useEffect, useMemo, useState } from 'react';
import { useTournamentSettings } from './TournamentSettings';
import './NashChart.css';
import { moduleStore } from './moduleStore';
import { computeChart, chartPoolSize } from '../lib/chartPool';
import { storedCharts, storeChart } from '../lib/chartStorage';
import { HAND_CLASSES } from '../lib/hands';
import {
  CHART_BINS, CHART_EPS, CHART_GRID, CHART_MAX, CHART_MIN, CHART_PLUS, chartColor, chartKey, ChartRow, chartSetup, ChartSetup,
  formatChartValue, formatRanges, isShipped, NashChart, STANDARD_ANTES,
} from '../lib/nashChart';
import { positionLabels } from '../lib/pushfoldMulti';
import { loadShippedChart } from '../lib/shippedCharts';
import { Ante, anteLabel, TABLE_SIZES, tableLabel } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';

const anteId = (a: Ante) => `${a.type}:${a.amount}`;
/** Mid-sentence table size ("heads-up", "9-max"). */
const tableText = (n: number) => tableLabel(n, 'heads-up');
const FOLLOW = 'follow';

/** Computed charts saved on this device: decoded on first view. */
const stored = storedCharts();

const store = moduleStore({
  /** null: follow the tournament settings. */
  n: null as number | null,
  ante: null as Ante | null,
  kind: 'push' as 'push' | 'call',
  opener: 0,
  /** Call charts: the caller counted from the BB (0 = BB, 1 = SB, 2 = BTN …), so it keeps its meaning across table sizes. */
  callerFromBb: 0,
  selected: -1,
  /** Loaded / computed charts by chartKey (kept while the view is unmounted; computed ones also in localStorage). */
  charts: {} as Record<string, NashChart>,
  /** Last error and its setup: shown only for that setup, cleared when it is loaded / computed again (QA B-4 R-2 / T-1). */
  error: null as { key: string; msg: string } | null,
  /** Bumped by "Tải lại chart": loads the shipped chart again. */
  reload: 0,
  /** Chart being computed (the user may look at another setup meanwhile): its controller, start time and progress. */
  job: null as { ctl: AbortController; setup: ChartSetup; startedAt: number; progress: [number, number] | null } | null,
});

const addChart = (key: string, c: NashChart) => store.set({ charts: { ...store.get().charts, [key]: c } });
const clearError = (key: string) => { if (store.get().error?.key === key) store.set({ error: null }); };

/** Seconds per grid stack in one chart worker at the chart target (bench nashChart.build.*: 6-max 17 s, 9-max 58 s / 39), until measured. */
const secondsPerStack = (n: number) => (n >= 9 ? 1.5 : n === 8 ? 1.15 : n === 7 ? 0.85 : n >= 3 ? 0.45 : 0.05);
const estimateS = (n: number) => Math.max(1, Math.round((CHART_GRID.length * secondsPerStack(n)) / chartPoolSize()));
/** Remaining time from the measured pace, from the first solved stack on (QA B-4 F-3): elapsed / done × left. */
const remainingS = ([done, total]: [number, number], startedAt: number) =>
  Math.max(1, Math.round((((performance.now() - startedAt) / done) * (total - done)) / 1000));

export function NashChartView() {
  const settings = useTournamentSettings();
  const st = store.use();
  const settingsAnte = chartSetup(settings.tableSize, settings.ante).ante;
  const n = st.n ?? settings.tableSize;
  const ante = st.ante ?? settingsAnte;
  const setup = useMemo(() => chartSetup(n, ante), [n, ante.type, ante.amount]);
  const key = chartKey(setup);
  const chart = st.charts[key] ?? stored(key);
  const shipped = isShipped(setup);
  const { job } = st;
  const labels = positionLabels(n);
  const opener = Math.min(st.opener, n - 2);
  const caller = Math.max(opener + 1, n - 1 - st.callerFromBb);
  const err = st.error?.key === key ? st.error.msg : '';

  useEffect(() => {
    if (chart || !shipped) return;
    clearError(key);
    loadShippedChart(setup).then(
      (c) => addChart(key, c),
      (e) => store.set({ error: { key, msg: workerErrorMessage((e as Error).message, 'Tải lại chart') } }),
    );
  }, [chart, shipped, key, st.reload]);

  const compute = () => {
    const ctl = new AbortController();
    clearError(key);
    store.set({ job: { ctl, setup, startedAt: performance.now(), progress: null } });
    const update = (j: Partial<NonNullable<typeof job>> | null) => {
      const cur = store.get().job;
      if (cur?.ctl === ctl) store.set({ job: j && { ...cur, ...j } });
    };
    computeChart(setup, { signal: ctl.signal, onProgress: (d, t) => update({ progress: [d, t] }) })
      .then(
        (c) => { storeChart(c); addChart(key, c); },
        (e) => { if (!ctl.signal.aborted) store.set({ error: { key, msg: workerErrorMessage((e as Error).message, 'Tính chart') } }); },
      )
      .finally(() => update(null));
  };
  const abort = () => {
    job?.ctl.abort();
    store.set({ job: null });
  };

  // Ante choices (QA B-4 R-4 / T-3): the standard ones, plus the settings' ante and the current one when they are other
  // amounts; "Theo thiết lập giải" goes back to following the settings.
  const antes: Ante[] = [];
  for (const a of [...STANDARD_ANTES, settingsAnte, setup.ante]) if (!antes.some((b) => anteId(b) === anteId(a))) antes.push(a);
  const busyOther = job !== null && chartKey(job.setup) !== key;

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Nash chart: với mỗi vị trí và mỗi tay bài, stack (bb, mọi người cùng stack) mà tới mức đó tay bài vẫn nằm trong range
          shove khi được fold tới — hoặc range call vs một vị trí all-in. Lấy từ solver push/fold nhiều người (chipEV, tối đa 1
          người call), giải ở mọi stack {CHART_MIN}–{CHART_MAX}bb, bước 0.5bb. Mặc định theo thiết lập giải.
        </p>
        <div className="row nc-controls">
          <label>Số người{' '}
            <select aria-label="Số người ở bàn" value={n}
              onChange={(e) => store.set({ n: e.target.value === FOLLOW ? null : +e.target.value, selected: -1 })}>
              {st.n !== null && <option value={FOLLOW}>Theo thiết lập giải ({tableText(settings.tableSize)})</option>}
              {TABLE_SIZES.map((t) => <option key={t} value={t}>{tableLabel(t)}</option>)}
            </select>
          </label>
          <label>Ante{' '}
            <select aria-label="Ante" value={anteId(setup.ante)}
              onChange={(e) => store.set({ ante: e.target.value === FOLLOW ? null : antes.find((a) => anteId(a) === e.target.value)! })}>
              {st.ante !== null && <option value={FOLLOW}>Theo thiết lập giải ({anteLabel(settingsAnte)})</option>}
              {antes.map((a) => <option key={anteId(a)} value={anteId(a)}>{anteLabel(a)}</option>)}
            </select>
          </label>
          <span className="muted small">
            {shipped ? 'Chart có sẵn (tính trước)' : chart ? 'Đã tính trong trình duyệt (lưu trên máy này)' : 'Mức ante này chưa có sẵn: cần tính trong trình duyệt'}
          </span>
        </div>
        <div className="row" role="radiogroup" aria-label="Loại chart">
          <label><input type="radio" name="nc-kind" checked={st.kind === 'push'} onChange={() => store.set({ kind: 'push' })} /> Shove khi được fold tới</label>
          <label><input type="radio" name="nc-kind" checked={st.kind === 'call'} onChange={() => store.set({ kind: 'call' })} /> Call vs shove</label>
          {st.kind === 'call' && (
            <label>Người call{' '}
              <select aria-label="Người call" value={n - 1 - caller} onChange={(e) => store.set({ callerFromBb: +e.target.value })}>
                {labels.map((l, j) => (j > opener ? <option key={l} value={n - 1 - j}>{l}</option> : null))}
              </select>
            </label>
          )}
        </div>
        <div className="row" role="group" aria-label={st.kind === 'push' ? 'Vị trí shove' : 'Call vs vị trí'}>
          {labels.slice(0, n - 1).map((l, k) => (
            <button key={l} className={k === opener ? 'active' : ''} aria-pressed={k === opener} onClick={() => store.set({ opener: k })}>
              {st.kind === 'push' ? l : `Call vs ${l}`}
            </button>
          ))}
        </div>
        {!chart && !shipped && (
          <div className="row">
            <button className="primary" disabled={job !== null} onClick={compute}>{job ? 'Đang tính…' : `Tính chart (≈ ${estimateS(n)} giây)`}</button>
          </div>
        )}
        {job && (
          <div className="row">
            <span className="muted small" role="status">
              {busyOther && `Đang tính chart khác (${tableText(job.setup.n)}, ${anteLabel(job.setup.ante)}) — `}
              {job.progress ? `Stack ${job.progress[0]}/${job.progress[1]}, còn ≈ ${remainingS(job.progress, job.startedAt)} giây` : 'Đang chuẩn bị…'}
            </span>
            <button onClick={abort}>Huỷ</button>
          </div>
        )}
        {!chart && shipped && !err && <p className="muted small" role="status">Đang tải chart…</p>}
        {err && (
          <div className="row">
            <p className="error">{err}</p>
            {shipped && <button onClick={() => store.set({ reload: st.reload + 1 })}>Tải lại chart</button>}
          </div>
        )}
      </div>
      {chart && <ChartPanel chart={chart} kind={st.kind} opener={opener} caller={caller} selected={st.selected} />}
      {!chart && !shipped && <ChartPlaceholder seconds={estimateS(n)} />}
      <div className="panel">
        <h3>Cách đọc và giả định (xấp xỉ)</h3>
        <ul className="muted small">
          <li>Số trong ô = stack S lớn nhất sao cho tay đó được chơi ở MỌI stack ≤ S. “{CHART_MAX}+”: chơi ở mọi stack tới {CHART_MAX}bb; “—”: không chơi ở {CHART_MIN}bb.</li>
          <li>Phân loại theo EV, không theo tần suất: tay được chơi khi EV(shove/call) − EV(fold) ≥ −{CHART_EPS}bb. Ô gạch chéo = gần như hoà EV ở ngưỡng (chênh lệch &lt; {CHART_EPS}bb): chơi hay fold đều được, đừng học thuộc con số đó.</li>
          <li>Dấu *: không đơn điệu — tay đó còn được chơi ở vài stack lớn hơn S (ví dụ A5s: ≤5, 11.5–20+, do hiệu ứng blocker); các khoảng được liệt kê dưới bảng.</li>
          <li>Trên ~12–15bb, open-raise/limp thường tốt hơn shove; chart chỉ đúng trong trò chơi chỉ shove/fold.</li>
          <li>Mô hình như solver push/fold: chỉ all-in hoặc fold, tối đa 1 người call, mọi người cùng stack, chipEV (không ICM, không bounty), equity 169×169 có card removal giữa 2 người. Đây là cân bằng của mô hình đơn giản hoá, không phải lời giải đầy đủ. Khác HRC/ICMIZER (cho phép nhiều người call) chủ yếu ở các vị trí đầu (UTG–LJ).</li>
          <li>Không ante hoặc BB ante: chart của bàn n người giống bàn n+1 người bỏ ghế đầu (ví dụ 8-max UTG = 9-max UTG+1), vì khi được fold tới chỉ những người phía sau mới quan trọng. Ante cổ điển thì khác (bàn đông, pot lớn hơn).</li>
          <li>Chart có sẵn và chart tính trong trình duyệt được giải cùng độ chính xác (exploitability ≤ 0.0002bb mỗi vị trí).</li>
        </ul>
      </div>
    </div>
  );
}

/**
 * Greyed 13×13 grid where an on-demand chart will appear (B-74): hand labels only, not interactive, no `.cell` and not
 * `.nc-grid` (QA waits on those for a real chart).
 */
const ChartPlaceholder = memo(function ChartPlaceholder({ seconds }: { seconds: number }) {
  return (
    <div className="panel">
      <p className="muted small nc-placeholder-caption">Chart sẽ hiện ở đây sau khi tính (≈ {seconds} giây)</p>
      <div className="grid nc-placeholder" aria-hidden="true">
        {HAND_CLASSES.map((h) => <span key={h.index}>{h.label}</span>)}
      </div>
    </div>
  );
});

interface PanelProps { chart: NashChart; kind: 'push' | 'call'; opener: number; caller: number; selected: number }

interface CellData { label: string; text: string; mix: boolean; color: string; title: string }

function ChartPanel({ chart, kind, opener, caller, selected }: PanelProps) {
  const [hover, setHover] = useState(-1);
  const row: ChartRow = (kind === 'call' && chart.call[opener]?.[caller]) || chart.push[opener];
  const pos = chart.labels[opener];
  const who = chart.labels[caller];
  const title = kind === 'push' ? `${pos} shove khi được fold tới` : `${who} call khi ${pos} all-in${caller > opener + 1 ? ' (người giữa đã fold)' : ''}`;
  const shown = hover >= 0 ? hover : selected;
  // Cell texts and descriptions only change with the chart shown: a hover re-renders the two cells whose highlight changes.
  const cells = useMemo((): CellData[] => {
    const mixed = new Set(row.mixed);
    const what = kind === 'push' ? `${pos} shove` : `${who} call vs ${pos}`;
    return HAND_CLASSES.map(({ index: h, label }) => {
      const v = row.values[h];
      const ranges = row.islands[h];
      const mix = mixed.has(h);
      const when = v >= CHART_PLUS ? `ở mọi stack ${CHART_MIN}–${CHART_MAX}bb` : v > 0 ? `ở mọi stack ≤ ${v}bb` : `không chơi ở ${CHART_MIN}bb`;
      const more = ranges ? `; còn chơi ở ${formatRanges(0, ranges)}bb — không đơn điệu (*)` : '';
      const note = mix ? ` — gần như hoà EV ở ngưỡng (< ${CHART_EPS}bb): con số không quan trọng` : '';
      return { label, text: formatChartValue(v) + (ranges ? '*' : ''), mix, color: chartColor(v), title: `${label}: ${what} ${when}${more}${note}.` };
    });
  }, [row, kind, pos, who]);
  const islandHands = HAND_CLASSES.filter((h) => row.islands[h.index]);
  return (
    <div className="panel">
      <h3 className="nc-title">{title} — {tableText(chart.n)}, {anteLabel(chart.ante)}</h3>
      <div className="grid nc-grid" onMouseLeave={() => setHover(-1)}>
        {cells.map((c, h) => <Cell key={h} h={h} c={c} hl={shown === h} setHover={setHover} />)}
      </div>
      <p className="small nc-info" aria-live="polite">{shown >= 0 ? cells[shown].title : 'Rê chuột hoặc chạm vào một ô để xem chi tiết.'}</p>
      <div className="nc-legend small" aria-label="Chú giải màu (stack bb)">
        <span className="nc-swatch" style={{ backgroundColor: 'var(--cell)' }} /> —
        {CHART_BINS.map((b) => <span key={b.label}><span className="nc-swatch" style={{ backgroundColor: b.color }} /> {b.label}</span>)}
        <span className="muted">bb · * không đơn điệu</span>
        <span><span className="nc-swatch nc-mixed" style={{ backgroundColor: CHART_BINS[3].color }} /> ≈ hoà EV</span>
      </div>
      {islandHands.length > 0 && (
        <p className="small muted nc-foot">
          * Không đơn điệu (stack được chơi, bb): {islandHands.map((h) => `${h.label}: ${formatRanges(row.values[h.index], row.islands[h.index])}`).join(' · ')}
        </p>
      )}
    </div>
  );
}

const Cell = memo(function Cell({ h, c, hl, setHover }: { h: number; c: CellData; hl: boolean; setHover: Dispatch<SetStateAction<number>> }) {
  return (
    <button
      type="button"
      className={'cell nc-cell' + (c.mix ? ' nc-mixed' : '') + (hl ? ' hl' : '')}
      style={{ backgroundColor: c.color }}
      title={c.title}
      aria-label={`${c.label}: ${c.text}${c.mix ? ' (≈ hoà EV)' : ''}`}
      onMouseEnter={() => setHover(h)}
      onFocus={() => setHover(h)}
      onBlur={() => setHover(-1)}
      onClick={() => store.set({ selected: h })}
    >
      <span className="nc-hand">{c.label}</span>
      <span className="nc-val">{c.text}</span>
    </button>
  );
});
