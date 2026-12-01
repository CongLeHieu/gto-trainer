import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { RangeGrid } from './RangeGrid';
import { POSITIONS, Position, RFI_RANGES } from '../lib/presets';
import { HAND_CLASSES, classOf } from '../lib/hands';
import { RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { drillStats, saveDrill } from '../lib/db';

interface Spot { pos: Position; cards: [number, number]; cls: number }

function deal(enabled: Position[]): Spot {
  const pos = enabled[(Math.random() * enabled.length) | 0];
  const a = (Math.random() * 52) | 0;
  let b: number;
  do b = (Math.random() * 52) | 0; while (b === a);
  return { pos, cards: [a, b], cls: classOf(a, b) };
}

function Card({ c }: { c: number }) {
  const s = suitOf(c);
  return <span className={'card s' + s}>{RANKS[rankOf(c)]}{SUIT_SYMBOLS[s]}</span>;
}

type Stat = { total: number; correct: number };

export function TrainerTab({ user }: { user: User | null }) {
  const [enabled, setEnabled] = useState<Position[]>([...POSITIONS]);
  const [spot, setSpot] = useState<Spot>(() => deal([...POSITIONS]));
  const [answer, setAnswer] = useState<{ action: string; freq: number; correct: boolean } | null>(null);
  const [session, setSession] = useState<Stat>({ total: 0, correct: 0 });
  const [history, setHistory] = useState<{ position: string; total: number; correct: number }[]>([]);

  useEffect(() => { if (user) drillStats().then(setHistory).catch(() => {}); }, [user, session.total]);

  const freq = RFI_RANGES[spot.pos][spot.cls];

  const act = (action: 'raise' | 'fold') => {
    if (answer) return;
    const f = action === 'raise' ? freq : 1 - freq;
    // Mixed spots (>=25% frequency for the chosen action) count as correct.
    const correct = f >= 0.25;
    setAnswer({ action, freq: f, correct });
    setSession((s) => ({ total: s.total + 1, correct: s.correct + (correct ? 1 : 0) }));
    saveDrill({ position: spot.pos, hand: HAND_CLASSES[spot.cls].label, action, correct_freq: f, correct }).catch(() => {});
  };

  const next = () => { setAnswer(null); setSpot(deal(enabled.length ? enabled : [...POSITIONS])); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'r') act('raise');
      else if (e.key === 'f') act('fold');
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (answer) next(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="two-col">
      <div className="panel">
        <div className="row small">
          {POSITIONS.map((p) => (
            <label key={p}>
              <input type="checkbox" checked={enabled.includes(p)}
                onChange={(e) => setEnabled(e.target.checked ? [...enabled, p] : enabled.filter((x) => x !== p))} /> {p}
            </label>
          ))}
        </div>
        <h2>Bạn ở <b>{spot.pos}</b>, mọi người fold tới bạn. 100bb.</h2>
        <div className="hand"><Card c={spot.cards[0]} /><Card c={spot.cards[1]} /></div>
        <div className="row">
          <button className="primary" disabled={!!answer} onClick={() => act('raise')}>Raise (R)</button>
          <button disabled={!!answer} onClick={() => act('fold')}>Fold (F)</button>
          {answer && <button onClick={next}>Tiếp (Space)</button>}
        </div>
        {answer && (
          <p className={answer.correct ? 'ok' : 'error'}>
            {answer.correct ? '✓ Đúng' : '✗ Sai'} — {HAND_CLASSES[spot.cls].label} ở {spot.pos}: raise {(freq * 100).toFixed(0)}% / fold {((1 - freq) * 100).toFixed(0)}%
          </p>
        )}
        <p className="small">Phiên này: {session.correct}/{session.total} {session.total > 0 && `(${((session.correct / session.total) * 100).toFixed(0)}%)`}</p>
        {user ? (
          history.length > 0 && (
            <table className="small">
              <thead><tr><th>Vị trí</th><th>Tổng</th><th>Chính xác</th></tr></thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.position}><td>{h.position}</td><td>{h.total}</td><td>{((h.correct / h.total) * 100).toFixed(0)}%</td></tr>
                ))}
              </tbody>
            </table>
          )
        ) : <p className="muted small">Đăng nhập để lưu lịch sử luyện tập.</p>}
      </div>
      <div>{answer && <RangeGrid range={RFI_RANGES[spot.pos]} highlight={spot.cls} />}</div>
    </div>
  );
}
