// Ranges tab, "Nạp range giải đấu" (B-81, docs/specs/B-81.md): loads a model range into the editor's grid in one
// click, from Preflop 15–60bb (the worker's preflop request: LRU, shipped grid file, else a solve) or from a Nash
// push/fold chart (shipped chunk, or a chart computed and stored on this device). Lazy chunk. The import state is a
// module store, so a result that lands while the tab is unmounted is still applied (or held for confirmation).
import { useEffect, useMemo, useRef } from 'react';
import { useOpenSettings, useTournamentSettings } from './TournamentSettings';
import { moduleStore } from './moduleStore';
import { ImportSource, rangesWork } from './RangesTab';
import { storedCharts } from '../lib/chartStorage';
import { positionLabels } from '../lib/chips';
import { CancelLatest, computeLatest } from '../lib/compute';
import { fmtBb } from '../lib/format';
import { rangePercent, rangeWeight } from '../lib/hands';
import { CHART_GRID, chartKey, chartRangeAt, chartSetup, isShipped, NashChart } from '../lib/nashChart';
import { preflopGameErrors } from '../lib/preflop';
import { onPreflopGridFamily } from '../lib/preflopGrid';
import { loadShippedChart } from '../lib/shippedCharts';
import {
  heroNote, keepOpener, PF_NODE_LABELS, PF_QUICK_STACKS, preflopGameFromSettings, preflopNode, preflopReport, requestedHero, settingsHeroPosition,
} from '../lib/preflopStudy';
import {
  heroStackBb, importDefaults, importName, NashChoice, NashKind, nashCaption, nashSeats, preflopCaption, PreflopImportChoice,
  preflopImportActions, preflopImportNote, preflopImportWeights,
} from '../lib/rangeImport';
import { anteLabel, EVENT_LABELS, hasBounty, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { PreflopSolution } from '../lib/worker';

const IMPORT_BUTTON = 'Nạp vào lưới';

/** A finished import: the grid weights, the caption ("Đã nạp: …"), an optional extra line and the short name. */
export interface ImportResult { range: number[]; caption: string; note: string | null; name: string }

interface Running { source: ImportSource; grid: boolean; progress: [number, number] | null }

/**
 * Import state, kept while the tab is unmounted: the form choices (for the settings they were made with, `formKey`),
 * the request running, its error, a result waiting for confirmation (with the account it belongs to) and the last
 * applied import (shown while the grid still holds that very array).
 */
export const importWork = moduleStore({
  formKey: '',
  preflop: null as PreflopImportChoice | null,
  nash: null as NashChoice | null,
  running: null as Running | null,
  error: '',
  pending: null as (ImportResult & { owner: string | null }) | null,
  loaded: null as ImportResult | null,
  status: '',
});

const pctOf = (range: number[]) => rangePercent(range).toFixed(1);

/** Puts an import on the grid (the range only: text, brush and saved ranges stay); suggests its name to a signed-in user with no name typed. */
function applyImport({ range, caption, note, name }: ImportResult) {
  const w = rangesWork.get();
  rangesWork.set({ range, ...(w.owner !== null && !w.name ? { name } : {}) });
  importWork.set({ pending: null, loaded: { range, caption, note, name }, status: `Đã nạp ${name} (${pctOf(range)}% combos)` });
}

/** A result has arrived: applied directly on an empty grid, else held until the user confirms (decided now, not on click). */
export function deliverImport(r: ImportResult) {
  const { range, owner } = rangesWork.get();
  if (rangeWeight(range) === 0) applyImport(r);
  else importWork.set({ pending: { ...r, owner } });
}

/** The result waiting for confirmation, if it still belongs to the account of the editor's work (else it is dropped). */
export function currentPending() {
  const p = importWork.get().pending;
  if (p && p.owner !== rangesWork.get().owner) {
    importWork.set({ pending: null });
    return null;
  }
  return p;
}

/** "Thay range". */
export function confirmImport() {
  const p = currentPending();
  if (p) applyImport(p);
}

/** "Giữ range hiện tại" (also Escape). */
export const keepCurrentRange = () => importWork.set({ pending: null });

/** The last import while the grid still holds the array it set (any paint, Xoá lưới or Text → lưới hides it). */
export function loadedImport(): ImportResult | null {
  const l = importWork.get().loaded;
  return l && l.range === rangesWork.get().range ? l : null;
}

let token = 0;
let cancelLatest: CancelLatest | null = null;

/** Starts an import: a new one drops the pending result and the previous status / error. */
export function beginImport(source: ImportSource, grid: boolean): number {
  importWork.set({ running: { source, grid, progress: null }, error: '', pending: null, status: '' });
  return ++token;
}

/** The outcome of import `t` (ignored when it was cancelled or superseded). */
export function finishImport(t: number, outcome: { result: ImportResult } | { error: string }) {
  if (t !== token) return;
  importWork.set({ running: null });
  if ('error' in outcome) importWork.set({ error: workerErrorMessage(outcome.error, IMPORT_BUTTON) });
  else deliverImport(outcome.result);
}

/**
 * Huỷ: drops the result only. The worker is not aborted (that restarts it and clears its caches, perf F-4): the solve
 * finishes in the background and is cached, so importing the same spot again is instant.
 */
export function cancelImport() {
  token++;
  cancelLatest?.();
  cancelLatest = null;
  importWork.set({ running: null });
}

function importPreflop(settings: TournamentSettings, c: PreflopImportChoice) {
  const n = settings.tableSize;
  const game = preflopGameFromSettings(settings, c.stackBb);
  const node = preflopNode(n, c, settingsHeroPosition(settings, n));
  const options = preflopImportActions(game, node);
  const action = Math.min(c.action, options.length - 1);
  const t = beginImport('preflop', onPreflopGridFamily(game));
  // Own channel: the Study's latest-only 'preflop' channel is not superseded; the worker's LRU is shared.
  cancelLatest = computeLatest<PreflopSolution>('rangeImport', { kind: 'preflop', game, opener: node.opener }, ({ result, error }) => {
    if (error !== undefined) return finishImport(t, { error });
    try {
      const report = preflopReport(result, node, result.equities);
      finishImport(t, { result: {
        range: preflopImportWeights(report, options[action].picks),
        caption: preflopCaption(report, options[action].label, result.source, result.gridNote),
        note: preflopImportNote(report),
        name: importName({ source: 'preflop', n, node, stackBb: c.stackBb, action, picks: options[action].picks }),
      } });
    } catch (e) {
      finishImport(t, { error: (e as Error).message });
    }
  }, {
    onProgress: (d, total) => {
      const run = importWork.get().running;
      if (t === token && run) importWork.set({ running: { ...run, progress: [d, total] } });
    },
  });
}

function importNash(settings: TournamentSettings, c: NashChoice, local: NashChart | undefined) {
  const n = settings.tableSize;
  const setup = chartSetup(n, settings.ante);
  const t = beginImport('nash', false);
  (local ? Promise.resolve(local) : loadShippedChart(setup))
    .then((chart) => {
      const row = c.kind === 'push' ? chart.push[c.opener] : chart.call[c.opener]?.[c.caller];
      if (!row) throw new Error('Chart không có vị trí này');
      finishImport(t, { result: { range: chartRangeAt(row, c.stack), caption: nashCaption(setup, c), note: null, name: importName({ source: 'nash', n, choice: c }) } });
    })
    .catch((e) => finishImport(t, { error: (e as Error).message }));
}

/** The settings the form choices depend on: when they change, the form goes back to its defaults. */
const formKeyOf = (s: TournamentSettings) => JSON.stringify([s.tableSize, s.heroSeat, s.buttonSeat, heroStackBb(s)]);

export function RangeImport({ source }: { source: ImportSource }) {
  const settings = useTournamentSettings();
  const w = importWork.use();
  const work = rangesWork.use();
  const key = formKeyOf(settings);
  const defaults = useMemo(() => importDefaults(settings), [key]);
  const own = w.formKey === key;
  const preflop = (own && w.preflop) || defaults.preflop;
  const nash = (own && w.nash) || defaults.nash;
  const setForm = (patch: { preflop?: PreflopImportChoice; nash?: NashChoice }) => importWork.set({ formKey: key, preflop, nash, ...patch });
  const stored = useMemo(() => storedCharts(), []); // read when the form opens: charts computed in Push/Fold meanwhile are seen
  const button = useRef<HTMLButtonElement>(null);
  const replace = useRef<HTMLButtonElement>(null);

  const pending = w.pending && w.pending.owner === work.owner ? w.pending : null;
  useEffect(() => { if (w.pending && !pending) currentPending(); }, [w.pending, pending]);
  useEffect(() => { if (pending) replace.current?.focus(); }, [pending]);
  // The button is disabled while the import runs: give it the focus back when it ends (keyboard users).
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !w.running && !pending && (!document.activeElement || document.activeElement === document.body)) button.current?.focus();
    wasRunning.current = w.running !== null;
  }, [w.running, pending]);
  const loaded = w.loaded && w.loaded.range === work.range ? w.loaded : null;

  const n = settings.tableSize;
  const stack = heroStackBb(settings);
  const icm = settings.stage !== 'early' && settings.stage !== 'mid';
  const bounty = hasBounty(settings.eventType);

  let body: JSX.Element;
  let blocked: string | null = null;
  let start: () => void;
  if (source === 'preflop') {
    const p = preflopPart(settings, preflop, (c) => setForm({ preflop: c }));
    body = p.body;
    blocked = p.blocked;
    start = () => importPreflop(settings, preflop);
  } else {
    const setup = chartSetup(n, settings.ante);
    const local = isShipped(setup) ? undefined : stored(chartKey(setup));
    body = (
      <>
        <NashControls n={n} c={nash} hero={settingsHeroPosition(settings, n)} onChange={(c) => setForm({ nash: c })} />
        {local && <p className="muted small ri-stored">Chart đã tính trong trình duyệt (lưu trên máy này)</p>}
      </>
    );
    if (!isShipped(setup) && !local) blocked = `Ante ${anteLabel(setup.ante)} chưa có chart tính sẵn: tính ở Push/Fold → Nash chart rồi quay lại.`;
    start = () => importNash(settings, nash, local);
  }

  const run = w.running;
  const status = run
    ? run.source === 'nash' ? 'Đang tải chart…'
      : run.progress ? `Đang giải… ${run.progress[0]}/${run.progress[1]} vòng lặp`
        : run.grid ? 'Đang tải dữ liệu tính sẵn…' : 'Đang giải…'
    : w.status;
  const afterChoice = () => button.current?.focus();

  return (
    <div className="ri-form">
      <p className="small ri-settings">
        {tableLabel(n)} · {anteLabel(settings.ante)}{source === 'preflop' && ` · open ${fmtBb(settings.open.openBb)}bb`}{' '}
        <SettingsLink />
      </p>
      {(icm || bounty) && (
        <p className="warn small ri-icm">
          Thiết lập giải: {[icm ? STAGE_LABELS[settings.stage] : '', bounty ? EVENT_LABELS[settings.eventType] : ''].filter(Boolean).join(', ')} — range nạp vào là chipEV, chưa tính ICM / bounty.
        </p>
      )}
      {source === 'preflop' && defaults.notes.short && (
        <p className="warn small ri-stack-note">Stack trong thiết lập giải là {fmtBb(stack)}bb (&lt; 15bb): dùng "Nạp từ Nash chart".</p>
      )}
      {source === 'nash' && defaults.notes.deep && (
        <p className="warn small ri-stack-note">
          Stack trong thiết lập giải là {fmtBb(stack)}bb: Nash chart chỉ tới 20bb, và push/fold chỉ hợp lý ở stack ngắn — với stack sâu hơn dùng "Nạp từ Preflop 15–60bb".
        </p>
      )}
      {body}
      <p className="muted small ri-approx">
        Range nạp vào lấy từ mô hình xấp xỉ, không phải solver đầy đủ: Preflop 15–60bb là chipEV, sau flop ước lượng (chi tiết ở Study → Preflop
        15–60bb); Nash chart là push/fold chipEV, mọi người cùng stack, tối đa 1 người call.
      </p>
      <div className="row">
        <button ref={button} className="primary" disabled={run !== null || blocked !== null} onClick={start}>{IMPORT_BUTTON}</button>
        {blocked && <span className="muted small ri-reason">{blocked}</span>}
      </div>
      <div className="row ri-statusrow">
        <span className="small ri-status" role="status">{status}</span>
        {run && <button onClick={cancelImport}>Huỷ</button>}
      </div>
      {w.error && <p className="error" role="alert">{w.error}</p>}
      {pending && (
        <div className="ri-confirm" role="group" aria-label="Xác nhận thay range"
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); keepCurrentRange(); afterChoice(); } }}>
          <p className="small">Lưới đang có range ({pctOf(work.range)}% combos). Thay bằng {pending.name} ({pctOf(pending.range)}% combos)?</p>
          <div className="row">
            <button ref={replace} className="primary" onClick={() => { confirmImport(); afterChoice(); }}>Thay range</button>
            <button onClick={() => { keepCurrentRange(); afterChoice(); }}>Giữ range hiện tại</button>
          </div>
        </div>
      )}
      {loaded && (
        <>
          <p className="small ri-loaded"><span className="ri-caption">Đã nạp: {loaded.caption}</span> · {pctOf(loaded.range)}% combos</p>
          {loaded.note && <p className="small ri-note" role="note">{loaded.note}</p>}
        </>
      )}
    </div>
  );
}

function SettingsLink() {
  const openSettings = useOpenSettings();
  return <button className="link small" onClick={() => openSettings()}>Thiết lập giải</button>;
}

/** The preflop controls, and why the import is blocked (invalid settings), if it is. */
function preflopPart(settings: TournamentSettings, c: PreflopImportChoice, set: (c: PreflopImportChoice) => void): { body: JSX.Element; blocked: string | null } {
  const n = settings.tableSize;
  const labels = positionLabels(n);
  const heroDefault = settingsHeroPosition(settings, n);
  const game = preflopGameFromSettings(settings, c.stackBb);
  const node = preflopNode(n, c, heroDefault);
  const options = preflopImportActions(game, node);
  const action = Math.min(c.action, options.length - 1);
  const errors = preflopGameErrors(game);
  const note = heroNote(n, c.kind, requestedHero(n, c, heroDefault), node.hero);
  const heroes = node.kind === 'rfi' ? labels.slice(0, n - 1).map((l, p) => [l, p] as const) : labels.slice(1).map((l, i) => [l, i + 1] as const);
  const update = (patch: Partial<PreflopImportChoice>) => set({ ...c, ...patch });
  const body = (
    <>
      <div className="row" role="radiogroup" aria-label="Tình huống">
        {PF_NODE_LABELS.map(([k, l]) => (
          <label key={k}><input type="radio" name="ri-node" checked={c.kind === k} onChange={() => update({ kind: k, openerFromBb: null, action: 0 })} /> {l}</label>
        ))}
      </div>
      <div className="row">
        <label>Vị trí hero{' '}
          <select aria-label="Vị trí hero" value={n - 1 - node.hero}
            onChange={(e) => update({ heroFromBb: +e.target.value, openerFromBb: keepOpener(n, c, +e.target.value), action: 0 })}>
            {heroes.map(([l, p]) => <option key={l} value={n - 1 - p}>{l}</option>)}
          </select>
        </label>
        {note && <span className="muted small ri-hero-note">{note}</span>}
        {node.kind !== 'rfi' && (
          <label>Người open{' '}
            <select aria-label="Người open" value={n - 1 - node.opener} onChange={(e) => update({ openerFromBb: +e.target.value, action: 0 })}>
              {labels.slice(0, node.hero).map((l, p) => <option key={l} value={n - 1 - p}>{l}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <label>Stack{' '}
          <select aria-label="Stack" value={c.stackBb} onChange={(e) => update({ stackBb: +e.target.value, action: 0 })}>
            {PF_QUICK_STACKS.map((s) => <option key={s} value={s}>{s}bb</option>)}
          </select>
        </label>
        {options.length === 1 ? <span className="small ri-action">Hành động: {options[0].label}</span> : (
          <label>Hành động{' '}
            <select aria-label="Hành động" value={action} onChange={(e) => update({ action: +e.target.value })}>
              {options.map((o, i) => <option key={o.label} value={i}>{o.label}</option>)}
            </select>
          </label>
        )}
      </div>
      {!onPreflopGridFamily(game) && <p className="muted small ri-offgrid">Thiết lập này không có dữ liệu tính sẵn — range được giải trực tiếp khi nạp (vài giây).</p>}
      {errors.map((e) => <p key={e} className="error small">{e}</p>)}
    </>
  );
  return { body, blocked: errors.length ? 'Thiết lập giải chưa hợp lệ (xem lỗi ở trên).' : null };
}

function NashControls({ n, c, hero, onChange }: { n: number; c: NashChoice; hero: number; onChange: (c: NashChoice) => void }) {
  const labels = positionLabels(n);
  const kinds: [NashKind, string][] = [['push', 'Open shove (được fold tới)'], ['call', 'Gặp shove (call / fold)']];
  const pos = (from: number, to: number) => labels.slice(from, to).map((l, i) => <option key={l} value={from + i}>{l}</option>);
  return (
    <>
      <div className="row" role="radiogroup" aria-label="Loại chart">
        {kinds.map(([k, l]) => (
          <label key={k}><input type="radio" name="ri-chart" checked={c.kind === k} onChange={() => onChange({ ...c, kind: k, ...nashSeats(n, k, hero) })} /> {l}</label>
        ))}
      </div>
      <div className="row">
        {c.kind === 'push' ? (
          <label>Vị trí{' '}
            <select aria-label="Vị trí" value={c.opener} onChange={(e) => onChange({ ...c, opener: +e.target.value })}>{pos(0, n - 1)}</select>
          </label>
        ) : <>
          <label>Người shove{' '}
            <select aria-label="Người shove" value={c.opener}
              onChange={(e) => { const o = +e.target.value; onChange({ ...c, opener: o, caller: c.caller > o ? c.caller : n - 1 }); }}>{pos(0, n - 1)}</select>
          </label>
          <label>Người call{' '}
            <select aria-label="Người call" value={c.caller} onChange={(e) => onChange({ ...c, caller: +e.target.value })}>{pos(c.opener + 1, n)}</select>
          </label>
        </>}
        <label>Stack{' '}
          <select aria-label="Stack" value={c.stack} onChange={(e) => onChange({ ...c, stack: +e.target.value })}>
            {CHART_GRID.map((s) => <option key={s} value={s}>{fmtBb(s)}bb</option>)}
          </select>
        </label>
      </div>
    </>
  );
}
