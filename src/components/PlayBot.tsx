// "Đấu bot" (T-11a, docs/BOTS.md): one heads-up hand at a time against the GTO bot or a bot with a weakness (T-11b), preflop
// to river, then the review: the bot's cards, its frequencies, and the EV every choice of the player lost (against a flawed
// bot also what it lost against the best exploit). The hand itself is lib/play/playHand.ts.
import { useEffect } from 'react';
import './playBot.css';
import { botHistory, setBotPlayer } from './botHistoryRun';
import { GradeBadge } from './GradeBadge';
import { act, canRepeat, dealHand, HIDDEN, inPlay, openSession, PlayConfig, playStore, repeatHand, resetTotals, sessionOver, setConfig, settingsOf, spotsOf } from './playBotRun';
import { BotHands } from './PlayHands';
import { PlayHidden } from './PlayHidden';
import { HandReview, HandTable, usePlayKeys } from './PlayTable';
import { positionLabels } from '../lib/chips';
import { GRADE_LABELS, GRADES } from '../lib/drill';
import { signed } from '../lib/format';
import { botOf, BOTS, isFlawed } from '../lib/play/bots';
import { POT_LIMITS, THIN_SHARE } from '../lib/play/playHand';
import { flopsOf, PLAY_SPOTS, Seat } from '../lib/play/spots';

const LABELS = positionLabels(9);
const SEATS: readonly (readonly [Seat, string])[] = [['random', 'Ngẫu nhiên'], ['opener', 'Người open'], ['bb', 'BB (bot open)']];
export function PlayBot({ uid = '' }: { uid?: string }) {
  useEffect(() => setBotPlayer(uid), [uid]);
  const { saveErr } = botHistory.use();
  const st = playStore.use();
  const { config, view, error, dealing, totals } = st;
  const hidden = config.bot === HIDDEN, session = openSession(st);
  const { spot: spotId, seat } = settingsOf(st);
  const spot = PLAY_SPOTS.find((s) => s.id === spotId)!, bot = botOf(config.bot), flawed = isFlawed(bot);
  const botName = hidden ? 'Đối thủ ẩn danh' : bot.name;
  const over = sessionOver(st);
  /** The settings may already be those of the next hand: the line above the table tells of the one on it, also once it is over. */
  const playing = !error && view;

  usePlayKeys(playStore.get, act, (st) => (sessionOver(st) ? null : () => void dealHand()));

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
        Đối thủ là bot GTO hoặc một bot có điểm yếu, bốc ngẫu nhiên và không cho bạn biết. Xem bài của bot sau mỗi ván (ở bàn thật bạn không thấy bài đã fold, nên đọc đối thủ khó hơn ở đây), đoán kiểu của nó, rồi xem đáp án.
        {session && ' Phiên đang chơi giữ nguyên bàn và chỗ ngồi.'}
      </p>
    ) : <p className="small pb-weakness">{flawed && <b>Điểm yếu: </b>}{bot.weakness}{bot.opensOnly && ' Bạn luôn ngồi BB: hãy 3-bet để gặp điểm yếu này.'}</p>}
    </>
  );
  return (
    <div className="two-col drill">
      <div className="panel">
        <h2 className={view ? 'sr-only' : undefined}>Đấu bot</h2>
        {view ? (
          <details className="pb-setup" key={`setup ${view.seed} ${st.repeat}`}>
            <summary className="small">{playing ? <>{st.unnamed ? 'Đối thủ ẩn danh' : view.opponent.name} · {view.spot.label} · bạn ngồi {positionLabels(9)[view.hero.seat]}</> : <>{botName} · {spot.label} · {seatLabel(seat)}</>} (đổi)</summary>
            {setup}
            <p className="muted small">Lựa chọn mới dùng từ ván sau{playing && `: ${botName} · ${spot.label} · ${seatLabel(seat)}`}.</p>
          </details>
        ) : (
          <>
            <p className="muted small">
              Chơi trọn một ván tay đôi, từ preflop tới river. Chọn bot GTO để luyện nền tảng, bot có điểm yếu để luyện khai thác, hoặc đối thủ ẩn danh để luyện đọc đối thủ.
              Bot không nhìn bài của bạn. Hết ván bạn xem được bài của bot (kể cả khi bot fold, điều không có ở bàn thật) và điểm từng quyết định.
            </p>
            {setup}
            {!error && <button className="primary dr-start" disabled={dealing} onClick={() => void dealHand()}>{dealing ? 'Đang chia bài…' : 'Chia bài'}</button>}
          </>
        )}
        {error && <p className="warn" role="alert">{error}. <button className="link" onClick={() => void dealHand()}>Chia ván mới</button></p>}
        {saveErr && <p className="warn small" role="alert">{saveErr}</p>}
        {st.repeat > 0 && view && !error && <p className="muted small" role="status">Ván chơi lại với đúng bài và flop cũ: không tính vào tổng kết hay kế hoạch luyện.</p>}
        {view && !error && <HandTable key={`${view.seed} ${st.repeat}`} v={view} dealing={dealing} act={act} next={{ go: () => void dealHand(), label: over ? 'Phiên mới' : <>Ván tiếp <span className="kbd">(Space)</span></> }} />}
      </div>
      <div>
        {hidden && st.session && <PlayHidden session={st.session} record={st.record} busy={inPlay(st)} />}
        {view?.status === 'done' && <HandReview v={view} again={canRepeat(st) ? () => void repeatHand() : undefined} />}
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
              Preflop chấm như drill preflop, nhưng nhẹ hơn ở vài chỗ mô hình lệch thực tế: từ 20bb, khi mô hình muốn all-in thì limp hoặc raise nhỏ cũng tính là đúng, và BB call open cũng vậy (trừ JJ+ và AK); raise và all-in sau khi SB limp không chấm. Sau flop, EV mất tính theo pot lúc quyết định: dưới {POT_LIMITS.noise * 100}% pot là sai số của lời giải nên vẫn tính là đúng;
              {' '}{GRADE_LABELS.inaccuracy} dưới {POT_LIMITS.inaccuracy * 100}%, {GRADE_LABELS.mistake} dưới {POT_LIMITS.mistake * 100}%, còn lại {GRADE_LABELS.blunder}.
              Không chấm khi bot đi nhánh đó dưới {THIN_SHARE * 100}% số lần, khi máy bạn giải chưa kịp chính xác, và ở flop khi preflop solver không chơi tay của bạn như vậy.
              EV preflop kém chắc hơn EV sau flop, vì mô hình preflop chỉ ước lượng phần chơi sau flop: ví dụ nó thích all-in hoặc 3-bet hơn call với mọi đôi ở BB.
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
              Bot chơi lời giải xấp xỉ, không phải GTO chính xác: tính theo chip (chưa có ICM), bàn 9 người đã fold hết còn hai người, BB ante 1bb, open 2.2bb (SB 3.2bb). SB được
              limp, BB raise lại 3bb (tay đôi 3.5bb). Bot all-in preflop nhiều hơn người chơi thật. Trong mô hình, trừ bàn UTG – BB, BB không call open bằng đôi, và ở 20–25bb gần như không call bằng Ax: bot BB vì vậy hiếm khi có set trên board không đôi. Bạn call bằng các tay này thì flop vẫn được chấm. Bot 3-bet nhỏ hoặc all-in; dưới khoảng 18bb chỉ còn all-in. Bot chỉ bet các cỡ dưới đây. Bạn được nhập cỡ khác sau flop: turn và river được giải lại với cỡ đó và chấm như thường; ở flop bot trả lời như gặp cỡ gần nhất và không chấm. Flop: người raise cuối bet 33% hoặc 75% pot, người kia 33%; pot 3-bet 33%, pot limp 33% hoặc 75% (cả hai người). Turn 50% hoặc 100%, river 33%, 75%, 150%. Có thêm all-in khi stack còn tối đa 2.5 lần pot; bị raise thì luôn all-in lại được. Người ngoài vị trí
              luôn tự chọn check hay bet, kể cả bet trước vào người bet hoặc raise cuối ở vòng trước (donk bet). Ở stack 30–40bb solver gần như luôn check chỗ này, chỉ donk nhiều hơn ở board thấp, liền nhau hoặc có đôi. Ở 20bb nó donk khoảng 10%. Khi SB limp rồi call raise, solver donk rất nhiều (khoảng 44%) vì range của mô hình ở đó khác thực tế: đừng học tần suất này. Ở 30–40bb hai cỡ c-bet 33% và 75% thường lời gần ngang nhau, nên đừng học thuộc tỉ lệ giữa hai cỡ; ở 20bb và ở pot SB limp rồi call raise, cỡ 33% tốt hơn rõ. Trong pot 3-bet, tần suất bet theo từng loại flop phụ thuộc nhiều vào range preflop xấp xỉ của mô hình, có thể khác thực tế. Flop lấy từ {flopsOf('srp')} flop đại diện đã giải sẵn cho mỗi loại pot ({flopsOf('limpPot')} với pot có limp), đổi chất ngẫu nhiên. Turn và river giải ngay trên máy bạn.
            </p>
          </details>
        </div>
        <BotHands uid={uid} busy={inPlay(st)} />
      </div>
    </div>
  );
}

