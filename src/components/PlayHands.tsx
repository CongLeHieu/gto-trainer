// "Ván đã chơi với bot" (B-131): the hands kept in the history, newest first, each with its graded decisions, to be played again.
import { useEffect, useMemo, useRef, useState } from 'react';
import { botHistory, loadBotHistory } from './botHistoryRun';
import { GradeBadge } from './GradeBadge';
import { canReplay, replayHand } from './playBotRun';
import { STREET_LABELS } from './PlayTable';
import { isGood } from '../lib/drill';
import { fmtBb } from '../lib/format';
import { botOf } from '../lib/play/bots';
import { botHands, botSpotLabel, BotDecision, BOT_HISTORY_MAX, isMatch, suitText } from '../lib/play/botHistory';

const PAGE = 10;
const bb = (x: number) => `${fmtBb(Math.round(10 * x) / 10)}bb`;

/** Why a hand cannot be dealt again. */
const noReplay = ({ bot, spot }: BotDecision) => (bot === 'hidden' ? 'Ván với đối thủ ẩn danh không chia lại được.' : isMatch(spot) ? 'Ván của Giải tay đôi không chia lại được.' : 'Ván này chơi với bộ flop cũ, không chia lại được.');

/** `busy`: a hand is being played, so no other can be dealt. */
export function BotHands({ uid, busy }: { uid: string; busy: boolean }) {
  const { rows, loading, err, openList } = botHistory.use(), [open, setOpen] = useState(false), [shown, setShown] = useState(PAGE), box = useRef<HTMLDetailsElement>(null);
  const hands = useMemo(() => (open ? botHands(rows) : []), [rows, open]);
  useEffect(() => { if (open) loadBotHistory(uid); }, [open, uid]);
  useEffect(() => {
    if (!openList) return;
    botHistory.set({ openList: false });
    setOpen(true);
    // after the page's own scroll to the top
    setTimeout(() => { box.current?.scrollIntoView({ block: 'start' }); box.current?.querySelector('summary')?.focus({ preventScroll: true }); }, 100);
  }, [openList]);
  return (
    <details className="panel" ref={box} open={open} onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
      <summary>Ván đã chơi với bot</summary>
      {err ? <p className="error small" role="alert">{err} <button className="link" onClick={() => loadBotHistory(uid)}>Thử lại</button></p>
        : loading ? <p className="muted small" role="status">Đang tải các ván với bot…</p>
          : !hands.length ? <p className="muted small">Chưa có ván nào được chấm. Chơi xong một ván với bot, ván đó sẽ nằm ở đây để xem và chơi lại.</p> : (
            <>
              <p className="muted small">
                Chỉ có ván với ít nhất một quyết định được chấm, trong khoảng {BOT_HISTORY_MAX} quyết định gần nhất. Với bot có điểm yếu, EV mất là so với cách khai thác tốt nhất. Chơi lại dùng đúng bài và flop cũ, và không tính vào tổng kết hay kế hoạch.
                {busy && ' Chơi xong ván đang dở rồi mới chia lại được ván khác.'}
              </p>
              <ul className="pb-hands small">
                {hands.slice(0, shown).map(({ id, rows: ds, lost, worst }) => {
                  const { spot, bot, created_at } = ds[0], { end } = spot, board = end?.board ?? ds[ds.length - 1].spot.board, left = (end?.asked ?? ds.length) - ds.length;
                  return (
                    <li key={id}>
                      <b>{suitText(spot.cards)}</b>{board && <> trên <b>{suitText(board)}</b></>} <GradeBadge grade={worst} /> <span className="nowrap">{lost >= 0.05 ? `mất ${bb(lost)} EV` : worst === 'best' ? 'không mất EV' : 'mất dưới 0.05bb EV'}</span>
                      <br /><span className="muted">{new Date(created_at).toLocaleDateString('vi-VN')} · {bot === 'hidden' ? 'Đối thủ ẩn danh' : botOf(bot).name} · {botSpotLabel(spot)} · bạn ngồi {spot.seat}{end && ` · ${Math.abs(end.net) < 0.05 ? 'hoà' : `${end.net < 0 ? 'thua' : 'thắng'} ${bb(Math.abs(end.net))}`}`}</span>
                      <details>
                        <summary>{ds.length} quyết định được chấm{left > 0 && `, ${left} không chấm`}</summary>
                        <ol>
                          {ds.map((d, i) => (
                            <li key={i}>{STREET_LABELS[d.street]}, pot {bb(d.pot_bb)}: {d.spot.act} <GradeBadge grade={d.grade} />{!isGood(d.grade) && <>, tốt nhất là <b>{d.spot.bestAct}</b></>}{d.ev_loss_bb >= 0.05 && <>, <span className="nowrap">mất {bb(d.ev_loss_bb)}</span></>}</li>
                          ))}
                        </ol>
                        {left > 0 ? <p className="muted">Các lượt không chấm không có trong danh sách này.</p> : !end && <p className="muted">Ván cũ: lượt không chấm và các lá bài ra sau đó không được lưu.</p>}
                      </details>
                      {canReplay(ds[0]) ? <button className="link" disabled={busy} onClick={() => { if (replayHand(ds[0])) window.scrollTo({ top: 0 }); }}>Chơi lại ván này<span className="sr-only">: {suitText(spot.cards)}</span></button>
                        : <span className="muted">{noReplay(ds[0])}</span>}
                    </li>
                  );
                })}
              </ul>
              {hands.length > shown && <button onClick={() => setShown(shown + PAGE)}>Xem thêm ({hands.length - shown} ván)</button>}
            </>
          )}
    </details>
  );
}
