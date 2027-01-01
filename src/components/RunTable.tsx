// A hand of the tournament run with small raises (R-3) on screen: every seat with its chips and what it did, the board, the hero's options
// with his own size, and after the hand each of his decisions with its grade.
import { useEffect, useLayoutEffect, useRef } from 'react';
import './playBot.css';
import { Card } from './Card';
import { GradeBadge } from './GradeBadge';
import { mayTakeFocus } from './keys';
import { visibleBottom } from './places';
import { keysOf, optionOf, OwnSize, STREET_LABELS } from './PlayTable';
import { cardToString } from '../lib/cards';
import { fmtBb } from '../lib/format';
import type { Choice } from '../lib/play/playHand';
import type { TableAsk, TableView } from '../lib/play/tableHand';
import { pctRow } from '../lib/preflopStudy';
import { tableLabel } from '../lib/tournament';

const bb = (x: number) => `${fmtBb(Math.round(x * 10) / 10)}bb`;
/** From this stack on (bb) an all-in before the flop is rarer among players than in the model. */
const DEEP_JAM = 18;
const cardsText = (cards: readonly number[]) => cards.map(cardToString).join(' ');

/** What a key stands for: F, C, A (all-in, also where the solution has none) or the number of an option. */
export function keyChoice({ options, size }: TableAsk, key: string): Choice | null {
  const i = optionOf(options, key);
  return i >= 0 ? i : key.toUpperCase() === 'A' && size ? { to: size.max } : null;
}

/** Nobody can bet any more: why, while the board comes. */
export function RunOut({ why, skip }: { why: string; skip: () => void }) {
  return <p className="dr-prompt" role="status">{why} Đang chia nốt board… <button className="link small" onClick={skip}>Xem luôn <span className="kbd">(Space)</span></button></p>;
}

export function RunTable({ v, act, skip, result, icm, next, busy }: {
  v: TableView; act: (c: Choice) => void; /** Ends the pauses of a run-out. */ skip: () => void;
  /** The hand in words once it is over. */
  result: string; icm: boolean; next: (() => void) | null; busy: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const done = v.status === 'done', n = v.seats.length, dealer = n === 2 ? 0 : n - 3, ask = v.ask;
  useLayoutEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, [v.no, v.acts.length]);
  useEffect(() => { if (done && mayTakeFocus(document.activeElement)) button.current?.focus({ preventScroll: true }); }, [done]);
  useEffect(() => {
    const el = box.current, table = ref.current;
    if (!el || !table || !(ask || done)) return;
    // a phone holds the seats, the board and the buttons only when the table begins at the top of the screen
    if (matchMedia('(max-width: 560px)').matches) { if (table.getBoundingClientRect().bottom > visibleBottom() || table.getBoundingClientRect().top < 0) table.scrollIntoView({ block: 'start' }); }
    else if (el.getBoundingClientRect().bottom > visibleBottom()) el.scrollIntoView({ block: 'nearest' });
  }, [ask, done]);
  const me = v.seats[v.hero];
  const streets = (['preflop', 'flop', 'turn', 'river'] as const).map((s) => [s, v.acts.filter((a) => a.street === s)] as const).filter(([, xs]) => xs.length > 0);
  const name = (p: number) => (p === v.hero ? 'Bạn' : v.seats[p].label);
  return (
    <div className={`dr-spot pb-table rt-table${busy ? ' pfd-busy' : ''}`} ref={ref} tabIndex={-1} role="group" aria-label={`Ván ${v.no}`} aria-busy={v.status === 'think' || busy}>
      <div className="dr-table" role="group" aria-label={`Bàn ${tableLabel(n)}`}>
        {v.seats.map((x, p) => (
          <div key={x.label} className={`dr-seat${!x.inHand ? ' dr-fold' : ''}${p === v.hero ? ' dr-hero' : ''}`}>
            <b>{x.label}{p === dealer && <> <abbr className="pb-dealer" title="Người giữ button (dealer)">D</abbr></>}</b>
            <span>{x.behind < 0.05 && x.inHand && !done ? 'all-in' : bb(x.behind)}</span>
            {x.bet > 0 && !x.last && <span className="muted tr-post">đặt {bb(x.bet)}</span>}
            {(done || v.runout) && p !== v.hero && x.cards && <span className="tr-mini" role="img" aria-label={cardsText(x.cards)}>{x.cards.map((c) => <Card key={c} c={c} />)}</span>}
            <span className="dr-act">{x.last || (x.inHand ? (p === v.hero ? 'bạn' : '') : 'Fold')}</span>
          </div>
        ))}
      </div>
      <div className="pb-middle">
        {(v.board.length > 0 || !done) && (
          <div className="pb-board" role="img" aria-label={v.board.length ? `Board ${cardsText(v.board)}` : 'Chưa có flop'}>
            {[0, 1, 2, 3, 4].map((i) => (v.board[i] === undefined ? <span key={i} className="card pb-slot" /> : <Card key={i} c={v.board[i]} />))}
          </div>
        )}
        <p className="pb-pot">Pot <b>{bb(v.pot)}</b></p>
      </div>
      {!done && (
        <ul className="small pb-log rt-log" aria-label="Diễn biến">
          {streets.map(([s, xs]) => <li key={s}><b>{STREET_LABELS[s]}</b> {xs.map((a) => `${name(a.seat)} ${a.text}`).join(', ')}</li>)}
        </ul>
      )}
      <div className={`pb-do${done ? ' pb-last' : ''}`} ref={box}>
        <div className="rt-hand" role="img" aria-label={`Bài của bạn: ${me.cards ? cardsText(me.cards) : ''}`}>{me.cards?.map((c) => <Card key={c} c={c} />)}</div>
        {ask && (
          <>
            <p className="dr-prompt" role="status">
              {STREET_LABELS[ask.street]}, bạn ở {me.label}, pot {bb(ask.pot)}{v.pot - ask.pot > 0.05 && ' (phần bạn có thể thắng)'}. {ask.toCall > 0 ? `Cần thêm ${bb(ask.toCall)} để theo (khoảng ${Math.round((100 * ask.toCall) / (ask.pot + ask.toCall))}% equity nếu chỉ tính chip${icm ? '; gần tiền cần hơn' : ''}).` : 'Đến lượt bạn.'}
            </p>
            <div className="row dr-actions">
              {ask.options.map((o, i) => (
                <button key={o.label} className={`pfd-act pfd-${o.kind === 'bet' ? 'raise' : o.kind === 'check' ? 'call' : o.kind}`} onClick={() => act(i)}>
                  {o.label}{o.kind === 'bet' && <span className="small"> {Math.round((100 * o.adds) / ask.pot)}%</span>} <span className="kbd">({keysOf(ask.options)[i]})</span>
                </button>
              ))}
              {ask.size && !ask.options.some((o) => o.kind === 'allin') && <button className="pfd-act pfd-allin" onClick={() => act({ to: ask.size!.max })}>All-in {bb(ask.size.max)} <span className="kbd">(A)</span></button>}
            </div>
            {ask.size && <OwnSize key={v.acts.length} range={ask.size} act={act} quick limit="stack có thể thắng thua ở đây" />}
            {(ask.ungraded || ask.note) && <p className="muted small pb-note">{ask.ungraded ? `Lượt này không chấm: ${ask.ungraded}.` : ask.note}</p>}
          </>
        )}
        {!done && v.runout && <RunOut why={v.runout} skip={skip} />}
        {v.status === 'think' && !v.runout && <p className="muted dr-prompt" role="status">{v.waiting ?? 'Đang chơi…'}</p>}
        {done && (
          <>
            <p className="small tr-result" role="status">{result}</p>
            {v.runout && <p className="small muted">{v.runout} Vì vậy không có lượt nào ở các street còn lại.</p>}
            {next && <div className="row"><button className="primary" ref={button} disabled={busy} onClick={next}>Ván tiếp <span className="kbd">(Space)</span></button></div>}
            <Decisions v={v} icm={icm} />
          </>
        )}
      </div>
    </div>
  );
}

/** His decisions in the hand: grade, what it lost, how often the solution takes each option; or why there is no grade. */
function Decisions({ v, icm }: { v: TableView; icm: boolean }) {
  if (!v.decisions.length) return null;
  return (
    <div className="pb-review rt-review">
      <h3>Xem lại ván</h3>
      <ol>
        {v.decisions.map((d, i) => {
          if (d.options.length === 1) return null;
          const share = d.freq && d.freq.every((x) => !Number.isNaN(x)) ? pctRow(d.freq) : d.freq?.map((x) => (Number.isNaN(x) ? null : Math.round(100 * x)));
          const priced = !!d.grade && !!d.loss && d.loss.length === d.options.length;
          const best = d.best ?? (priced && !d.freq ? d.loss!.indexOf(Math.min(...d.loss!.filter(Number.isFinite))) : d.freq && d.loss ? d.loss.reduce((b, x, k) => (x < 0.005 && (b < 0 || (d.freq![k] || 0) > (d.freq![b] || 0)) ? k : b), -1) : -1);
          return (
            <li key={i} className={`pb-step pb-hero${d.grade === 'mistake' || d.grade === 'blunder' ? ' pb-bad' : ''}`}>
              <p><span className="muted small">{d.title}</span> <b>{d.options[d.chosen].label}</b>{' '}
                {d.grade ? <><GradeBadge grade={d.grade} />{(d.lost ?? 0) >= 0.005 && <span className="small"> mất {d.lost!.toFixed(2)}bb</span>}</> : <span className="muted small">không chấm: {d.reason}</span>}
              </p>
              {d.how && <p className="small muted">{d.how}</p>}
              {d.street === 'preflop' && d.options.some((o, k) => o.kind === 'allin' && o.adds >= DEEP_JAM && (d.freq?.[k] ?? 0) >= 0.2) && <p className="small">Mô hình preflop all-in ở stack này nhiều hơn người chơi thật. Đừng học theo tần suất all-in ở đây.</p>}
              {d.street !== 'preflop' && priced && !d.freq && !d.how && <p className="small muted">Lời giải không tới đây với tay này. Điểm vẫn dùng được: nó so các lựa chọn của bạn trước range và cách chơi của đối thủ từ đây trở đi.</p>}
              {icm && d.street === 'preflop' && priced && ['raise', 'allin'].includes(d.options[d.chosen].kind) && (d.freq?.[d.chosen] || 0) < 0.05 && (d.lost ?? 0) >= 0.02 && (d.lost ?? 0) < 0.5 && best >= 0 && d.options[best].kind === 'fold' && <p className="small">Gần tiền, lời giải cho đối thủ fold rất nhiều để giữ chỗ, nên raise tay yếu mất ít hơn lúc chỉ tính chip. Người thật thường call rộng hơn lời giải: khi đó raise này tốn hơn số ở đây.</p>}
              {(share || priced) && (
                <p className="small muted pb-mix">
                  {d.options.map((o, k) => (
                    <span key={o.label} className={k === d.chosen ? 'pb-chosen' : undefined}>
                      {o.label}{share && share[k] !== null && share[k] !== undefined ? ` ${share[k]}%` : ''}{d.grade && d.loss && Number.isFinite(d.loss[k]) ? ` (${d.loss[k] < 0.005 ? (k === best ? 'tốt nhất' : (d.close?.[k] ?? 0) >= 0.005 ? `ổn, kém ${d.close![k].toFixed(2)}bb` : 'ổn') : `−${d.loss[k].toFixed(2)}bb`})` : d.grade && (!d.loss || !Number.isFinite(d.loss[k])) ? ' (lời giải không có)' : ''}
                    </span>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <p className="muted small">Số % là tần suất của lời giải với đúng tay đó, trong ngoặc là EV mất so với lựa chọn tốt nhất.{v.decisions.some((d) => d.grade && d.close) && ' “Ổn, kém …bb”: lời giải xếp thấp hơn một chút, nhưng chênh lệch nhỏ hơn sai số của mô hình nên không trừ điểm.'} Sau flop, bậc điểm tính theo cỡ pot.</p>
    </div>
  );
}
