import { useEffect, useMemo, useState } from 'react';
import { useTournamentSettings } from './TournamentSettings';
import { moduleStore } from './moduleStore';
import { computeChart, chartPoolSize } from '../lib/chartPool';
import { loadStoredCharts, storeChart } from '../lib/chartStorage';
import { HAND_CLASSES } from '../lib/hands';
import {
  CHART_BINS, CHART_EPS, CHART_GRID, CHART_MAX, CHART_MIN, CHART_PLUS, chartColor, chartKey, ChartRow, ChartSetup,
  formatChartValue, formatRanges, isShipped, NashChart, STANDARD_ANTES,
} from '../lib/nashChart';
import { positionLabels } from '../lib/pushfoldMulti';
import { loadShippedChart } from '../lib/shippedCharts';
import { ANTE_LABELS, TABLE_SIZES } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';

type Ante = ChartSetup['ante'];
const anteId = (a: Ante) => `${a.type}:${a.amount}`;
const normAnte = (a: Ante): Ante => ({ type: a.type, amount: a.type === 'none' ? 0 : a.amount });
const anteText = (a: Ante) => a.type === 'none' ? ANTE_LABELS.none
  : a.type === 'bb' ? `BB ante ${a.amount}bb` : `Ante cổ điển ${+(a.amount * 100).toFixed(1)}% (${a.amount}bb/người)`;
const tableText = (n: number) => (n === 2 ? 'heads-up' : `${n}-max`);
const FOLLOW = 'follow';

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
  charts: loadStoredCharts(),
  /** Errors by chartKey: each shown only for its setup, cleared when it is loaded / computed again (QA B-4 R-2 / T-1). */
  errs: {} as Record<string, string>,
  /** Bumped by "Tải lại chart": loads the shipped chart again. */
  reload: 0,
  controller: null as AbortController | null,
  /** Setup being computed (the user may look at another one meanwhile), its start time and progress. */
  busySetup: null as ChartSetup | null,
  startedAt: 0,
  progress: null as [number, number] | null,
});

/** Sets (msg) or clears (null) the error of one setup, leaving the other setups' errors alone. */
const setErr = (key: string, msg: string | null) => {
  const { [key]: _, ...errs } = store.get().errs;
  store.set({ errs: msg === null ? errs : { ...errs, [key]: msg } });
};

/** Seconds per grid stack in one chart worker at the chart target (bench nashChart.build.*: 6-max 17 s, 9-max 58 s / 39), until measured. */
const secondsPerStack = (n: number) => (n >= 9 ? 1.5 : n === 8 ? 1.15 : n === 7 ? 0.85 : n >= 3 ? 0.45 : 0.05);
const estimateS = (n: number) => Math.max(1, Math.round((CHART_GRID.length * secondsPerStack(n)) / chartPoolSize()));
/** Remaining time from the measured pace, from the first solved stack on (QA B-4 F-3): elapsed / done × left. */
const remainingS = ([done, total]: [number, number], startedAt: number) =>
  Math.max(1, Math.round((((performance.now() - startedAt) / done) * (total - done)) / 1000));

export function NashChartView() {
  const settings = useTournamentSettings();
  const st = store.use();
  const settingsAnte = normAnte(settings.ante);
  const n = st.n ?? settings.tableSize;
  const ante = st.ante ?? settingsAnte;
  const setup = useMemo<ChartSetup>(() => ({ n, ante: normAnte(ante) }), [n, ante.type, ante.amount]);
  const key = chartKey(setup);
  const chart = st.charts[key];
  const shipped = isShipped(setup);
  const busy = st.controller !== null;
  const labels = positionLabels(n);
  const opener = Math.min(st.opener, n - 2);
  const caller = Math.max(opener + 1, n - 1 - st.callerFromBb);
  const err = st.errs[key] ?? '';

  useEffect(() => {
    if (chart || !shipped) return;
    if (store.get().errs[key]) setErr(key, null);
    loadShippedChart(setup).then(
      (c) => store.set({ charts: { ...store.get().charts, [key]: c } }),
      (e) => setErr(key, workerErrorMessage((e as Error).message, 'Tải lại chart')),
    );
  }, [chart, shipped, key, st.reload]);

  const compute = () => {
    const ctl = new AbortController();
    const s = setup, k = key;
    setErr(k, null);
    store.set({ controller: ctl, progress: null, busySetup: s, startedAt: performance.now() });
    computeChart(s, { signal: ctl.signal, onProgress: (d, t) => { if (store.get().controller === ctl) store.set({ progress: [d, t] }); } })
      .then(
        (c) => { storeChart(c); store.set({ charts: { ...store.get().charts, [k]: c } }); },
        (e) => { if (!ctl.signal.aborted) setErr(k, workerErrorMessage((e as Error).message, 'Tính chart')); },
      )
      .finally(() => { if (store.get().controller === ctl) store.set({ controller: null, progress: null, busySetup: null }); });
  };
  const abort = () => {
    st.controller?.abort();
    store.set({ controller: null, progress: null, busySetup: null });
  };

  // Ante choices (QA B-4 R-4 / T-3): the standard ones, plus the settings' ante and the current one when they are other
  // amounts; "Theo thiết lập giải" goes back to following the settings.
  const antes: Ante[] = [];
  for (const a of [...STANDARD_ANTES, settingsAnte, setup.ante]) if (!antes.some((b) => anteId(b) === anteId(a))) antes.push(a);
  const busyOther = busy && st.busySetup !== null && chartKey(st.busySetup) !== key;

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
              {TABLE_SIZES.map((t) => <option key={t} value={t}>{t === 2 ? 'Heads-up (2)' : `${t}-max`}</option>)}
            </select>
          </label>
          <label>Ante{' '}
            <select aria-label="Ante" value={anteId(setup.ante)}
              onChange={(e) => store.set({ ante: e.target.value === FOLLOW ? null : antes.find((a) => anteId(a) === e.target.value)! })}>
              {st.ante !== null && <option value={FOLLOW}>Theo thiết lập giải ({anteText(settingsAnte)})</option>}
              {antes.map((a) => <option key={anteId(a)} value={anteId(a)}>{anteText(a)}</option>)}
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
            <button className="primary" disabled={busy} onClick={compute}>{busy ? 'Đang tính…' : `Tính chart (≈ ${estimateS(n)} giây)`}</button>
          </div>
        )}
        {busy && (
          <div className="row">
            <span className="muted small" role="status">
              {busyOther && `Đang tính chart khác (${tableText(st.busySetup!.n)}, ${anteText(st.busySetup!.ante)}) — `}
              {st.progress ? `Stack ${st.progress[0]}/${st.progress[1]}, còn ≈ ${remainingS(st.progress, st.startedAt)} giây` : 'Đang chuẩn bị…'}
            </span>
            <button onClick={abort}>Huỷ</button>
          </div>
        )}
        {!chart && shipped && !err && <p className="muted small" role="status">Đang tải chart…</p>}
        {err && (
          <div className="row">
            <p className="error">{err}</p>
            {shipped && <button onClick={() => { setErr(key, null); store.set({ reload: st.reload + 1 }); }}>Tải lại chart</button>}
          </div>
        )}
      </div>
      {chart && <ChartPanel chart={chart} kind={st.kind} opener={opener} caller={caller} selected={st.selected} />}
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

interface PanelProps { chart: NashChart; kind: 'push' | 'call'; opener: number; caller: number; selected: number }

function ChartPanel({ chart, kind, opener, caller, selected }: PanelProps) {
  const [hover, setHover] = useState(-1);
  const row: ChartRow = (kind === 'call' && chart.call[opener]?.[caller]) || chart.push[opener];
  const mixed = useMemo(() => new Set(row.mixed), [row]);
  const pos = chart.labels[opener];
  const who = chart.labels[caller];
  const title = kind === 'push' ? `${pos} shove khi được fold tới` : `${who} call khi ${pos} all-in${caller > opener + 1 ? ' (người giữa đã fold)' : ''}`;
  const shown = hover >= 0 ? hover : selected;
  const describe = (h: number) => {
    const v = row.values[h];
    const ranges = row.islands[h];
    const what = kind === 'push' ? `${pos} shove` : `${who} call vs ${pos}`;
    const when = v >= CHART_PLUS ? `ở mọi stack ${CHART_MIN}–${CHART_MAX}bb` : v > 0 ? `ở mọi stack ≤ ${v}bb` : `không chơi ở ${CHART_MIN}bb`;
    const more = ranges ? `; còn chơi ở ${formatRanges(0, ranges)}bb — không đơn điệu (*)` : '';
    const mix = mixed.has(h) ? ` — gần như hoà EV ở ngưỡng (< ${CHART_EPS}bb): con số không quan trọng` : '';
    return `${HAND_CLASSES[h].label}: ${what} ${when}${more}${mix}.`;
  };
  const islandHands = HAND_CLASSES.filter((h) => row.islands[h.index]);
  return (
    <div className="panel">
      <h3 className="nc-title">{title} — {tableText(chart.n)}, {anteText(chart.ante)}</h3>
      <div className="grid nc-grid" onMouseLeave={() => setHover(-1)}>
        {HAND_CLASSES.map((h) => {
          const v = row.values[h.index];
          const text = formatChartValue(v) + (row.islands[h.index] ? '*' : '');
          const mix = mixed.has(h.index);
          return (
            <button
              key={h.index}
              type="button"
              className={'cell nc-cell' + (mix ? ' nc-mixed' : '') + (shown === h.index ? ' hl' : '')}
              style={{ backgroundColor: chartColor(v) }}
              title={describe(h.index)}
              aria-label={`${h.label}: ${text}${mix ? ' (≈ hoà EV)' : ''}`}
              onMouseEnter={() => setHover(h.index)}
              onFocus={() => setHover(h.index)}
              onBlur={() => setHover(-1)}
              onClick={() => store.set({ selected: h.index })}
            >
              <span className="nc-hand">{h.label}</span>
              <span className="nc-val">{text}</span>
            </button>
          );
        })}
      </div>
      <p className="small nc-info" aria-live="polite">{shown >= 0 ? describe(shown) : 'Rê chuột hoặc chạm vào một ô để xem chi tiết.'}</p>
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
