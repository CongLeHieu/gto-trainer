import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { RangeGrid } from './RangeGrid';
import { OPEN_SIZE, POSITIONS, Position, RFI_RANGES } from '../lib/presets';
import { parseRange, rangePercent, rangeToString } from '../lib/hands';
import { deleteRange, listRanges, saveRange, SavedRange } from '../lib/db';

export function RangesTab({ user }: { user: User | null }) {
  const [pos, setPos] = useState<Position>('BTN');
  const [range, setRange] = useState<number[]>(() => [...RFI_RANGES.BTN]);
  const [brush, setBrush] = useState(1);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<SavedRange[] | null>(null); // null until the list has loaded
  const [name, setName] = useState('');

  const refresh = () => user && listRanges().then(setSaved).catch((e) => setErr(e.message));
  // Another account (or none): never show the previous account's list while the new one loads.
  useEffect(() => { setSaved(null); }, [user?.id]);
  useEffect(() => { refresh(); }, [user]);

  const loadPreset = (p: Position) => { setPos(p); setRange([...RFI_RANGES[p]]); };

  return (
    <div className="two-col">
      <div>
        <div className="row">
          {POSITIONS.map((p) => (
            <button key={p} className={p === pos ? 'active' : ''} onClick={() => loadPreset(p)}>{p} RFI</button>
          ))}
        </div>
        <RangeGrid range={range} onPaint={(i) => setRange((r) => { const n = [...r]; n[i] = brush; return n; })} />
        <p className="muted small">
          {rangePercent(range).toFixed(1)}% combos · kéo chuột để tô với tần suất brush. Preset là range xấp xỉ 6-max 100bb (không phải output solver chính xác). Giả định: open {OPEN_SIZE.UTG}bb; SB chơi raise-or-fold (không limp), open {OPEN_SIZE.SB}bb.
        </p>
      </div>
      <div className="panel">
        <h3>Brush</h3>
        <div className="row">
          {[1, 0.75, 0.5, 0.25, 0].map((b) => (
            <button key={b} className={b === brush ? 'active' : ''} onClick={() => setBrush(b)}>{b * 100}%</button>
          ))}
        </div>
        <h3>Import / Export</h3>
        <textarea rows={5} value={text} placeholder="22+, A2s+, KTs+, AJo+, A5o:0.5" onChange={(e) => setText(e.target.value)} />
        <div className="row">
          <button onClick={() => { try { setRange(parseRange(text)); setErr(''); } catch (e) { setErr((e as Error).message); } }}>Import</button>
          <button onClick={() => setText(rangeToString(range))}>Export</button>
          <button onClick={() => setRange(new Array(169).fill(0))}>Clear</button>
        </div>
        {err && <p className="error">{err}</p>}
        <h3>Range đã lưu</h3>
        {!user ? <p className="muted small">Đăng nhập để lưu range vào database.</p> : (
          <>
            <div className="row">
              <input placeholder="Tên range" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
              <button disabled={!name} title={name ? undefined : 'Nhập tên range để lưu'} onClick={() => saveRange(name, range).then(() => { setName(''); refresh(); }).catch((e) => setErr(e.message))}>Lưu</button>
            </div>
            {saved?.length === 0 && <p className="muted small">Chưa có range đã lưu</p>}
            <ul className="list">
              {saved?.map((s) => (
                <li key={s.id}>
                  <button className="link" onClick={() => setRange(s.data)}>{s.name}</button>
                  <span className="muted small"> {rangePercent(s.data).toFixed(1)}%</span>
                  <button className="link danger" onClick={() => deleteRange(s.id).then(refresh).catch((e) => setErr(e.message))}>xoá</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
