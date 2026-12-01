import { useState } from 'react';
import { compute } from '../lib/compute';
import { parseCards } from '../lib/cards';
import { parseRange } from '../lib/hands';
import type { EquityResult, Player } from '../lib/equity';

/** Input is either exact cards ("AsKd") or a range ("QQ+, AKs"). */
function toPlayer(s: string): Player {
  const t = s.trim();
  if (/^([2-9TJQKA][cdhs]){2}$/i.test(t.replace(/\s/g, ''))) return { cards: parseCards(t) as [number, number] };
  return { range: parseRange(t) };
}

export function EquityTab() {
  const [inputs, setInputs] = useState(['AsKs', 'QQ+, AKo, AQs']);
  const [board, setBoard] = useState('');
  const [res, setRes] = useState<EquityResult | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setErr(''); setBusy(true);
    try {
      const players = inputs.filter((s) => s.trim()).map(toPlayer);
      const b = board.trim() ? parseCards(board) : [];
      if (b.length > 5) throw new Error('Board tối đa 5 lá');
      setRes(await compute<EquityResult>({ kind: 'equity', players, board: b, dead: [], samples: 100000 }));
    } catch (e) { setErr((e as Error).message); setRes(null); }
    setBusy(false);
  };

  return (
    <div className="panel narrow">
      <p className="muted small">Mỗi người chơi: bài cụ thể (<code>AsKs</code>) hoặc range (<code>TT+, AQs+, AKo</code>). Monte Carlo 100k mẫu.</p>
      {inputs.map((v, i) => (
        <div className="row" key={i}>
          <label className="lbl">P{i + 1}</label>
          <input className="grow" value={v} onChange={(e) => setInputs(inputs.map((x, j) => (j === i ? e.target.value : x)))} />
          <span className="eq">{res && res.equity[i] !== undefined ? (res.equity[i] * 100).toFixed(2) + '%' : ''}</span>
          {inputs.length > 2 && <button className="link danger" onClick={() => setInputs(inputs.filter((_, j) => j !== i))}>×</button>}
        </div>
      ))}
      <div className="row">
        <label className="lbl">Board</label>
        <input className="grow" placeholder="Ah7d2c" value={board} onChange={(e) => setBoard(e.target.value)} />
      </div>
      <div className="row">
        {inputs.length < 6 && <button onClick={() => setInputs([...inputs, ''])}>+ Người chơi</button>}
        <button className="primary" disabled={busy} onClick={run}>{busy ? 'Đang tính…' : 'Tính equity'}</button>
      </div>
      {err && <p className="error">{err}</p>}
      {res && <p className="muted small">{res.samples.toLocaleString()} mẫu · win/tie: {res.win.map((w, i) => `${(w * 100).toFixed(1)}/${(res.tie[i] * 100).toFixed(1)}`).join(' · ')}</p>}
    </div>
  );
}
