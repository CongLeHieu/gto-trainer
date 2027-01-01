import './equity.css';
import { useEffect, useMemo, useRef } from 'react';
import { compute } from '../lib/compute';
import { assertNoCardConflict, parseCards } from '../lib/cards';
import { compactRange, emptyRange, classOf, HAND_CLASSES, parseRange, rangePercent } from '../lib/hands';
import type { EquityResult, Player } from '../lib/equity';
import { pct } from './display';
import { fmtInt } from '../lib/format';
import { moduleStore } from './moduleStore';
import { RangeGrid } from './RangeGrid';

const EXACT = /^([2-9TJQKA][cdhs]){2}$/i;
/** Cards as the app draws them and as players type them: A♠K♠, 10s9s. */
const plainCards = (s: string) => s.replace(/[♠♥♦♣]\uFE0F?/g, (c) => ({ '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' })[c[0]]!).replace(/10(?=[cdhs])/gi, 'T');
const isExact = (s: string) => EXACT.test(plainCards(s).replace(/\s/g, ''));

/** Input is either exact cards ("AsKd") or a range ("QQ+, AKs"). */
function toPlayer(s: string): Player {
  const t = s.trim();
  if (isExact(t)) return { cards: parseCards(plainCards(t)) as [number, number] };
  return { range: parseRange(t) };
}

/**
 * Inputs and result outlive the component: switching tabs unmounts EquityTab, and a run still in flight lands here
 * (B-86, same root cause as B-82). `rows[k]` = input row index of result entry k (empty rows are skipped when computing).
 */
const equityWork = moduleStore({
  inputs: ['AsKs', 'QQ+, AKo, AQs'],
  board: '',
  res: null as { r: EquityResult; rows: number[] } | null,
  err: '',
  busy: false,
  /** Input row whose range is picked on the grid (-1: the grid is closed). */
  picking: 1,
});
/** The range of an input row for the grid; exact cards or text that is not a range yet start an empty one. */
function gridRange(s: string): number[] {
  if (!s.trim()) return emptyRange();
  if (isExact(s)) {
    // Two exact cards: their hand is marked, so a click on the grid adds to it instead of wiping it.
    const r = emptyRange();
    try { const [a, b] = parseCards(plainCards(s)); r[classOf(a, b)] = 1; } catch { /* the same card twice */ }
    return r;
  }
  try { return parseRange(s); } catch { return emptyRange(); }
}
let version = 0; // bumped on every edit; results computed for older inputs are dropped

export function EquityTab() {
  const { inputs, board, res, err, busy, picking } = equityWork.use();

  const run = async () => {
    equityWork.set({ err: '', busy: true });
    const v = version;
    try {
      const rows = inputs.flatMap((s, i) => (s.trim() ? [i] : []));
      if (rows.length < 2) throw new Error('Cần ít nhất 2 người chơi');
      const players = rows.map((i) => toPlayer(inputs[i]));
      const b = board.trim() ? parseCards(plainCards(board)) : [];
      if (b.length && (b.length < 3 || b.length > 5)) throw new Error('Board phải có 3, 4 hoặc 5 lá (hoặc để trống)');
      // The same exact card in two places: name both and the card (QA UX-1 R-7).
      assertNoCardConflict([['Board', b], ...rows.map((row, k): [string, number[]] => [`P${row + 1}`, players[k].cards ?? []])]);
      const r = await compute<EquityResult>({ kind: 'equity', players, board: b, dead: [], samples: 100000 });
      if (v === version) equityWork.set({ res: { r, rows } });
    } catch (e) { if (v === version) equityWork.set({ err: (e as Error).message, res: null }); }
    equityWork.set({ busy: false });
  };
  // Any edit invalidates the shown result.
  const invalidate = (patch: Partial<{ inputs: string[]; board: string }>) => { version++; equityWork.set({ ...patch, res: null, err: '' }); };
  const editInputs = (next: string[]) => invalidate({ inputs: next });
  const setInput = (i: number, s: string) => editInputs(inputs.map((x, j) => (j === i ? s : x)));
  const remove = (i: number) => {
    editInputs(inputs.filter((_, j) => j !== i));
    equityWork.set({ picking: i === picking ? -1 : i < picking ? picking - 1 : picking });
  };
  /** Equity (0..1) of an input row; null for a row left out of the shown result (empty input). */
  const eqOf = (row: number): number | null => {
    const k = res ? res.rows.indexOf(row) : -1;
    return res && k >= 0 ? res.r.equity[k] : null;
  };

  return (
    <div className="two-col">
    <div className="panel">
      <h2>Tính equity</h2>
      <p className="muted small">Mỗi người chơi: bài cụ thể (<code>AsKs</code>) hoặc range (<code>TT+, AQs+, AKo</code>; <code>20%</code> = 20% tay có equity cao nhất với bài bất kỳ, không phải range open 20%; <code>random</code> = hai lá bất kỳ), gõ vào ô hoặc bấm “Lưới” để chọn.</p>
      {inputs.map((v, i) => {
        const eq = eqOf(i);
        return (
          <div className="row eq-row" key={i}>
            <label className="lbl" htmlFor={`eq-p${i}`}>P{i + 1}</label>
            <input id={`eq-p${i}`} className="grow" value={v} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setInput(i, e.target.value)} />
            <button className={picking === i ? 'active' : ''} aria-expanded={picking === i} aria-label={`Lưới: chọn range của P${i + 1}`} onClick={() => equityWork.set({ picking: picking === i ? -1 : i })}>Lưới</button>
            {/* "—" until a result exists (B-74); a row left out of the result (empty input) stays blank. */}
            <span className="eq">{eq !== null ? pct(eq, 1) : res ? '' : '—'}</span>
            {inputs.length > 2 && <button className="link danger" aria-label={`Bỏ P${i + 1}`} onClick={() => remove(i)}>×</button>}
            <span className="eq-track" aria-hidden="true">{eq !== null && <span className="eq-bar" style={{ width: `${eq * 100}%` }} />}</span>
          </div>
        );
      })}
      <div className="row">
        <label className="lbl" htmlFor="eq-board">Board</label>
        <input id="eq-board" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="grow" placeholder="Ah7d2c" value={board} onChange={(e) => invalidate({ board: e.target.value })} />
      </div>
      <div className="row">
        {inputs.length < 6 && <button onClick={() => editInputs([...inputs, ''])}>+ Người chơi</button>}
        <button className="primary" disabled={busy} onClick={run}>{busy ? 'Đang tính…' : 'Tính equity'}</button>
      </div>
      {!res && !err && <p className="muted small eq-hint">Nhập bài / range rồi bấm Tính equity</p>}
      <div aria-live="polite">
        {err && <p className="error">{err}</p>}
        {res && <p className="sr-only">Equity: {res.rows.map((row, k) => `P${row + 1} ${pct(res.r.equity[k], 1)}`).join(' · ')}</p>}
        {res && <p className="muted small">Mô phỏng {fmtInt(res.r.samples)} mẫu (sai số ±~{(50 / Math.sqrt(res.r.samples)).toFixed(1)}%) · win/tie: {res.r.win.map((w, k) => `P${res.rows[k] + 1} ${(w * 100).toFixed(1)}/${(res.r.tie[k] * 100).toFixed(1)}`).join(' · ')}</p>}
      </div>
    </div>
    {picking >= 0 && picking < inputs.length && <RangePicker key={picking} row={picking} value={inputs[picking]} set={(s) => setInput(picking, s)} />}
    </div>
  );
}

/** Picks the range of one player on the 13×13 grid. A press adds or removes hands: a drag goes on as its first hand began. */
function RangePicker({ row, value, set }: { row: number; value: string; set: (s: string) => void }) {
  const range = useMemo(() => gridRange(value), [value]);
  const latest = useRef(range);
  latest.current = range;
  /** What the running press does; null: the next hand decides. */
  const weight = useRef<0 | 1 | null>(null);
  useEffect(() => {
    // A new press: the mouse goes down, a key goes down (Shift + arrows is one press until Shift is let go), or a click
    // is over (also one without a press, from assistive technology; the grid has painted by then).
    const end = () => { weight.current = null; };
    const key = (e: KeyboardEvent) => {
      if (!e.repeat) { if (e.key === 'Shift' || !e.shiftKey) end(); }
      // Enter held down clicks again and again: the hand would flip on and off.
      else if (e.key === 'Enter' && (e.target as HTMLElement).dataset?.h !== undefined) e.preventDefault();
    };
    addEventListener('mousedown', end, true);
    addEventListener('keydown', key, true);
    addEventListener('click', end);
    return () => { removeEventListener('mousedown', end, true); removeEventListener('keydown', key, true); removeEventListener('click', end); };
  }, []);
  const paint = (h: number) => {
    const w = weight.current ??= latest.current[h] > 0 ? 0 : 1;
    if (latest.current[h] === w) return;
    const next = [...latest.current];
    next[h] = w;
    latest.current = next; // two hands of one key press come before the next render
    set(compactRange(next));
  };
  return (
    <div className="panel">
      <h3 className="eq-pick">Range của P{row + 1}: {rangePercent(range).toFixed(1)}% số tay</h3>
      {isExact(value) && <p className="muted small">P{row + 1} đang có hai lá cụ thể. Bấm vào lưới sẽ đổi sang range (đủ mọi chất).</p>}
      <RangeGrid range={range} label={`Range của P${row + 1}`} onPaint={paint} />
      <div className="row">
        <button onClick={() => set(compactRange(HAND_CLASSES.map(() => 1)))}>Chọn tất cả</button>
        <button onClick={() => set('')}>Xoá hết</button>
        <button onClick={() => equityWork.set({ picking: -1 })}>Đóng lưới</button>
      </div>
    </div>
  );
}
