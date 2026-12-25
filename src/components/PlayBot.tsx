// "Đấu bot" (T-11a, docs/BOTS.md): one heads-up hand at a time against the GTO bot, preflop to river, then the review:
// the bot's cards, its frequencies, and the EV every choice of the player lost. The hand itself is lib/play/playHand.ts.
import { useEffect, useRef } from 'react';
import './playBot.css';
import { useGlossaryOpen } from './beginner';
import { Card } from './Card';
import { GradeBadge } from './GradeBadge';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { act, dealHand, playStore, resetTotals, Seat, setConfig } from './playBotRun';
import { useSettingsDialogOpen } from './TournamentSettings';
import { cardToString } from '../lib/cards';
import { positionLabels } from '../lib/chips';
import { GRADE_LABELS, GRADES, isGood } from '../lib/drill';
import { fmtBb, signed } from '../lib/format';
import { PlayDecision, PlayStreet, PlayView, POT_LIMITS, THIN_SHARE, Who } from '../lib/play/playHand';
import { botPlay, handText, NO_GRADE_TEXT } from '../lib/play/review';
import { FLOPS_PER_POT, PLAY_SPOTS } from '../lib/play/spots';
import { pctRow } from '../lib/preflopStudy';

const LABELS = positionLabels(9);
const STREET_LABELS: Record<PlayStreet, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const SEATS: readonly (readonly [Seat, string])[] = [['random', 'Ngẫu nhiên'], ['opener', 'Người open'], ['bb', 'BB (bot open)']];
const NAMES: Record<Who, string> = { hero: 'Bạn', bot: 'Bot' };
const bb = (x: number) => `${fmtBb(Math.round(x * 10) / 10)}bb`;

/** Keys of the options: F fold, C check / call, the others by their number (which works for all). */
const KEYS: Partial<Record<PlayDecision['options'][number]['kind'], string>> = { fold: 'F', check: 'C', call: 'C' };

export function PlayBot() {
  const st = playStore.use();
  const { config, view, error, dealing, totals } = st;
  const spot = PLAY_SPOTS.find((s) => s.id === config.spot)!;

  const blocked = useSettingsDialogOpen(), reading = useGlossaryOpen();
  const off = useRef(false);
  off.current = blocked || reading;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (off.current || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const v = playStore.get().view;
      const go = e.key === ' ' || e.key === 'Enter';
      if (e.key === ' ' && v && !isNative(t)) e.preventDefault();
      if (e.repeat || !v) return;
      if (go && v.status === 'done' && !isNative(t)) { e.preventDefault(); void dealHand(); return; }
      if (!v.ask) return;
      const digit = /^[1-9]$/.test(e.key) ? +e.key - 1 : v.ask.options.findIndex((o) => KEYS[o.kind] === e.key.toUpperCase());
      if (digit >= 0 && digit < v.ask.options.length) act(digit);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const seatLabel = (v: Seat) => (v === 'opener' ? `${LABELS[spot.opener]} (bạn open)` : SEATS.find(([x]) => x === v)![1]);
  const setup = (
    <div className="field-row pb-config">
      <label className="field">Bàn đấu
        <select value={config.spot} onChange={(e) => setConfig({ spot: e.target.value })}>
          {PLAY_SPOTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="field">Bạn ngồi
        <select value={config.seat} onChange={(e) => setConfig({ seat: e.target.value as Seat })}>
          {SEATS.map(([v]) => <option key={v} value={v}>{seatLabel(v)}</option>)}
        </select>
      </label>
    </div>
  );
  return (
    <div className="two-col drill">
      <div className="panel">
        <h2>Đấu bot GTO</h2>
        {view ? (
          <details className="pb-setup">
            <summary className="small">{spot.label} · {seatLabel(config.seat)} (đổi)</summary>
            {setup}
            <p className="muted small">Lựa chọn mới dùng từ ván sau.</p>
          </details>
        ) : (
          <>
            <p className="muted small">
              Chơi trọn một ván tay đôi, từ preflop tới river. Bot đánh theo tần suất của solver (có cả bluff và call nhẹ), không nhìn bài của bạn.
              Hết ván bạn xem được bài của bot và điểm từng quyết định.
            </p>
            {setup}
            {!error && <button className="primary dr-start" disabled={dealing} onClick={() => void dealHand()}>{dealing ? 'Đang chia bài…' : 'Chia bài'}</button>}
          </>
        )}
        {error && <p className="warn" role="alert">{error}. <button className="link" onClick={() => void dealHand()}>Chia ván mới</button></p>}
        {view && !error && <Table key={view.seed} v={view} dealing={dealing} />}
      </div>
      <div>
        {view?.status === 'done' && <Review v={view} />}
        <div className="panel">
          <h3>Tổng kết (trên máy này)</h3>
          {totals.hands === 0 ? <p className="muted small">Chưa có ván nào.</p> : (
            <>
              <p className="small">
                <b>{totals.hands}</b> ván · thắng/thua <b>{signed(totals.net, 1)}bb</b> · EV mất <b>{totals.lost.toFixed(1)}bb</b> trong {totals.graded} quyết định được chấm
                {' '}({(totals.lost / totals.hands).toFixed(2)}bb mỗi ván)
              </p>
              <p className="dr-counts">{GRADES.filter((g) => totals.grades[g]).map((g) => <GradeBadge key={g} grade={g}>{totals.grades[g]}</GradeBadge>)}</p>
              <p className="muted small">Thắng thua phụ thuộc nhiều vào bài. EV mất mới cho biết bạn chơi tốt tới đâu.</p>
              <button className="link small" onClick={resetTotals}>Xoá tổng kết</button>
            </>
          )}
          <details className="dr-grading">
            <summary className="small">Cách chấm và giới hạn của bot</summary>
            <p className="muted small">
              Preflop chấm như drill preflop. Sau flop, EV mất tính theo pot lúc quyết định: dưới {POT_LIMITS.noise * 100}% pot là sai số của lời giải nên vẫn tính là đúng;
              {' '}{GRADE_LABELS.inaccuracy} dưới {POT_LIMITS.inaccuracy * 100}%, {GRADE_LABELS.mistake} dưới {POT_LIMITS.mistake * 100}%, còn lại {GRADE_LABELS.blunder}.
              Không chấm khi bot đi nhánh đó dưới {THIN_SHARE * 100}% số lần, khi máy bạn giải chưa kịp chính xác, và ở flop khi preflop solver không chơi tay của bạn như vậy.
              EV preflop kém chắc hơn EV sau flop, vì mô hình preflop chỉ ước lượng phần chơi sau flop: ví dụ nó thích 3-bet hơn call với đôi tầm trung ở BB.
            </p>
            <p className="muted small">
              Bot chơi lời giải xấp xỉ, không phải GTO chính xác: tính theo chip (chưa có ICM), bàn 9 người đã fold hết còn hai người, BB ante 1bb, open 2.2bb (SB 3.2bb), SB không
              limp. Cỡ bet cố định: flop 50% pot (pot 3-bet: 33%), turn 50% hoặc 100%, river 33%, 75%, 150%, có thêm all-in khi stack ngắn so với pot. Không có donk bet: người không
              cầm quyền chủ động ở vòng trước tự check. Flop lấy từ {FLOPS_PER_POT} flop đại diện đã giải sẵn cho mỗi loại pot, đổi chất ngẫu nhiên. Turn và river giải ngay trên máy bạn.
            </p>
          </details>
        </div>
      </div>
    </div>
  );
}

const cardsText = (cards: readonly number[]) => cards.map(cardToString).join(' ');

function Table({ v, dealing }: { v: PlayView; dealing: boolean }) {
  const ref = useRef<HTMLDivElement>(null), next = useRef<HTMLButtonElement>(null);
  const done = v.status === 'done';
  // the focus stays in the hand when the buttons go; its end gives the focus to "Ván tiếp"
  useEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, [v.log.length]);
  useEffect(() => { if (done && mayTakeFocus(document.activeElement)) next.current?.focus({ preventScroll: true }); }, [done]);
  const seat = (w: Who) => {
    const p = v[w], open = w === 'hero' || done;
    const own = v.log.filter((d) => d.who === w), last = own[own.length - 1];
    return (
      <div className={`dr-seat pb-seat${w === 'hero' ? ' dr-hero' : ''}`}>
        <span className="pb-name"><b>{NAMES[w]} · {LABELS[p.seat]}</b><span>còn {bb(v.stack[w])}</span></span>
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
      <div className="pb-do">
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
            <div className="row"><button className="primary" ref={next} disabled={dealing} onClick={() => void dealHand()}>Ván tiếp <span className="kbd">(Space)</span></button></div>
          </>
        )}
      </div>
    </div>
  );
}

function Outcome({ v }: { v: PlayView }) {
  const r = v.result!;
  const made = (w: Who) => handText([...v[w].cards, ...v.board]);
  const worst = v.log.filter((d) => d.grade && !isGood(d.grade)).sort((a, b) => b.loss![b.chosen] - a.loss![a.chosen])[0];
  return (
    <p className="pb-outcome" role="status">
      <b>{r.winner === null ? 'Chia pot' : r.winner === 'hero' ? 'Bạn thắng' : 'Bot thắng'} ({signed(r.net, 1)}bb)</b>
      {r.end === 'showdown' ? <>. Bạn: {made('hero')}. Bot: {made('bot')}.</> : <>. {r.winner === 'hero' ? 'Bot' : 'Bạn'} fold.</>}
      {r.graded > 0 && <> EV mất {r.lost.toFixed(2)}bb trong {r.graded} quyết định được chấm.</>}
      {worst && <> Tốn nhất: {STREET_LABELS[worst.street].toLowerCase()} {worst.options[worst.chosen].label} (−{worst.loss![worst.chosen].toFixed(2)}bb).</>}
    </p>
  );
}

/** Every decision of the hand: what was played, how often the solver plays each option with that hand, what it loses. */
function Review({ v }: { v: PlayView }) {
  return (
    <div className="panel pb-review">
      <h3>Xem lại ván</h3>
      <ol>
        {v.log.map((d, i) => {
          if (d.options.length === 1) return null; // automatic checks: in the log beside the table
          const share = d.freq && pctRow(d.freq);
          const tag = d.who === 'bot' ? botPlay(v.log, i) : null;
          return (
            <li key={i} className={`pb-step pb-${d.who}${d.grade === 'mistake' || d.grade === 'blunder' ? ' pb-bad' : ''}`}>
              <p>
                <span className="muted small">{STREET_LABELS[d.street]}</span> <b>{NAMES[d.who]}: {d.options[d.chosen].label}</b>{' '}
                {tag && <span className="pb-tag">{tag}</span>}
                {d.grade && <GradeBadge grade={d.grade} />}
                {d.grade && d.loss![d.chosen] >= 0.005 && <span className="small">mất {d.loss![d.chosen].toFixed(2)}bb{d.street !== 'preflop' && ` (${Math.max(1, Math.round((100 * d.loss![d.chosen]) / d.pot))}% pot)`}</span>}
              </p>
              {d.noGrade && d.who === 'hero' && <p className="muted small">{NO_GRADE_TEXT[d.noGrade]}.</p>}
              <p className="small muted pb-mix">
                {d.options.map((o, k) => (
                  <span key={o.label} className={k === d.chosen ? 'pb-chosen' : undefined}>
                    {o.label}{share ? ` ${share[k]}%` : ''}{d.who === 'hero' && d.loss ? ` (${d.loss[k] < 0.005 ? 'tốt nhất' : `−${d.loss[k].toFixed(2)}bb`})` : ''}
                  </span>
                ))}
              </p>
              {d.equity !== undefined && <p className="small muted">Equity đầu {STREET_LABELS[d.street].toLowerCase()} so với cả range {d.who === 'hero' ? 'của bot' : 'của bạn'}: {Math.round(100 * d.equity)}%.</p>}
            </li>
          );
        })}
      </ol>
      <p className="muted small">Số % là tần suất solver chọn mỗi hành động với đúng tay đó. Số trong ngoặc là EV mất so với hành động tốt nhất.</p>
    </div>
  );
}
