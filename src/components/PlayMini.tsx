// "Giải tay đôi" (T-11d, docs/BOTS.md): the mini-tournament against the bots, a knockout of heads-up matches with rising blinds. The rules
// are lib/play/miniTourney.ts, a hand is lib/play/playHand.ts, the table and the review are those of the single hands (PlayTable.tsx).
import { useEffect, useRef } from 'react';
import './playMini.css';
import { botHistory, setBotPlayer } from './botHistoryRun';
import { Card } from './Card';
import { GradeBadge } from './GradeBadge';
import { mayTakeFocus } from './keys';
import { HandReview, HandTable, STREET_LABELS, usePlayKeys } from './PlayTable';
import { actMini, dealMini, miniStore, quitMini, setMiniConfig, startMiniRun } from './playMiniRun';
import { GRADES } from '../lib/drill';
import { fmtInt, pct, pctShare } from '../lib/format';
import { botOf, isFlawed } from '../lib/play/bots';
import {
  blindOf, chipsBehind, handsLeft, levelOf, matchOf, MINI_BLINDS, MINI_CHIPS, MINI_SIZES, MINI_SPEEDS, MiniHand, miniHand, miniPlace, miniRounds, MiniSize, MiniSpeed, MiniState,
  miniTotals, roundName, roundWon,
} from '../lib/play/miniTourney';
import { weaknessText } from '../lib/play/review';
import type { PlayView } from '../lib/play/playHand';
import { HU_RAISE_BB, HU_SPOTS } from '../lib/play/spots';

const SPEED_LABELS: Record<MiniSpeed, string> = { regular: 'Thường', turbo: 'Nhanh' };
const blinds = (big: number) => `${fmtInt(big / 2)}/${fmtInt(big)}`;

export function PlayMini({ uid = '' }: { uid?: string }) {
  useEffect(() => setBotPlayer(uid), [uid]);
  const { saveErr } = botHistory.use();
  const { state, view, hand, error, dealing } = miniStore.use();
  usePlayKeys(miniStore.get, actMini, ({ state: s }) => (s && !s.done ? () => void dealMini() : null));
  // a stored tournament goes on with its next hand
  useEffect(() => { const s = miniStore.get(); if (s.state && !s.state.done && !s.view && !s.dealing && !s.error) void dealMini(); }, []);

  const over = view?.status === 'done', won = !!state && roundWon(state);
  return (
    <div className="two-col drill">
      <div className="panel">
        <h2 className={state ? 'sr-only' : undefined}>Giải tay đôi với bot</h2>
        {!state ? <Setup /> : (
          <>
            {!state.done && <Header s={state} h={over || !hand ? null : hand} />}
            {state.done && <Finish s={state} />}
            {won && over && !dealing && <p className="pm-won" role="status"><b>Bạn thắng {roundName(state.config, state.round).toLowerCase()}.</b> Trận sau gặp {opponent(state, state.round + 1)}, hai bên lại có {fmtInt(MINI_CHIPS)} chip.</p>}
            {error && <p className="warn" role="alert">{error}. <button className="link" onClick={() => void dealMini()}>Chia lại ván này</button></p>}
            {saveErr && <p className="warn small" role="alert">{saveErr}</p>}
            {!view && !error && !state.done && <p className="muted" role="status">Đang chia bài…</p>}
            {view && hand && !error && (
              <HandTable key={hand.seed} v={view} dealing={dealing} act={actMini} behind={{ hero: chipsBehind(hand, 'hero'), bot: chipsBehind(hand, 'bot') }}
                next={state.done ? null : { go: () => void dealMini(), label: <>{won ? 'Vào trận sau' : 'Ván tiếp'} <span className="kbd">(Space)</span></> }} />
            )}
          </>
        )}
      </div>
      <div>
        {over && view.log.length > 0 && <HandReview v={view} />}
        {over && view.log.length === 0 && <p className="panel small">Stack ngắn chỉ còn tối đa 2bb: big blind đã all-in vì blind và ante, nên chỉ small blind còn được chọn. Ở đây tay nào all-in cũng đúng, nên không chấm.</p>}
        {state && <Summary s={state} />}
        <Rules />
      </div>
    </div>
  );
}

const opponent = (s: MiniState, round: number) => { const b = botOf(s.matches[round].bot); return isFlawed(b) ? `bot “${b.name}”` : 'bot GTO'; };

function Setup() {
  const { config } = miniStore.use(), rounds = miniRounds(config);
  return (
    <>
      <p className="muted small">
        Đấu loại trực tiếp, mỗi trận một bot. Hai bên có {fmtInt(MINI_CHIPS)} chip (40bb), blind tăng dần, hết chip là bị loại. Trận càng dài thì stack càng ngắn; dưới khoảng {Math.floor(HU_RAISE_BB)}bb chỉ còn all-in hoặc fold.
      </p>
      <div className="field-row pb-config">
        <label className="field">Số người
          <select value={config.size} onChange={(e) => setMiniConfig({ size: +e.target.value as MiniSize })}>
            {MINI_SIZES.map((n) => <option key={n} value={n}>{n} người ({miniRounds({ size: n })} trận)</option>)}
          </select>
        </label>
        <label className="field">Tốc độ blind
          <select value={config.speed} onChange={(e) => setMiniConfig({ speed: e.target.value as MiniSpeed })}>
            {(Object.keys(MINI_SPEEDS) as MiniSpeed[]).map((x) => <option key={x} value={x}>{SPEED_LABELS[x]} ({MINI_SPEEDS[x]} ván mỗi mức)</option>)}
          </select>
        </label>
      </div>
      <p className="small">
        {rounds > 1 ? `${rounds - 1 > 1 ? `${rounds - 1} trận đầu` : 'Trận đầu'} gặp bot có điểm yếu, bốc ngẫu nhiên và cho bạn biết trước. Chung kết gặp bot GTO.` : 'Một trận duy nhất với bot GTO.'}
      </p>
      <button className="primary dr-start" onClick={startMiniRun}>Bắt đầu giải</button>
    </>
  );
}

/** Round, opponent, blinds and chips: of the hand being played, else of the next one. */
function Header({ s, h }: { s: MiniState; h: MiniHand | null }) {
  const m = matchOf(s), bot = botOf(m.bot), next = h ?? miniHand(s), share = s.chips.hero / (2 * MINI_CHIPS);
  const left = handsLeft(s);
  return (
    <div className="pm-head">
      <p><b>{roundName(s.config, s.round)}</b> gặp {opponent(s, s.round)}.{isFlawed(bot) && <> <span className="muted small">{weaknessText(bot, !next.spot.pots.length)}</span></>}</p>
      {m.won === null && (
        <p className="small">
          {h ? 'Ván' : 'Ván tới:'} {m.hands + 1} · blind <b>{blinds(next.bb)}</b> · {left === 1 ? 'sau ván này' : `sau ${left} ván`} lên {blinds(blindOf(levelOf(s) + 1))}
        </p>
      )}
      <div className="pm-chips">
        <span>Bạn <b>{fmtInt(s.chips.hero)}</b></span>
        <span className="pb-bar" role="img" aria-label={`Bạn có ${pct(share, 0)} số chip`}><span style={{ width: pct(share, 1) }} /></span>
        <span>Bot <b>{fmtInt(s.chips.bot)}</b></span>
      </div>
    </div>
  );
}

function Finish({ s }: { s: MiniState }) {
  const ref = useRef<HTMLHeadingElement>(null), [best, worst] = miniPlace(s);
  // the last hand has no "next" button to hold the focus
  useEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="pm-finish">
      <h3 ref={ref} tabIndex={-1}>{best === 1 ? 'Bạn vô địch' : best === worst ? `Bạn về nhì, thua ${opponent(s, s.round)}` : `Bạn dừng ở hạng ${best}–${worst}, thua ${opponent(s, s.round)}`}</h3>
      <p className="small">{miniTotals(s).hands} ván trong giải {s.config.size} người. Kết quả một giải phụ thuộc nhiều vào bài; phần tổng kết cho biết bạn đánh tốt tới đâu.</p>
      <div className="row"><button className="primary" onClick={startMiniRun}>Đấu giải mới</button> <button onClick={quitMini}>Đổi thiết lập</button></div>
    </div>
  );
}

function Summary({ s }: { s: MiniState }) {
  const t = miniTotals(s);
  return (
    <div className="panel">
      <h3>Tổng kết giải</h3>
      <table className="pb-notes small">
        <thead><tr><th scope="col">Trận</th><th scope="col">Ván</th><th scope="col">EV mất</th><th scope="col">Cơ hội mất</th></tr></thead>
        <tbody>
          {s.matches.map((m, i) => {
            const flawed = isFlawed(botOf(m.bot)), lost = flawed ? m.totals.exploitLost : m.totals.lost;
            return (
              <tr key={i} className={i === s.round && !s.done ? 'pb-clear' : undefined}>
                <th scope="row">{roundName(s.config, i)}: {i <= s.round ? botOf(m.bot).name : 'chưa gặp'}{m.won !== null && (m.won ? ' (thắng)' : ' (thua)')}</th>
                {i <= s.round ? <><td>{m.hands}</td><td>{lost.toFixed(1)}bb</td><td>{pctShare(m.chance, 1)}</td></> : <><td>–</td><td>–</td><td>–</td></>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {GRADES.some((g) => t.grades[g]) && <p className="dr-counts">{GRADES.filter((g) => t.grades[g]).map((g) => <GradeBadge key={g} grade={g}>{t.grades[g]}</GradeBadge>)}</p>}
      {s.mistakes.length > 0 && (
        <>
          <h4>Quyết định tốn nhất</h4>
          <ol className="pm-mistakes small">
            {s.mistakes.map((m, i) => (
              <li key={i}>
                <span className="pm-cards">{m.cards.map((c) => <Card key={c} c={c} />)}</span>
                <span>{roundName(s.config, m.round)}, ván {m.hand}, {STREET_LABELS[m.street].toLowerCase()}: {m.action}, tốt nhất là <b>{m.best}</b>. Mất {m.lost.toFixed(2)}bb, tức {pctShare(m.chance, 1)} cơ hội thắng trận.</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="muted small">
        Cơ hội mất (ước tính): cộng dồn khả năng thắng trận mà từng quyết định được chấm đã bỏ phí, để so các quyết định với nhau. Khi chỉ còn hai người và trình độ ngang nhau, khả năng thắng gần như tỉ lệ với số chip, nên 1bb lúc blind cao đắt hơn 1bb lúc đầu.
        Gặp bot có điểm yếu thì tính theo cách khai thác tốt nhất, gặp bot GTO thì so với solver.
      </p>
      {!s.done && <button className="link small" onClick={() => { if (window.confirm('Bỏ giải đang chơi?')) quitMini(); }}>Bỏ giải này</button>}
    </div>
  );
}

function Rules() {
  return (
    <details className="panel dr-grading">
      <summary className="small">Luật giải và giới hạn của bot</summary>
      <p className="muted small">
        Người giữ button đặt small blind và nói trước ở preflop, sau flop thì nói sau. Button đổi bên sau mỗi ván. Big blind trả thêm ante bằng một big blind. Các mức blind: {MINI_BLINDS.map(blinds).join(', ')}. Mỗi trận bắt đầu lại từ mức đầu.
      </p>
      <p className="muted small">
        Preflop được giải theo đúng stack của ván, một cỡ open 2.2bb. Small blind được limp; big blind khi đó check, raise 3.5bb hoặc all-in. Mô hình preflop chỉ ước lượng phần chơi sau flop, nên big blind all-in nhiều hơn người chơi thật, cả sau limp lẫn sau raise, nhất là dưới 30bb. Vì vậy call open hoặc check sau limp thường vẫn được tính là đúng, còn raise sau limp (từ 20bb cả all-in) không được chấm. Dưới khoảng 20bb, 3-bet chỉ còn all-in, còn ở bàn thật vẫn có 3-bet nhỏ. Dưới {HU_RAISE_BB}bb chỉ còn all-in hoặc fold, và ở đó chỉ vài bot có điểm yếu riêng (ghi ở đầu trận), các bot còn lại đánh như solver.
        Flop lấy từ lời giải ở mốc stack gần nhất ({HU_SPOTS.map((x) => x.stackBb).join(', ')}bb), nên điểm ở flop kém chính xác hơn khi stack nằm giữa hai mốc. Mô hình cho small blind limp nhiều tay mạnh, nhất là dưới khoảng 25bb, nên sau một lần raise nhỏ big blind donk khoảng 25–35% số flop (và ở stack ngắn cũng fold nhiều), hơn thực tế: đừng học tần suất ở nhánh này. Turn và river giải theo stack thật ngay trên máy bạn.
        Đây là lời giải xấp xỉ, không phải GTO chính xác.
      </p>
      <p className="muted small">Khi chỉ còn hai người, EV theo chip và ICM cho cùng một đáp án, nên giải này không cần tính ICM.</p>
    </details>
  );
}
