// Ranges tab, "Nạp range giải đấu" (B-81, docs/specs/B-81.md): loads a model range into the editor's grid in one
// click, from Preflop 15–60bb (the worker's preflop request: LRU, shipped grid file, else a solve) or from a Nash
// push/fold chart (shipped chunk, or a chart computed and stored on this device). Lazy chunk. The import state is a
// module store, so a result that lands while the tab is unmounted is still applied (or held for confirmation).
import { ReactElement, useEffect, useMemo, useRef } from 'react';
import { currentSettings, useOpenSettings, useTournamentSettings } from './TournamentSettings';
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
  heroNote, keepOpener, PF_NODE_LABELS, PF_QUICK_STACKS, PF_SB_LIMP_NOTICE, preflopGameFromSettings, preflopNode, preflopReport, requestedHero, settingsHeroPosition,
} from '../lib/preflopStudy';
import {
  EMPTY_IMPORT_NOTE, effectiveStackBb, heroStackBb, importDefaults, importName, importSettingsKey, NashChoice, NashKind, nashCaption, nashEdgeNote, nashSeats,
  noFlatNote, optionIndex, preflopCaption, PreflopImportChoice, preflopImportActions, preflopImportNote, preflopImportWeights,
} from '../lib/rangeImport';
import { anteLabel, EVENT_LABELS, hasBounty, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { PreflopSolution } from '../lib/worker';

const IMPORT_BUTTON = 'Nạp vào lưới';

/** A finished import: the grid weights, the caption ("Đã nạp: …"), an optional extra line and the short name. */
export interface ImportResult { range: number[]; caption: string; note: string | null; name: string }

/** A request running: `started` once it was sent to the worker (it may wait behind a cancelled live solve, QA B-81 R-6). */
interface Running { source: ImportSource; grid: boolean; started: boolean; progress: [number, number] | null }

/**
 * Import state, kept while the tab is unmounted: the form choices (for the settings they were made with, `formKey`),
 * the request running (with the account and the settings it started with), its error, a result waiting for
 * confirmation (with the account it belongs to), the last applied import (shown while the grid still holds that very
 * array), a one-off status note and the save name last suggested.
 */
export const importWork = moduleStore({
  formKey: '',
  preflop: null as PreflopImportChoice | null,
  nash: null as NashChoice | null,
  running: null as Running | null,
  owner: null as string | null,
  settingsKey: '',
  error: '',
  pending: null as (ImportResult & { owner: string | null }) | null,
  loaded: null as ImportResult | null,
  status: '',
  suggested: '',
});

type ImportState = ReturnType<typeof importWork.get>;
type WorkState = ReturnType<typeof rangesWork.get>;

const pctOf = (range: number[]) => rangePercent(range).toFixed(1);

/**
 * Puts an import on the grid (the range only: text, brush and saved ranges stay). A signed-in user gets its name as the
 * save name while he has not typed one: the field is empty or still holds the previous suggestion (QA B-81 R-5).
 */
function applyImport({ range, caption, note, name }: ImportResult) {
  const w = rangesWork.get();
  const suggest = w.owner !== null && (!w.name || w.name === importWork.get().suggested);
  rangesWork.set({ range, ...(suggest ? { name } : {}) });
  importWork.set({ pending: null, loaded: { range, caption, note, name }, status: '', ...(suggest ? { suggested: name } : {}) });
}

/** A pending result is dropped only for another account: signing in keeps the work, and the pending result with it (B-82, QA B-81 R-4). */
const foreign = (owner: string | null, work: Pick<WorkState, 'owner'>) => owner !== null && owner !== work.owner;

/**
 * A result has arrived for an import started by account `owner`: dropped when the work now belongs to another account;
 * applied directly on an empty grid, else held until the user confirms (decided now, not on click).
 */
export function deliverImport(r: ImportResult, owner: string | null = rangesWork.get().owner) {
  const work = rangesWork.get();
  if (foreign(owner, work)) return;
  if (rangeWeight(work.range) === 0) applyImport(r);
  else importWork.set({ pending: { ...r, owner } });
}

/** The result waiting for confirmation, unless it belongs to another account than the editor's work (then it is dropped). */
export function currentPending() {
  const p = importWork.get().pending;
  if (p && foreign(p.owner, rangesWork.get())) {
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

/** The grid was emptied while a result waits for confirmation: nothing to overwrite any more, so it is applied (QA B-81 T-3). */
export function settleEmptyPending(): boolean {
  const p = currentPending();
  if (!p || rangeWeight(rangesWork.get().range) !== 0) return false;
  applyImport(p);
  return true;
}

/** "Giữ range hiện tại" (also Escape). */
export const keepCurrentRange = () => importWork.set({ pending: null });

/** The last import while the grid `work` still holds the array it set (any paint, Xoá lưới or Text → lưới hides it). */
const shownLoaded = (w: Pick<ImportState, 'loaded'>, work: Pick<WorkState, 'range'>) => (w.loaded && w.loaded.range === work.range ? w.loaded : null);

/** The last import while the grid still holds the array it set. */
export function loadedImport(): ImportResult | null {
  return shownLoaded(importWork.get(), rangesWork.get());
}

const SOURCE_NAMES: Record<ImportSource, string> = { preflop: 'Preflop 15–60bb', nash: 'Nash chart' };

/**
 * The status line of the `source` form. Running: the request's stage (another source's import is named, QA B-81 T-4).
 * Else: a pending result, a one-off note, or "Đã nạp …" only while the grid still holds the import (QA B-81 R-2 / R-3).
 */
export function importStatus(w: ImportState, work: Pick<WorkState, 'range' | 'owner'>, source: ImportSource): string {
  const run = w.running;
  if (run) {
    if (run.source !== source) return `Đang nạp range từ ${SOURCE_NAMES[run.source]}…`;
    if (run.source === 'nash') return 'Đang tải chart…';
    if (!run.started) return 'Đang chờ lời giải trước…';
    if (run.progress) return `Đang giải… ${run.progress[0]}/${run.progress[1]} vòng lặp`;
    return run.grid ? 'Đang tải dữ liệu tính sẵn…' : 'Đang giải…';
  }
  if (w.pending && !foreign(w.pending.owner, work)) return 'Có range mới chờ xác nhận: Thay range hoặc Giữ range hiện tại.';
  if (w.status) return w.status;
  const l = shownLoaded(w, work);
  return l ? `Đã nạp ${l.name} (${pctOf(l.range)}% combos)` : '';
}

let token = 0;
let cancelLatest: CancelLatest | null = null;

/** Starts an import (recording the account and the settings it is for): a new one drops the pending result and the previous status / error. */
export function beginImport(source: ImportSource, grid: boolean, settingsKey = ''): number {
  importWork.set({
    running: { source, grid, started: source === 'nash', progress: null }, owner: rangesWork.get().owner, settingsKey, error: '', pending: null, status: '',
  });
  return ++token;
}

/** The outcome of import `t` (ignored when it was cancelled or superseded). */
export function finishImport(t: number, outcome: { result: ImportResult } | { error: string }) {
  if (t !== token) return;
  // The form watches the settings only while the Ranges tab is open: a result for old ones is dropped here too (B-81a).
  const now = currentSettings();
  if (now) dropIfSettingsChanged(importSettingsKey(now));
  if (t !== token) return;
  importWork.set({ running: null });
  if ('error' in outcome) importWork.set({ error: workerErrorMessage(outcome.error, IMPORT_BUTTON) });
  else deliverImport(outcome.result, importWork.get().owner);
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

/** The settings changed (`settingsKey`): an import running or pending for the old ones is dropped, with a note (QA B-81 T-2). */
export function dropIfSettingsChanged(settingsKey: string) {
  const w = importWork.get();
  if ((!w.running && !w.pending) || w.settingsKey === settingsKey) return;
  if (w.running) cancelImport();
  importWork.set({ pending: null, status: 'Thiết lập giải đã đổi: đã bỏ range đang nạp — bấm "Nạp vào lưới" để nạp lại.' });
}

/** The game, node and action options of a preflop choice under the settings, and the option picked. */
function preflopSpot(settings: TournamentSettings, c: PreflopImportChoice) {
  const n = settings.tableSize;
  const heroDefault = settingsHeroPosition(settings, n);
  const game = preflopGameFromSettings(settings, c.stackBb);
  const node = preflopNode(n, c, heroDefault);
  const options = preflopImportActions(game, node);
  return { n, heroDefault, game, node, options, option: options[optionIndex(options, c.action)] };
}

function importPreflop(settings: TournamentSettings, c: PreflopImportChoice) {
  const { n, game, node, option } = preflopSpot(settings, c);
  const t = beginImport('preflop', onPreflopGridFamily(game), importSettingsKey(settings));
  // Own channel: the Study's latest-only 'preflop' channel is not superseded; the worker's LRU is shared.
  cancelLatest = computeLatest<PreflopSolution>('rangeImport', { kind: 'preflop', game, opener: node.opener }, ({ result, error }) => {
    if (error !== undefined) return finishImport(t, { error });
    try {
      const report = preflopReport(result, node, result.equities);
      const range = preflopImportWeights(report, option.picks);
      finishImport(t, { result: {
        range,
        caption: preflopCaption(report, option.label, result.source, result.gridNote),
        note: rangeWeight(range) === 0 ? EMPTY_IMPORT_NOTE : preflopImportNote(report),
        name: importName({ source: 'preflop', n, node, stackBb: c.stackBb, picks: option.picks }),
      } });
    } catch (e) {
      finishImport(t, { error: (e as Error).message });
    }
  }, {
    onStart: () => {
      const run = importWork.get().running;
      if (t === token && run) importWork.set({ running: { ...run, started: true } });
    },
    onProgress: (d, total) => {
      const run = importWork.get().running;
      if (t === token && run) importWork.set({ running: { ...run, started: true, progress: [d, total] } });
    },
  });
}

function importNash(settings: TournamentSettings, c: NashChoice, local: NashChart | undefined) {
  const n = settings.tableSize;
  const setup = chartSetup(n, settings.ante);
  const t = beginImport('nash', false, importSettingsKey(settings));
  (local ? Promise.resolve(local) : loadShippedChart(setup))
    .then((chart) => {
      const row = c.kind === 'push' ? chart.push[c.opener] : chart.call[c.opener]?.[c.caller];
      if (!row) throw new Error('Chart không có vị trí này');
      const range = chartRangeAt(row, c.stack);
      finishImport(t, { result: { range, caption: nashCaption(setup, c), note: nashEdgeNote(row, c.stack), name: importName({ source: 'nash', n, choice: c }) } });
    })
    .catch((e) => finishImport(t, { error: (e as Error).message }));
}

/** The settings the form choices depend on: when they change, the form goes back to its defaults. */
const formKeyOf = (s: TournamentSettings) => JSON.stringify([s.tableSize, s.heroSeat, s.buttonSeat, effectiveStackBb(s)]);

export function RangeImport({ source }: { source: ImportSource }) {
  const settings = useTournamentSettings();
  const w = importWork.use();
  const work = rangesWork.use();
  const key = formKeyOf(settings);
  const defaults = useMemo(() => importDefaults(settings), [key]);
  const mine = w.formKey === key;
  const preflop = (mine && w.preflop) || defaults.preflop;
  const nash = (mine && w.nash) || defaults.nash;
  const setForm = (patch: { preflop?: PreflopImportChoice; nash?: NashChoice }) => importWork.set({ formKey: key, preflop, nash, ...patch });
  const stored = useMemo(() => storedCharts(), []); // read when the form opens: charts computed in Push/Fold meanwhile are seen
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const replace = useRef<HTMLButtonElement>(null);
  const settingsKey = importSettingsKey(settings);

  const pending = w.pending && !foreign(w.pending.owner, work) ? w.pending : null;
  useEffect(() => { if (w.pending && !pending) currentPending(); }, [w.pending, pending]);
  // A result for other settings is not offered against the new ones (QA B-81 T-2).
  useEffect(() => dropIfSettingsChanged(settingsKey), [settingsKey]);
  // Focus moves to "Thay range" only when the user is not working elsewhere (typing in Text / Tên range: the next Space
  // or Enter would replace his range, QA B-81 R-1): focus on nothing (body, or <main> after a click on the grid) or in
  // this form. Otherwise the status line announces the confirmation.
  useEffect(() => {
    const a = document.activeElement;
    if (pending && (!a || a === document.body || a.tagName === 'MAIN' || root.current?.contains(a))) replace.current?.focus();
  }, [pending]);
  // The grid was emptied while the confirmation is open: applied, there is nothing left to overwrite (QA B-81 T-3).
  useEffect(() => {
    if (!pending || rangeWeight(work.range) !== 0) return;
    const inConfirm = root.current?.querySelector('.ri-confirm')?.contains(document.activeElement);
    if (settleEmptyPending() && inConfirm) button.current?.focus();
  }, [pending, work.range]);
  // The button is disabled while the import runs: give it the focus back when it ends (keyboard users).
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !w.running && !pending && (!document.activeElement || document.activeElement === document.body)) button.current?.focus();
    wasRunning.current = w.running !== null;
  }, [w.running, pending]);
  const loaded = shownLoaded(w, work);

  const n = settings.tableSize;
  const stack = effectiveStackBb(settings);
  const own = heroStackBb(settings);
  const icm = settings.stage !== 'early' && settings.stage !== 'mid';
  const event = hasBounty(settings.eventType) || settings.eventType === 'satellite'; // satellites: ICM pressure at every stage (QA B-81 P-8)

  let body: ReactElement;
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
  const status = importStatus(w, work, source);
  const afterChoice = () => button.current?.focus();
  const emptyPending = pending !== null && rangeWeight(pending.range) === 0;

  return (
    <div className="ri-form" ref={root}>
      <p className="small ri-settings">
        {tableLabel(n)} · {anteLabel(settings.ante)}{source === 'preflop' && ` · open ${fmtBb(settings.open.openBb)}bb`}{' '}
        <SettingsLink />
      </p>
      {(icm || event) && (
        <p className="warn small ri-icm">
          Thiết lập giải: {[icm ? STAGE_LABELS[settings.stage] : '', event ? EVENT_LABELS[settings.eventType] : ''].filter(Boolean).join(', ')} — range nạp vào là chipEV, chưa tính ICM / bounty.
        </p>
      )}
      {stack !== own && (
        <p className="muted small ri-eff-note">Stack mặc định là stack hiệu dụng {fmtBb(stack)}bb (stack của bạn {fmtBb(own)}bb, không ai khác có hơn {fmtBb(stack)}bb).</p>
      )}
      {source === 'preflop' && defaults.notes.short && (
        <p className="warn small ri-stack-note">Stack hiệu dụng trong thiết lập giải là {fmtBb(stack)}bb (&lt; 15bb): dùng "Nạp từ Nash chart".</p>
      )}
      {source === 'nash' && defaults.notes.deep && (
        <p className="warn small ri-stack-note">
          Stack hiệu dụng trong thiết lập giải là {fmtBb(stack)}bb: Nash chart chỉ tới 20bb, và push/fold chỉ hợp lý ở stack ngắn — với stack sâu hơn dùng "Nạp từ Preflop 15–60bb".
        </p>
      )}
      {body}
      <p className="muted small ri-approx">
        Range nạp vào lấy từ mô hình xấp xỉ, không phải solver đầy đủ: Preflop 15–60bb là chipEV, mọi người cùng stack, chỉ BB được call (flat), SB
        không limp, sau flop ước lượng (chi tiết ở Study → Preflop 15–60bb); Nash chart là push/fold chipEV, mọi người cùng stack, tối đa 1 người call.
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
          <p className="small">
            Lưới đang có range ({pctOf(work.range)}% combos). Thay bằng {pending.name} ({pctOf(pending.range)}% combos{emptyPending ? ' — 0% trong mô hình, lưới sẽ trống' : ''})?
          </p>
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
function preflopPart(settings: TournamentSettings, c: PreflopImportChoice, set: (c: PreflopImportChoice) => void): { body: ReactElement; blocked: string | null } {
  const { n, heroDefault, game, node, options, option } = preflopSpot(settings, c);
  const labels = positionLabels(n);
  const noFlat = noFlatNote(n, node, options[0]);
  const errors = preflopGameErrors(game);
  const note = heroNote(n, c.kind, requestedHero(n, c, heroDefault), node.hero);
  const heroes = node.kind === 'rfi' ? labels.slice(0, n - 1).map((l, p) => [l, p] as const) : labels.slice(1).map((l, i) => [l, i + 1] as const);
  const update = (patch: Partial<PreflopImportChoice>) => set({ ...c, ...patch });
  const body = (
    <>
      <div className="row" role="radiogroup" aria-label="Tình huống">
        {PF_NODE_LABELS.map(([k, l]) => (
          <label key={k}><input type="radio" name="ri-node" checked={c.kind === k} onChange={() => update({ kind: k, openerFromBb: null, action: '' })} /> {l}</label>
        ))}
      </div>
      <div className="row">
        <label>Vị trí hero{' '}
          <select aria-label="Vị trí hero" value={n - 1 - node.hero}
            onChange={(e) => update({ heroFromBb: +e.target.value, openerFromBb: keepOpener(n, c, +e.target.value) })}>
            {heroes.map(([l, p]) => <option key={l} value={n - 1 - p}>{l}</option>)}
          </select>
        </label>
        {note && <span className="muted small ri-hero-note">{note}</span>}
        {node.kind !== 'rfi' && (
          <label>Người open{' '}
            <select aria-label="Người open" value={n - 1 - node.opener} onChange={(e) => update({ openerFromBb: +e.target.value })}>
              {labels.slice(0, node.hero).map((l, p) => <option key={l} value={n - 1 - p}>{l}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="row">
        <label>Stack{' '}
          <select aria-label="Stack" value={c.stackBb} onChange={(e) => update({ stackBb: +e.target.value })}>
            {PF_QUICK_STACKS.map((s) => <option key={s} value={s}>{s}bb</option>)}
          </select>
        </label>
        {options.length === 1 ? <span className="small ri-action">Hành động: {options[0].label}</span> : (
          <label>Hành động{' '}
            <select aria-label="Hành động" value={option.key} onChange={(e) => update({ action: e.target.value })}>
              {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          </label>
        )}
      </div>
      {noFlat && <p className="muted small ri-noflat">{noFlat}</p>}
      {settings.open.sb === 'limpRaise' && n >= 3 && <p className="muted small ri-limp">{PF_SB_LIMP_NOTICE}</p>}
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
