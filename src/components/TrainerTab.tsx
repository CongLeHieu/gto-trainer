import { Suspense, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { RangeGrid } from './RangeGrid';
import { OPEN_SIZE, POSITIONS, Position, RFI_RANGES } from '../lib/presets';
import { HAND_CLASSES, classOf } from '../lib/hands';
import { dealCards, grade, Grade } from '../lib/trainer';
import { RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { drillStats, saveDrill } from '../lib/db';
import { useSettingsDialogOpen } from './TournamentSettings';
import { CONTROL, TEXT_ENTRY } from './keys';
import { lazyRetry } from './lazyRetry';
import { moduleStore } from './moduleStore';

// Tournament drill (B-6): own chunk (drill engine, table view, history), loaded when the mode is shown.
const DrillTab = lazyRetry(() => import('./DrillTab').then((m) => ({ default: m.DrillTab })));

type Mode = 'drill' | 'rfi';
const MODES: [Mode, string][] = [['drill', 'Drill giải đấu (push/fold)'], ['rfi', 'Preflop RFI (cash, cũ)']];
/** Chosen mode, kept while the tab is unmounted. */
const modeStore = moduleStore({ mode: 'drill' as Mode });

/** Trainer tab: the tournament drill (default) or the old preflop RFI drill. */
export function TrainerTab({ user }: { user: User | null }) {
  const { mode } = modeStore.use();
  return (
    <div>
      <div className="row" role="group" aria-label="Chế độ luyện tập">
        {MODES.map(([m, l]) => (
          <button key={m} className={mode === m ? 'active' : ''} aria-pressed={mode === m} onClick={() => modeStore.set({ mode: m })}>{l}</button>
        ))}
      </div>
      {mode === 'drill'
        ? <Suspense fallback={<p className="muted">Đang tải…</p>}><DrillTab user={user} /></Suspense>
        : <RfiDrill user={user} />}
    </div>
  );
}

interface Spot { pos: Position; cards: [number, number]; cls: number }

// About half of the deals come from hands near the range boundary (see lib/trainer.ts).
function deal(enabled: Position[]): Spot {
  const pos = enabled[(Math.random() * enabled.length) | 0];
  const cards = dealCards(RFI_RANGES[pos]);
  return { pos, cards, cls: classOf(cards[0], cards[1]) };
}

/** Severity note shown after the frequencies (severe ones are bold). */
const VERDICT_NOTE: Record<Grade['verdict'], string> = {
  correct: '',
  mixed: ' · Spot mix: cả hai hành động đều chấp nhận được.',
  minor: ' · Lỗi nhẹ: hand sát biên range.',
  severe: ' · Lỗi nặng: hành động này không bao giờ đúng với hand ở xa biên range.',
};


function Card({ c }: { c: number }) {
  const s = suitOf(c);
  return <span className={'card s' + s}>{RANKS[rankOf(c)]}{SUIT_SYMBOLS[s]}</span>;
}

type Stat = { total: number; correct: number };

/** The old preflop RFI drill (approximate 6-max 100bb cash ranges). */
function RfiDrill({ user }: { user: User | null }) {
  const [enabled, setEnabled] = useState<Position[]>([...POSITIONS]);
  const [spot, setSpot] = useState<Spot>(() => deal([...POSITIONS]));
  const [answer, setAnswer] = useState<({ action: string } & Grade) | null>(null);
  const [session, setSession] = useState<Stat>({ total: 0, correct: 0 });
  const [history, setHistory] = useState<{ position: string; total: number; correct: number }[]>([]);
  const [dbErr, setDbErr] = useState('');
  const uid = user?.id;
  const uidRef = useRef(uid);

  // Load the per-position stats once per signed-in user; later answers are added locally.
  useEffect(() => {
    uidRef.current = uid;
    setHistory([]); setDbErr('');
    if (!uid) return;
    let cancelled = false; // drop the response if the user changed meanwhile
    drillStats()
      .then((h) => { if (!cancelled) setHistory(h); })
      .catch((e) => { if (!cancelled) setDbErr(`Không tải được thống kê: ${e.message}`); });
    return () => { cancelled = true; };
  }, [uid]);

  const act = (action: 'raise' | 'fold') => {
    if (answer) return;
    const g = grade(RFI_RANGES[spot.pos], spot.cls, action);
    setAnswer({ action, ...g });
    setSession((s) => ({ total: s.total + 1, correct: s.correct + (g.correct ? 1 : 0) }));
    if (!uid) return;
    const { pos } = spot;
    saveDrill({ position: pos, hand: HAND_CLASSES[spot.cls].label, action, correct_freq: g.freq, correct: g.correct })
      .then((saved) => {
        setDbErr('');
        if (!saved || uidRef.current !== uid) return;
        const add = (h: Stat) => ({ total: h.total + 1, correct: h.correct + (g.correct ? 1 : 0) });
        setHistory((hs) => (hs.some((h) => h.position === pos)
          ? hs.map((h) => (h.position === pos ? { ...h, ...add(h) } : h))
          : [...hs, { position: pos, ...add({ total: 0, correct: 0 }) }]));
      })
      .catch((e) => setDbErr(`Không lưu được kết quả: ${e.message}`));
  };

  const next = () => { setAnswer(null); setSpot(deal(enabled.length ? enabled : [...POSITIONS])); };

  // One listener for the component's lifetime; it always calls the latest render's handlers.
  // A modal dialog (the tournament settings) blocks the page behind it.
  const blocked = useSettingsDialogOpen();
  const keys = useRef({ act, next, answered: false, blocked });
  keys.current = { act, next, answered: !!answer, blocked };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      const h = keys.current;
      if (h.blocked || e.ctrlKey || e.metaKey || e.altKey || e.repeat || t?.closest?.(TEXT_ENTRY)) return;
      const k = e.key.toLowerCase();
      if (k === 'r') h.act('raise');
      else if (k === 'f') h.act('fold');
      else if ((e.key === ' ' || e.key === 'Enter') && !t?.closest?.(CONTROL)) { e.preventDefault(); if (h.answered) h.next(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
          Raise = open {OPEN_SIZE[spot.pos]}bb{spot.pos === 'SB' && ' (SB chơi raise-or-fold, không limp)'}. Range tham khảo là xấp xỉ 6-max 100bb, không phải output solver chính xác.
        </p>
        <div className="hand"><Card c={spot.cards[0]} /><Card c={spot.cards[1]} /></div>
        <div className="row">
          <button className="primary" disabled={!!answer} onClick={() => act('raise')}>Raise (R)</button>
          <button disabled={!!answer} onClick={() => act('fold')}>Fold (F)</button>
          {answer && <button onClick={next}>Tiếp (Space)</button>}
        </div>
        {answer && (
          <p className={answer.correct ? 'ok' : 'error'}>
            {answer.correct ? '✓ Đúng' : '✗ Sai'} — {HAND_CLASSES[spot.cls].label} ở {spot.pos}: raise {(answer.raise * 100).toFixed(0)}% / fold {((1 - answer.raise) * 100).toFixed(0)}%
            <span className={answer.verdict === 'severe' ? 'severe' : undefined}>{VERDICT_NOTE[answer.verdict]}</span>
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
