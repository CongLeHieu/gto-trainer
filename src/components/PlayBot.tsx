// "Đấu bot" (T-11a, docs/BOTS.md): one heads-up hand at a time against the GTO bot or a bot with a weakness (T-11b), preflop
// to river, then the review: the bot's cards, its frequencies, and the EV every choice of the player lost (against a flawed
// bot also what it lost against the best exploit). The hand itself is lib/play/playHand.ts.
import { useEffect, useRef } from 'react';
import './playBot.css';
import { useGlossaryOpen } from './beginner';
import { Card } from './Card';
import { GradeBadge } from './GradeBadge';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { act, dealHand, HIDDEN, inPlay, openSession, PlayConfig, playStore, resetTotals, setConfig, settingsOf, spotsOf } from './playBotRun';
import { PlayHidden } from './PlayHidden';
import { useSettingsDialogOpen } from './TournamentSettings';
import { cardToString } from '../lib/cards';
import { positionLabels } from '../lib/chips';
import { GRADE_LABELS, GRADES, isGood } from '../lib/drill';
import { fmtBb, signed } from '../lib/format';
import { botOf, BOTS, isFlawed } from '../lib/play/bots';
import { ExploitGrade, PlayDecision, PlayStreet, PlayView, POT_LIMITS, THIN_SHARE, Who } from '../lib/play/playHand';
import { botPlay, deviation, handText, mainGrade, NO_GRADE_TEXT } from '../lib/play/review';
import { FLOPS_PER_POT, PLAY_SPOTS, Seat } from '../lib/play/spots';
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
  const hidden = config.bot === HIDDEN, session = openSession(st);
  const { spot: spotId, seat } = settingsOf(st);
  const spot = PLAY_SPOTS.find((s) => s.id === spotId)!, bot = botOf(config.bot), flawed = isFlawed(bot);
  const botName = hidden ? 'Đối thủ ẩn danh' : bot.name;
  /** The type has just been shown: the next hand begins a new session, so never by a stray key. */
  const over = hidden && !!st.session?.revealed;

  const blocked = useSettingsDialogOpen(), reading = useGlossaryOpen();
  const off = useRef(false);
  off.current = blocked || reading;
  const noNext = useRef(false);
  noNext.current = over;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (off.current || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const v = playStore.get().view;
      const go = e.key === ' ' || e.key === 'Enter';
      if (e.key === ' ' && v && !isNative(t)) e.preventDefault();
      if (e.repeat || !v) return;
      if (go && v.status === 'done' && !noNext.current && !isNative(t)) { e.preventDefault(); void dealHand(); return; }
      if (!v.ask) return;
      const digit = /^[1-9]$/.test(e.key) ? +e.key - 1 : v.ask.options.findIndex((o) => KEYS[o.kind] === e.key.toUpperCase());
      if (digit >= 0 && digit < v.ask.options.length) act(digit);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const seatLabel = (v: Seat) => (v === 'opener' ? `${LABELS[spot.opener]} (bạn open)` : SEATS.find(([x]) => x === v)![1]);
  const setup = (
    <>
    <div className="field-row pb-config">
      <label className="field">Đối thủ
        <select value={config.bot} onChange={(e) => setConfig({ bot: e.target.value as PlayConfig['bot'] })}>
          <option value={HIDDEN}>Đối thủ ẩn danh (đoán kiểu)</option>
          {BOTS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <label className="field">Bàn đấu
        <select value={spotId} disabled={!!session} onChange={(e) => setConfig({ spot: e.target.value })}>
          {spotsOf(bot).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="field">Bạn ngồi
        <select value={seat} disabled={bot.opensOnly || !!session} onChange={(e) => setConfig({ seat: e.target.value as Seat })}>
          {SEATS.map(([v]) => <option key={v} value={v}>{seatLabel(v)}</option>)}
        </select>
      </label>
    </div>
    {hidden ? (
      <p className="small pb-weakness">
        Đối thủ là bot GTO hoặc một bot có điểm yếu, bốc ngẫu nhiên và không cho bạn biết. Xem bài của bot sau mỗi ván, đoán kiểu của nó, rồi xem đáp án.
        {session && ' Phiên đang chơi giữ nguyên bàn và chỗ ngồi.'}
      </p>
    ) : <p className="small pb-weakness">{flawed && <b>Điểm yếu: </b>}{bot.weakness}{bot.opensOnly && ' Bạn luôn ngồi BB: hãy 3-bet để gặp điểm yếu này.'}</p>}
    </>
  );
  return (
    <div className="two-col drill">
      <div className="panel">
        <h2>Đấu bot</h2>
        {view ? (
          <details className="pb-setup">
            <summary className="small">{botName} · {spot.label} · {seatLabel(seat)} (đổi)</summary>
            {setup}
            <p className="muted small">Lựa chọn mới dùng từ ván sau.</p>
          </details>
        ) : (
          <>
            <p className="muted small">
              Chơi trọn một ván tay đôi, từ preflop tới river. Chọn bot GTO để luyện nền tảng, bot có điểm yếu để luyện khai thác, hoặc đối thủ ẩn danh để luyện đọc đối thủ.
              Bot không nhìn bài của bạn. Hết ván bạn xem được bài của bot và điểm từng quyết định.
            </p>
            {setup}
            {!error && <button className="primary dr-start" disabled={dealing} onClick={() => void dealHand()}>{dealing ? 'Đang chia bài…' : 'Chia bài'}</button>}
          </>
        )}
        {error && <p className="warn" role="alert">{error}. <button className="link" onClick={() => void dealHand()}>Chia ván mới</button></p>}
        {view && !error && <Table key={view.seed} v={view} dealing={dealing} next={over ? 'Phiên mới' : 'Ván tiếp'} />}
      </div>
      <div>
        {hidden && st.session && <PlayHidden session={st.session} record={st.record} busy={inPlay(st)} />}
        {view?.status === 'done' && <Review v={view} />}
        <div className="panel">
          {!hidden && <><h3>Tổng kết với {flawed ? `bot “${bot.name}”` : 'bot GTO'} (trên máy này)</h3>
          {totals.hands === 0 ? <p className="muted small">Chưa có ván nào.</p> : (
            <>
              <p className="small">
                <b>{totals.hands}</b> ván · thắng/thua <b>{signed(totals.net, 1)}bb</b>
                {flawed && <> · EV mất so với cách khai thác tốt nhất <b>{totals.exploitLost.toFixed(1)}bb</b> trong {totals.exploitGraded} quyết định ({(totals.exploitLost / totals.hands).toFixed(2)}bb mỗi ván)</>}
                {' '}· EV mất{flawed ? ' so với GTO' : ''} <b>{totals.lost.toFixed(1)}bb</b> trong {totals.graded} quyết định{flawed ? '' : ' được chấm'}
                {' '}({(totals.lost / totals.hands).toFixed(2)}bb mỗi ván)
              </p>
              <p className="dr-counts">{GRADES.filter((g) => totals.grades[g]).map((g) => <GradeBadge key={g} grade={g}>{totals.grades[g]}</GradeBadge>)}</p>
              {flawed && <p className="muted small">Các nhãn trên đếm theo điểm khai thác.</p>}
              <p className="muted small">Thắng thua phụ thuộc nhiều vào bài. EV mất mới cho biết bạn chơi tốt tới đâu.</p>
              <button className="link small" onClick={resetTotals}>Xoá tổng kết</button>
            </>
          )}</>}
          <details className="dr-grading">
            <summary className="small">Cách chấm và giới hạn của bot</summary>
            <p className="muted small">
              Preflop chấm như drill preflop. Sau flop, EV mất tính theo pot lúc quyết định: dưới {POT_LIMITS.noise * 100}% pot là sai số của lời giải nên vẫn tính là đúng;
              {' '}{GRADE_LABELS.inaccuracy} dưới {POT_LIMITS.inaccuracy * 100}%, {GRADE_LABELS.mistake} dưới {POT_LIMITS.mistake * 100}%, còn lại {GRADE_LABELS.blunder}.
              Không chấm khi bot đi nhánh đó dưới {THIN_SHARE * 100}% số lần, khi máy bạn giải chưa kịp chính xác, và ở flop khi preflop solver không chơi tay của bạn như vậy.
              EV preflop kém chắc hơn EV sau flop, vì mô hình preflop chỉ ước lượng phần chơi sau flop: ví dụ nó thích 3-bet hơn call với đôi tầm trung ở BB.
            </p>
            <p className="muted small">
              Bot có điểm yếu vẫn chơi lời giải đó nhưng bị cố ý làm lệch: một phần tần suất của tay yếu (hoặc của mọi tay định fold, định call) chuyển sang hành động khác. Đây là mẫu để luyện, không phải
              số liệu người chơi thật. Mỗi quyết định có hai điểm. Điểm GTO so với solver. Điểm khai thác so với cách chơi lời nhất trước đúng bot này, tính cả các vòng sau.
              Hai điểm có thể ngược nhau: khai thác đúng thường lệch khỏi GTO. Preflop chỉ tính lỗi preflop của bot, chưa tính lỗi của nó sau flop.
              Ở flop, các vòng sau được tính với ít cỡ bet hơn lúc chơi thật, nên EV mất có thể thấp hơn thực tế. Lời khuyên khai thác chỉ đúng với bot này: người thật có thể mắc lỗi theo kiểu khác.
            </p>
            <p className="muted small">
              Với đối thủ ẩn danh, trong phiên chỉ có điểm GTO, vì điểm khai thác sẽ làm lộ kiểu của bot. Các ván này không cộng vào tổng kết của từng bot.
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

function Table({ v, dealing, next }: { v: PlayView; dealing: boolean; next: 'Ván tiếp' | 'Phiên mới' }) {
  const ref = useRef<HTMLDivElement>(null), nextRef = useRef<HTMLButtonElement>(null);
  const done = v.status === 'done';
  // the focus stays in the hand when the buttons go; its end gives the focus to "Ván tiếp"
  useEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, [v.log.length]);
  useEffect(() => { if (done && mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true }); }, [done]);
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
            <div className="row"><button className="primary" ref={nextRef} disabled={dealing} onClick={() => void dealHand()}>{next}{next === 'Ván tiếp' && <> <span className="kbd">(Space)</span></>}</button></div>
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
function Review({ v }: { v: PlayView }) {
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
