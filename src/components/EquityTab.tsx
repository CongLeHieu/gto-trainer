import { compute } from '../lib/compute';
import { assertNoCardConflict, parseCards } from '../lib/cards';
import { parseRange } from '../lib/hands';
import type { EquityResult, Player } from '../lib/equity';
import { pct } from './display';
import { moduleStore } from './moduleStore';

/** Input is either exact cards ("AsKd") or a range ("QQ+, AKs"). */
function toPlayer(s: string): Player {
  const t = s.trim();
  if (/^([2-9TJQKA][cdhs]){2}$/i.test(t.replace(/\s/g, ''))) return { cards: parseCards(t) as [number, number] };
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
});
let version = 0; // bumped on every edit; results computed for older inputs are dropped

export function EquityTab() {
  const { inputs, board, res, err, busy } = equityWork.use();

  const run = async () => {
    equityWork.set({ err: '', busy: true });
    const v = version;
    try {
      const rows = inputs.flatMap((s, i) => (s.trim() ? [i] : []));
      if (rows.length < 2) throw new Error('Cần ít nhất 2 người chơi');
      const players = rows.map((i) => toPlayer(inputs[i]));
      const b = board.trim() ? parseCards(board) : [];
      if (b.length > 5) throw new Error('Board tối đa 5 lá');
      // The same exact card in two places: name both and the card (QA UX-1 R-7).
      assertNoCardConflict([['Board', b], ...rows.map((row, k): [string, number[]] => [`P${row + 1}`, players[k].cards ?? []])]);
      const r = await compute<EquityResult>({ kind: 'equity', players, board: b, dead: [], samples: 100000 });
      if (v === version) equityWork.set({ res: { r, rows } });
    } catch (e) { if (v === version) equityWork.set({ err: (e as Error).message, res: null }); }
    equityWork.set({ busy: false });
  };
  // Any edit invalidates the shown result.
  const invalidate = (patch: Partial<{ inputs: string[]; board: string }>) => { version++; equityWork.set({ ...patch, res: null }); };
  const editInputs = (next: string[]) => invalidate({ inputs: next });
  /** Equity (0..1) of an input row; null for a row left out of the shown result (empty input). */
  const eqOf = (row: number): number | null => {
    const k = res ? res.rows.indexOf(row) : -1;
    return res && k >= 0 ? res.r.equity[k] : null;
  };

  return (
    <div className="panel narrow">
      <p className="muted small">Mỗi người chơi: bài cụ thể (<code>AsKs</code>) hoặc range (<code>TT+, AQs+, AKo</code>; <code>20%</code> = 20% tay mạnh nhất, <code>random</code> = hai lá bất kỳ). Monte Carlo 100k mẫu.</p>
      {inputs.map((v, i) => {
        const eq = eqOf(i);
        return (
          <div className="row eq-row" key={i}>
            <label className="lbl">P{i + 1}</label>
            <input className="grow" value={v} onChange={(e) => editInputs(inputs.map((x, j) => (j === i ? e.target.value : x)))} />
            {/* "—" until a result exists (B-74); a row left out of the result (empty input) stays blank. */}
            <span className="eq">{eq !== null ? pct(eq, 1) : res ? '' : '—'}</span>
            {inputs.length > 2 && <button className="link danger" onClick={() => editInputs(inputs.filter((_, j) => j !== i))}>×</button>}
            <span className="eq-track" aria-hidden="true">{eq !== null && <span className="eq-bar" style={{ width: `${eq * 100}%` }} />}</span>
          </div>
        );
      })}
      <div className="row">
        <label className="lbl">Board</label>
        <input className="grow" placeholder="Ah7d2c" value={board} onChange={(e) => invalidate({ board: e.target.value })} />
      </div>
      <div className="row">
        {inputs.length < 6 && <button onClick={() => editInputs([...inputs, ''])}>+ Người chơi</button>}
        <button className="primary" disabled={busy} onClick={run}>{busy ? 'Đang tính…' : 'Tính equity'}</button>
      </div>
      {!res && !err && <p className="muted small eq-hint">Nhập bài / range rồi bấm Tính equity</p>}
      <div aria-live="polite">
        {err && <p className="error">{err}</p>}
        {res && <p className="sr-only">Equity: {res.rows.map((row, k) => `P${row + 1} ${pct(res.r.equity[k], 1)}`).join(' · ')}</p>}
        {res && <p className="muted small">{res.r.samples.toLocaleString()} mẫu (sai số ±~{(50 / Math.sqrt(res.r.samples)).toFixed(1)}%) · win/tie: {res.r.win.map((w, k) => `P${res.rows[k] + 1} ${(w * 100).toFixed(1)}/${(res.r.tie[k] * 100).toFixed(1)}`).join(' · ')}</p>}
      </div>
    </div>
  );
}
