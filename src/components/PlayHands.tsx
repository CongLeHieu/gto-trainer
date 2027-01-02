// "Ván đã chơi với bot" (B-131): the hands kept in the history, newest first, each with its graded decisions, to be played again.
import { useMemo, useState } from 'react';
import { botHistory, loadBotHistory } from './botHistoryRun';
import { GradeBadge } from './GradeBadge';
import { canReplay, replayHand } from './playBotRun';
import { STREET_LABELS } from './PlayTable';
import { isGood } from '../lib/drill';
import { fmtBb } from '../lib/format';
import { botOf } from '../lib/play/bots';
import { botHands, botSpotLabel, suitText } from '../lib/play/botHistory';

const PAGE = 10;
const bb = (x: number) => `${fmtBb(Math.round(10 * x) / 10)}bb`;

/** `busy`: a hand is being played, so no other can be dealt. */
export function BotHands({ uid, busy }: { uid: string; busy: boolean }) {
  const { rows, loading, err } = botHistory.use(), [open, setOpen] = useState(false), [shown, setShown] = useState(PAGE);
  const hands = useMemo(() => (open ? botHands(rows) : []), [rows, open]);
  return (
    <div className="panel">
      <details onToggle={(e) => { const now = e.currentTarget.open; setOpen(now); if (now) loadBotHistory(uid); }}>
        <summary>Ván đã chơi với bot</summary>
        {err ? <p className="error small" role="alert">{err} <button className="link" onClick={() => loadBotHistory(uid)}>Thử lại</button></p>
          : loading ? <p className="muted small" role="status">Đang tải các ván với bot…</p>
            : !hands.length ? <p className="muted small">Chưa có ván nào được chấm.</p> : (
              <>
                <p className="muted small">Chỉ lưu ván có ít nhất một quyết định được chấm. Chơi lại dùng đúng bài và flop cũ, và không tính vào tổng kết hay kế hoạch.{busy && ' Chơi xong ván đang dở rồi mới chia lại được ván khác.'}</p>
                <ul className="pb-hands small">
                  {hands.slice(0, shown).map(({ id, rows: ds, lost, worst }) => {
                    const { spot, bot, created_at } = ds[0], board = ds[ds.length - 1].spot.board;
                    return (
                      <li key={id}>
                        <b>{suitText(spot.cards)}</b>{board && <> trên <b>{suitText(board)}</b></>} <GradeBadge grade={worst} /> {lost >= 0.05 ? `mất ${bb(lost)}` : 'không mất EV'}
                        <br /><span className="muted">{new Date(created_at).toLocaleDateString('vi-VN')} · {bot === 'hidden' ? 'Đối thủ ẩn danh' : botOf(bot).name} · {botSpotLabel(spot)} · bạn ngồi {spot.seat}</span>
                        <details>
                          <summary>{ds.length} quyết định</summary>
                          <ol>
                            {ds.map((d, i) => (
                              <li key={i}>{STREET_LABELS[d.street]}, pot {bb(d.pot_bb)}: {d.spot.act} <GradeBadge grade={d.grade} />{!isGood(d.grade) && <> tốt nhất là <b>{d.spot.bestAct}</b></>}{d.ev_loss_bb >= 0.05 && <>, mất {bb(d.ev_loss_bb)}</>}</li>
                            ))}
                          </ol>
                        </details>
                        {canReplay(ds[0]) && <button className="link" disabled={busy} onClick={() => { if (replayHand(ds[0])) window.scrollTo({ top: 0 }); }}>Chơi lại ván này<span className="sr-only">: {suitText(spot.cards)}</span></button>}
                      </li>
                    );
                  })}
                </ul>
                {hands.length > shown && <button onClick={() => setShown(shown + PAGE)}>Xem thêm ({hands.length - shown} ván)</button>}
              </>
            )}
      </details>
    </div>
  );
}
