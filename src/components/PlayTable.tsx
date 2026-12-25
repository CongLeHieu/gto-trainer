// The hand against a bot on screen, shared by the single hands (PlayBot.tsx) and the mini-tournament (PlayMini.tsx): the table with the
// player's options, the review with the grades, and the keyboard.
import { ReactNode, useEffect, useRef } from 'react';
import './playBot.css';
import { useGlossaryOpen } from './beginner';
import { Card } from './Card';
import { GradeBadge } from './GradeBadge';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { useSettingsDialogOpen } from './TournamentSettings';
import { cardToString } from '../lib/cards';
import { positionLabels } from '../lib/chips';
import { isGood } from '../lib/drill';
import { fmtBb, signed } from '../lib/format';
import { isFlawed } from '../lib/play/bots';
import { ExploitGrade, PlayDecision, PlayStreet, PlayView, Who } from '../lib/play/playHand';
import { rareChoice, botPlay, deviation, handText, mainGrade, NO_GRADE_TEXT } from '../lib/play/review';
import { playGame } from '../lib/play/spots';
import { pctRow } from '../lib/preflopStudy';

export const STREET_LABELS: Record<PlayStreet, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const NAMES: Record<Who, string> = { hero: 'Bạn', bot: 'Bot' };
const bb = (x: number) => `${fmtBb(Math.round(x * 10) / 10)}bb`;

/** Keys of the options: F fold, C check / call, the others by their number (which works for all). */
const KEYS: Partial<Record<PlayDecision['options'][number]['kind'], string>> = { fold: 'F', check: 'C', call: 'C' };

/**
 * The keyboard of a table: the options by letter or number, Space / Enter for the next hand. `next`: how to go on once the hand is
 * over, null when there is nothing to deal.
 */
export function usePlayKeys<S extends { view: PlayView | null }>(get: () => S, act: (i: number) => void, next: (s: S) => (() => void) | null): void {
  const blocked = useSettingsDialogOpen(), reading = useGlossaryOpen();
  const now = useRef({ off: false, act, next });
  now.current = { off: blocked || reading, act, next };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (now.current.off || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const st = get(), v = st.view;
      const go = e.key === ' ' || e.key === 'Enter';
      if (e.key === ' ' && v && !isNative(t)) e.preventDefault();
      if (e.repeat || !v) return;
      const deal = go && v.status === 'done' && !isNative(t) ? now.current.next(st) : null;
      if (deal) { e.preventDefault(); deal(); return; }
      if (!v.ask) return;
      const digit = /^[1-9]$/.test(e.key) ? +e.key - 1 : v.ask.options.findIndex((o) => KEYS[o.kind] === e.key.toUpperCase());
      if (digit >= 0 && digit < v.ask.options.length) now.current.act(digit);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [get]);
}

const cardsText = (cards: readonly number[]) => cards.map(cardToString).join(' ');

/**
 * The hand on the table: both seats, the board, what happened, the player's options and, when it is over, the outcome.
 * `behind`: chips (bb) a player has beyond the stack in play.
 */
export function HandTable({ v, dealing, act, next, behind }: {
  v: PlayView; dealing: boolean; act: (i: number) => void; next: { go: () => void; label: ReactNode } | null; behind?: Record<Who, number>;
}) {
  const ref = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const labels = positionLabels(playGame(v.spot).n);
  const done = v.status === 'done';
  // the focus stays in the hand when the buttons go; its end gives the focus to "Ván tiếp"
  useEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, [v.log.length]);
  useEffect(() => { if (done && mayTakeFocus(document.activeElement)) button.current?.focus({ preventScroll: true }); }, [done]);
  const seat = (w: Who) => {
    const p = v[w], open = w === 'hero' || done;
    const own = v.log.filter((d) => d.who === w), last = own[own.length - 1];
    return (
      <div className={`dr-seat pb-seat${w === 'hero' ? ' dr-hero' : ''}`}>
        <span className="pb-name"><b>{NAMES[w]} · {labels[p.seat]}</b><span>còn {bb(v.stack[w] + (behind?.[w] ?? 0))}</span></span>
        <span className="pb-cards" role="img" aria-label={open ? cardsText(p.cards) : 'bài úp'}>
          {open ? p.cards.map((c) => <Card key={c} c={c} />) : [0, 1].map((i) => <span key={i} className="card pb-back" />)}
        </span>
        <span className="dr-act">{v.bet[w] > 0 && !done ? `đang đặt ${bb(v.bet[w])}` : last && last.street === v.street ? last.options[last.chosen].label : '\u00a0'}</span>
      </div>
    );
  };
  const streets = (['preflop', 'flop', 'turn', 'river'] as const).map((s) => [s, v.log.filter((d) => d.street === s)] as const).filter(([, ds]) => ds.length > 0);
  return (
    <div className="dr-spot pb-table" ref={ref} tabIndex={-1} role="group" aria-label="Ván bài" aria-busy={v.status === 'think'}>
      {seat('bot')}
      <div className="pb-middle">
        <div className="pb-board" role="img" aria-label={v.board.length ? `Board ${cardsText(v.board)}` : 'Chưa có flop'}>
          {[0, 1, 2, 3, 4].map((i) => (v.board[i] === undefined ? <span key={i} className="card pb-slot" /> : <Card key={i} c={v.board[i]} />))}
        </div>
        <p className="pb-pot">Pot <b>{bb(v.pot)}</b></p>
      </div>
      {seat('hero')}
      <ul className="small pb-log" aria-label="Diễn biến">
        {streets.map(([s, ds]) => <li key={s}><b>{STREET_LABELS[s]}</b> {ds.map((d) => `${NAMES[d.who]} ${d.options[d.chosen].label}${d.options.length === 1 ? ' (tự động)' : ''}`).join(', ')}</li>)}
      </ul>
      <div className={`pb-do${done && !next ? ' pb-last' : ''}`}>
        {v.ask && (
          <>
            <p className="dr-prompt" role="status">{STREET_LABELS[v.ask.street]}, pot {bb(v.ask.pot)}. {v.ask.options.some((o) => o.kind === 'call') ? `Bạn cần thêm ${bb(v.ask.toCall)} để theo.` : 'Đến lượt bạn.'}</p>
            <div className="row dr-actions">
              {v.ask.options.map((o, i) => (
                <button key={o.label} className={`pfd-act pfd-${o.kind === 'bet' ? 'raise' : o.kind === 'check' ? 'fold' : o.kind}`} onClick={() => act(i)}>
                  {o.label}{o.kind === 'bet' && <span className="small"> {Math.round((100 * o.adds) / v.ask!.pot)}%</span>} <span className="kbd">({KEYS[o.kind] ?? i + 1})</span>
                </button>
              ))}
            </div>
          </>
        )}
        {v.status === 'think' && <p className="muted dr-prompt" role="status">{v.board.length > 3 ? 'Bot đang tính (vài giây)…' : 'Bot đang nghĩ…'}</p>}
        {done && (
          <>
            <Outcome v={v} />
            {next && <div className="row"><button className="primary" ref={button} disabled={dealing} onClick={next.go}>{next.label}</button></div>}
          </>
        )}
      </div>
    </div>
  );
}

function Outcome({ v }: { v: PlayView }) {
  const r = v.result!;
  const made = (w: Who) => handText([...v[w].cards, ...v.board]);
  const flawed = isFlawed(v.opponent);
  const grades = v.log.flatMap((d) => { const x = mainGrade(v.opponent, d); return x?.grade && x.loss ? [{ d, grade: x.grade, lost: x.loss[d.chosen] }] : []; });
  const worst = grades.filter((x) => !isGood(x.grade)).sort((a, b) => b.lost - a.lost)[0];
  return (
    <p className="pb-outcome" role="status">
      <b>{r.winner === null ? 'Chia pot' : r.winner === 'hero' ? 'Bạn thắng' : 'Bot thắng'} ({signed(r.net, 1)}bb)</b>
      {r.end === 'showdown' ? <>. Bạn: {made('hero')}. Bot: {made('bot')}.</> : <>. {r.winner === 'hero' ? 'Bot' : 'Bạn'} fold.</>}
      {grades.length > 0 && <> EV mất {(flawed ? r.exploitLost : r.lost).toFixed(2)}bb{flawed && ' so với cách khai thác tốt nhất'} trong {grades.length} quyết định được chấm.</>}
      {worst && <> Tốn nhất: {STREET_LABELS[worst.d.street].toLowerCase()} {worst.d.options[worst.d.chosen].label} (−{worst.lost.toFixed(2)}bb).</>}
    </p>
  );
}

const lossText = (x: number) => (x < 0.005 ? 'tốt nhất' : `−${x.toFixed(2)}bb`);

/** Why a decision misses a grade: one of the two reasons is enough, they are mostly the same. */
const noGradeText = (d: PlayDecision) => { const why = d.noGrade ?? d.exploit?.noGrade; return why && NO_GRADE_TEXT[why]; };

/** Badge and EV lost of a graded choice. */
function Lost({ d, g }: { d: PlayDecision; g: Pick<ExploitGrade, 'grade' | 'loss'> }) {
  if (!g.grade || !g.loss) return null;
  const x = g.loss[d.chosen];
  return (
    <>
      <GradeBadge grade={g.grade} />
      {x >= 0.005 && <span className="small">mất {x.toFixed(2)}bb{d.street !== 'preflop' && ` (${Math.max(1, Math.round((100 * x) / d.pot))}% pot)`}</span>}
    </>
  );
}

/** Every decision of the hand: what was played, how often the solver plays each option with that hand, what it loses. */
export function HandReview({ v }: { v: PlayView }) {
  const flawed = isFlawed(v.opponent);
  return (
    <div className="panel pb-review">
      <h3>Xem lại ván</h3>
      <ol>
        {v.log.map((d, i) => {
          if (d.options.length === 1) return null; // automatic checks: in the log beside the table
          const share = d.freq && pctRow(d.freq), played = d.played && pctRow(d.played);
          const other = deviation(d);
          const tag = d.who === 'bot' ? botPlay(v.log, i) : null;
          return (
            <li key={i} className={`pb-step pb-${d.who}${['mistake', 'blunder'].includes(mainGrade(v.opponent, d)?.grade ?? '') ? ' pb-bad' : ''}`}>
              <p>
                <span className="muted small">{STREET_LABELS[d.street]}</span> <b>{NAMES[d.who]}: {d.options[d.chosen].label}</b>{' '}
                {tag && <span className="pb-tag">{tag}</span>}
                {!flawed && <Lost d={d} g={d} />}
              </p>
              {flawed && d.exploit && (
                <p className="pb-two">
                  <span><span className="muted small">Khai thác</span> {d.exploit.grade ? <Lost d={d} g={d.exploit} /> : <span className="muted small">không chấm</span>}</span>
                  <span><span className="muted small">GTO</span> {d.grade ? <Lost d={d} g={d} /> : <span className="muted small">không chấm</span>}</span>
                </p>
              )}
              {d.who === 'hero' && noGradeText(d) && <p className="muted small">{noGradeText(d)}.</p>}
              {!flawed && rareChoice(d) && <p className="small">Solver gần như không chơi cách này, nhưng EV mất rất ít.</p>}
              {other && <p className="small">Trước bot này tốt nhất là <b>{d.options[other.exploit].label}</b>, còn solver thường {d.options[other.solver].label}{other.mixed && ' (cũng có lúc chơi như cách khai thác)'}. {other.waits ? 'Chơi chậm ở đây lời hơn vì bot sẽ mắc lỗi nhiều hơn khi ván đi tiếp.' : `Điểm yếu của bot: ${v.opponent.weakness}`}</p>}
              <p className="small muted pb-mix">
                {d.options.map((o, k) => (
                  <span key={o.label} className={k === d.chosen ? 'pb-chosen' : undefined}>
                    {o.label}{played ? ` ${played[k]}%${share && share[k] !== played[k] ? ` (solver ${share[k]}%)` : ''}` : share ? ` ${share[k]}%` : ''}
                    {d.who === 'hero' && (flawed ? d.exploit?.loss && ` (khai thác ${lossText(d.exploit.loss[k])})` : d.loss && ` (${lossText(d.loss[k])})`)}
                  </span>
                ))}
              </p>
              {d.equity !== undefined && <p className="small muted">Equity đầu {STREET_LABELS[d.street].toLowerCase()} so với cả range {d.who === 'hero' ? 'của bot' : 'của bạn'}: {Math.round(100 * d.equity)}%.</p>}
            </li>
          );
        })}
      </ol>
      <p className="muted small">
        {flawed
          ? 'Ở lượt của bạn, số % là tần suất của solver với đúng tay đó, trong ngoặc là EV mất so với cách khai thác tốt nhất. Ở lượt của bot, số % là tần suất thật của bot này.'
          : 'Số % là tần suất solver chọn mỗi hành động với đúng tay đó. Số trong ngoặc là EV mất so với hành động tốt nhất.'}
      </p>
    </div>
  );
}
