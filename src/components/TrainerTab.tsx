import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { RangeGrid } from './RangeGrid';
import { POSITIONS, Position, RFI_RANGES } from '../lib/presets';
import { HAND_CLASSES, classOf } from '../lib/hands';
import { dealCards, grade, Grade } from '../lib/trainer';
import { RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { drillStats, saveDrill } from '../lib/db';

interface Spot { pos: Position; cards: [number, number]; cls: number }

// About half of the deals come from hands near the range boundary (see lib/trainer.ts).
function deal(enabled: Position[]): Spot {
  const pos = enabled[(Math.random() * enabled.length) | 0];
  const cards = dealCards(RFI_RANGES[pos]);
  return { pos, cards, cls: classOf(cards[0], cards[1]) };
}

/** Severity note shown after the frequencies. */
const VERDICT_NOTE: Record<Grade['verdict'], string> = {
  correct: '',
  mixed: ' · Spot mix: cả hai hành động đều chấp nhận được.',
  minor: ' · Lỗi nhẹ: hand sát biên range.',
  severe: ' · Lỗi nặng: hành động này không bao giờ đúng với hand ở xa biên range.',
};

/** Text-entry targets where single-letter shortcuts must not fire (checkboxes/buttons are fine). */
function isTextTarget(t: EventTarget | null): boolean {
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLElement && t.isContentEditable) return true;
  return t instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range'].includes(t.type);
}

/** Focused controls (checkbox, button…) keep their native Space/Enter activation. */
function isControlTarget(t: EventTarget | null): boolean {
  return t instanceof HTMLInputElement || t instanceof HTMLButtonElement;
}

function Card({ c }: { c: number }) {
  const s = suitOf(c);
  return <span className={'card s' + s}>{RANKS[rankOf(c)]}{SUIT_SYMBOLS[s]}</span>;
}

type Stat = { total: number; correct: number };

export function TrainerTab({ user }: { user: User | null }) {
  const [enabled, setEnabled] = useState<Position[]>([...POSITIONS]);
  const [spot, setSpot] = useState<Spot>(() => deal([...POSITIONS]));
  const [answer, setAnswer] = useState<({ action: string } & Grade) | null>(null);
  const [session, setSession] = useState<Stat>({ total: 0, correct: 0 });
  const [history, setHistory] = useState<{ position: string; total: number; correct: number }[]>([]);
  const [dbErr, setDbErr] = useState('');
  const statsReq = useRef(0); // only the latest stats response is applied

  const refreshStats = () => {
    const id = ++statsReq.current;
    drillStats()
      .then((h) => { if (id === statsReq.current) setHistory(h); })
      .catch((e) => { if (id === statsReq.current) setDbErr(`Không tải được thống kê: ${e.message}`); });
  };
  useEffect(() => {
    if (user) refreshStats();
    else { statsReq.current++; setHistory([]); setDbErr(''); } // drop in-flight responses for the old user
  }, [user]);

  const freq = RFI_RANGES[spot.pos][spot.cls];

  const act = (action: 'raise' | 'fold') => {
    if (answer) return;
    // Mixed spots (>=25% frequency for the chosen action) count as correct.
    const g = grade(RFI_RANGES[spot.pos], spot.cls, action);
    setAnswer({ action, ...g });
    setSession((s) => ({ total: s.total + 1, correct: s.correct + (g.correct ? 1 : 0) }));
    if (!user) return;
    // Refresh the stats only after the insert has landed, so the table includes this answer.
    saveDrill({ position: spot.pos, hand: HAND_CLASSES[spot.cls].label, action, correct_freq: g.freq, correct: g.correct })
      .then((saved) => { setDbErr(''); if (saved) refreshStats(); })
      .catch((e) => setDbErr(`Không lưu được kết quả: ${e.message}`));
  };

  const next = () => { setAnswer(null); setSpot(deal(enabled.length ? enabled : [...POSITIONS])); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTextTarget(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'r') act('raise');
      else if (k === 'f') act('fold');
      else if ((e.key === ' ' || e.key === 'Enter') && !isControlTarget(e.target)) { e.preventDefault(); if (answer) next(); }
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
        <h2>
          {spot.pos === 'UTG' ? <>Bạn mở đầu (first in) ở <b>UTG</b>.</> : <>Bạn ở <b>{spot.pos}</b>, mọi người fold tới bạn.</>} 100bb.
        </h2>
        <p className="muted small">
          Raise = open {spot.pos === 'SB' ? '3bb (SB chơi raise-or-fold, không limp)' : '2.5bb'}. Range tham khảo là xấp xỉ 6-max 100bb, không phải output solver chính xác.
        </p>
        <div className="hand"><Card c={spot.cards[0]} /><Card c={spot.cards[1]} /></div>
        <div className="row">
          <button className="primary" disabled={!!answer} onClick={() => act('raise')}>Raise (R)</button>
          <button disabled={!!answer} onClick={() => act('fold')}>Fold (F)</button>
          {answer && <button onClick={next}>Tiếp (Space)</button>}
        </div>
        {answer && (
          <p className={answer.correct ? 'ok' : 'error'}>
            {answer.correct ? '✓ Đúng' : '✗ Sai'} — {HAND_CLASSES[spot.cls].label} ở {spot.pos}: raise {(freq * 100).toFixed(0)}% / fold {((1 - freq) * 100).toFixed(0)}%
            {answer.verdict === 'severe' ? <b>{VERDICT_NOTE.severe}</b> : VERDICT_NOTE[answer.verdict]}
          </p>
        )}
        {dbErr && <p className="error small">{dbErr}</p>}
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
