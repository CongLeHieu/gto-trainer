import { useEffect, useMemo, useState } from 'react';
import { useTournamentSettings } from './TournamentSettings';
import { moduleStore } from './moduleStore';
import { computeLatest } from '../lib/compute';
import { HAND_CLASSES } from '../lib/hands';
import { lazy } from '../lib/lru';
import {
  CHART_GRID, CHART_MAX, CHART_MIN, CHART_PLUS, chartKey, ChartFile, ChartSetup, decodeChart, formatChartValue, isShipped,
  NashChart,
} from '../lib/nashChart';
import { positionLabels } from '../lib/pushfoldMulti';
import { ANTE_LABELS, TABLE_SIZES } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';

// The shipped charts (~5 KB gz): own chunk, fetched the first time the view needs one.
const loadShipped = lazy(() => import('../lib/nash-charts.json').then(({ default: f }) => {
  const out: Record<string, NashChart> = {};
  for (const [k, e] of Object.entries((f as ChartFile).charts)) out[k] = decodeChart(e);
  return out;
}));

type Ante = ChartSetup['ante'];
const anteId = (a: Ante) => `${a.type}:${a.amount}`;
const STANDARD_ANTES: Ante[] = [{ type: 'none', amount: 0 }, { type: 'bb', amount: 1 }, { type: 'classic', amount: 0.125 }];
const anteText = (a: Ante) => a.type === 'none' ? ANTE_LABELS.none
  : a.type === 'bb' ? `BB ante ${a.amount}bb` : `Ante cổ điển ${+(a.amount * 100).toFixed(1)}% (${a.amount}bb/người)`;

const store = moduleStore({
  /** null: follow the tournament settings. */
  n: null as number | null,
  ante: null as Ante | null,
  kind: 'push' as 'push' | 'call',
  opener: 0,
  selected: -1,
  /** Loaded / computed charts by chartKey (kept while the view is unmounted). */
  charts: {} as Record<string, NashChart>,
  progress: null as [number, number] | null,
  err: '',
  controller: null as AbortController | null,
  /** Setup being computed (the user may look at another one meanwhile). */
  busyKey: '',
});

/** Discrete colour scale (cool = short stacks only, hot = played deep); upper bounds in bb. */
const BINS: { max: number; color: string; label: string }[] = [
  { max: 3, color: '#34506e', label: '1–3' },
  { max: 5, color: '#2f7391', label: '3.5–5' },
  { max: 8, color: '#2c8c7a', label: '5.5–8' },
  { max: 12, color: '#4f9a3c', label: '8.5–12' },
  { max: 16, color: '#a8932a', label: '12.5–16' },
  { max: CHART_MAX, color: '#c4672b', label: `16.5–${CHART_MAX}` },
  { max: CHART_PLUS, color: '#c93c3c', label: `${CHART_MAX}+` },
];
const chartColor = (v: number): string => (v > 0 ? BINS.find((b) => v <= b.max)!.color : 'var(--cell)');

/** Estimated on-demand time: ~0.3–0.6 s per grid stack (bench: nashChart.build.*). */
const estimateS = (n: number) => Math.round(CHART_GRID.length * (n >= 8 ? 0.4 : 0.25));

export function NashChartView() {
  const settings = useTournamentSettings();
  const st = store.use();
  const n = st.n ?? settings.tableSize;
  const ante = st.ante ?? settings.ante;
  const setup = useMemo<ChartSetup>(() => ({ n, ante: { type: ante.type, amount: ante.type === 'none' ? 0 : ante.amount } }), [n, ante.type, ante.amount]);
  const key = chartKey(setup);
  const chart = st.charts[key];
  const shipped = isShipped(setup);
  const busy = st.controller !== null;
  const labels = positionLabels(n);
  const opener = Math.min(st.opener, n - 2);

  useEffect(() => {
    if (chart || !shipped) return;
    let live = true;
    loadShipped().then(
      (all) => { if (live) store.set({ charts: { ...store.get().charts, ...all } }); },
      (e) => { if (live) store.set({ err: workerErrorMessage((e as Error).message) }); },
    );
    return () => { live = false; };
  }, [chart, shipped]);

  const compute = () => {
    const ctl = new AbortController();
    store.set({ controller: ctl, err: '', progress: null, busyKey: key });
    computeLatest<NashChart>('nashChart', { kind: 'nashChart', setup }, ({ result, error }) => {
      const patch = error !== undefined ? { err: workerErrorMessage(error) } : { charts: { ...store.get().charts, [key]: result } };
      store.set({ controller: null, progress: null, ...patch });
    }, { onProgress: (d, total) => store.set({ progress: [d, total] }), signal: ctl.signal });
  };
  const abort = () => {
    st.controller?.abort();
    store.set({ controller: null, progress: null });
  };

  // Ante choices: the three standard ones, plus the settings' ante when it is another amount.
  const antes = STANDARD_ANTES.some((a) => anteId(a) === anteId(setup.ante)) ? STANDARD_ANTES : [...STANDARD_ANTES, setup.ante];

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Nash chart: với mỗi vị trí và mỗi tay bài, stack lớn nhất (bb, mọi người cùng stack) mà tay đó vẫn nằm trong range shove
          khi được fold tới — hoặc range call của BB khi một vị trí all-in. Lấy từ solver push/fold nhiều người (chipEV, tối đa 1
          người call), giải ở mọi stack {CHART_MIN}–{CHART_MAX}bb, bước 0.5bb. Mặc định theo thiết lập giải.
        </p>
        <div className="row nc-controls">
          <label>Số người{' '}
            <select aria-label="Số người ở bàn" value={n} onChange={(e) => store.set({ n: +e.target.value, selected: -1 })}>
              {TABLE_SIZES.map((t) => <option key={t} value={t}>{t === 2 ? 'Heads-up (2)' : `${t}-max`}</option>)}
            </select>
          </label>
          <label>Ante{' '}
            <select aria-label="Ante" value={anteId(setup.ante)} onChange={(e) => store.set({ ante: antes.find((a) => anteId(a) === e.target.value)! })}>
              {antes.map((a) => <option key={anteId(a)} value={anteId(a)}>{anteText(a)}</option>)}
            </select>
          </label>
          <span className="muted small">{shipped ? 'Chart có sẵn (tính trước)' : 'Chưa có sẵn: cần tính trong trình duyệt'}</span>
        </div>
        <div className="row" role="radiogroup" aria-label="Loại chart">
          <label><input type="radio" name="nc-kind" checked={st.kind === 'push'} onChange={() => store.set({ kind: 'push' })} /> Shove khi được fold tới</label>
          <label><input type="radio" name="nc-kind" checked={st.kind === 'call'} onChange={() => store.set({ kind: 'call' })} /> BB call vs shove</label>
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
            {busy && (
              <>
                <span className="muted small" role="status">
                  {st.busyKey !== key && 'Đang tính chart khác — '}{st.progress ? `Stack ${st.progress[0]}/${st.progress[1]}` : 'Đang chuẩn bị…'}
                </span>
                <button onClick={abort}>Huỷ</button>
              </>
            )}
          </div>
        )}
        {!chart && shipped && !st.err && <p className="muted small" role="status">Đang tải chart…</p>}
        {st.err && <p className="error">{st.err}</p>}
      </div>
      {chart && <ChartPanel chart={chart} kind={st.kind} opener={opener} selected={st.selected} />}
      <div className="panel">
        <h3>Cách đọc và giả định (xấp xỉ)</h3>
        <ul className="muted small">
          <li>Số trong ô = stack hiệu dụng lớn nhất (bb) mà solver chơi tay đó với tần suất ≥ 50%. “{CHART_MAX}+”: chơi ở mọi stack tới {CHART_MAX}bb; “—”: không chơi ở stack nào ≥ {CHART_MIN}bb.</li>
          <li>Giả định đơn điệu: chơi được ở stack S thì cũng chơi ở mọi stack nhỏ hơn. Vài tay không đúng như vậy (ví dụ shove ở 20bb nhưng fold ở 12bb): ô đó có dấu *, con số vẫn là stack lớn nhất — xem solver ở stack cụ thể.</li>
          <li>Mô hình như solver push/fold: chỉ all-in hoặc fold, tối đa 1 người call, mọi người cùng stack, chipEV (không ICM, không bounty), equity 169×169 có card removal giữa 2 người. Đây là cân bằng của mô hình đơn giản hoá, không phải lời giải đầy đủ.</li>
        </ul>
      </div>
    </div>
  );
}

interface PanelProps { chart: NashChart; kind: 'push' | 'call'; opener: number; selected: number }

function ChartPanel({ chart, kind, opener, selected }: PanelProps) {
  const [hover, setHover] = useState(-1);
  const values = (kind === 'push' ? chart.push : chart.call)[opener];
  const gaps = useMemo(() => new Set((kind === 'push' ? chart.pushGaps : chart.callGaps)[opener]), [chart, kind, opener]);
  const pos = chart.labels[opener];
  const title = kind === 'push' ? `${pos} shove khi được fold tới` : `BB call khi ${pos} all-in (người giữa đã fold)`;
  const shown = hover >= 0 ? hover : selected;
  const describe = (h: number) => {
    const v = values[h];
    const what = kind === 'push' ? `${pos} shove` : `BB call vs ${pos}`;
    const when = v >= CHART_PLUS ? `ở mọi stack ${CHART_MIN}–${CHART_MAX}bb` : v > 0 ? `khi stack ≤ ${v}bb` : `ở không stack nào ≥ ${CHART_MIN}bb`;
    return `${HAND_CLASSES[h].label}: ${what} ${when}${gaps.has(h) ? ' — không đơn điệu (*): có stack nhỏ hơn mà solver không chơi' : ''}.`;
  };
  return (
    <div className="panel">
      <h3 className="nc-title">{title} — {chart.n === 2 ? 'heads-up' : `${chart.n}-max`}, {anteText(chart.ante)}</h3>
      <div className="grid nc-grid" onMouseLeave={() => setHover(-1)}>
        {HAND_CLASSES.map((h) => {
          const v = values[h.index];
          const text = formatChartValue(v) + (gaps.has(h.index) ? '*' : '');
          return (
            <button
              key={h.index}
              type="button"
              className={'cell nc-cell' + (shown === h.index ? ' hl' : '')}
              style={{ background: chartColor(v) }}
              title={describe(h.index)}
              aria-label={`${h.label}: ${text}`}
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
        <span className="nc-swatch" style={{ background: 'var(--cell)' }} /> —
        {BINS.map((b) => <span key={b.label}><span className="nc-swatch" style={{ background: b.color }} /> {b.label}</span>)}
        <span className="muted">bb · * không đơn điệu</span>
      </div>
    </div>
  );
}
