// The start page of a new visitor (RD-3): a hand at once, no settings and no sign-in. Five chosen hands (lib/welcome.ts), then the way on.
// They are an introduction: nothing goes into the history or the plan.
import { useRef } from 'react';
import { Card } from './Card';
import { fmtBb } from './display';
import { GradeBadge } from './GradeBadge';
import { PetalBar } from './PetalBar';
import { go, placeStore } from './places';
import { SeatOval } from './SeatOval';
import { useTournamentSettings } from './TournamentSettings';
import { closeWelcome, welcomeStore } from './welcomeRun';
import './welcome.css';
import { positionLabels } from '../lib/chips';
import { DrillAction, pushFoldPrice } from '../lib/drill';
import { fmtInt } from '../lib/format';
import type { TournamentSettings } from '../lib/tournament';
import { gradeWelcome, WELCOME_ANTE, WELCOME_FIELD, WELCOME_HANDS, WELCOME_PAID, welcomeLine, welcomeNote, welcomeWhy } from '../lib/welcome';

const TOTAL = WELCOME_HANDS.length;

/** On to the drill of level 1, a hand on the table at once: no settings to go through first. */
async function practise(settings: TournamentSettings) {
  const m = await import('./DrillTab').catch(() => null);
  // Another way on was taken while the chunk loaded.
  if (welcomeStore.get().done || placeStore.get().place !== 'plan') return;
  closeWelcome();
  m?.loadLevel(undefined);
  go('pushfold');
  m?.startOwn(settings);
}
/** To "Hôm nay"; the button is gone with this page, so the keyboard goes on from the top of the new one. */
function leave() {
  closeWelcome();
  document.getElementById('main')?.focus({ preventScroll: true });
}

export function Welcome() {
  const { answers, next } = welcomeStore.use();
  const answered = answers.length > next;
  const results = answers.map((a, i) => gradeWelcome(WELCOME_HANDS[i], a).loss === 0);
  const nextRef = useRef<HTMLButtonElement>(null), promptRef = useRef<HTMLParagraphElement>(null);
  const bar = <PetalBar total={TOTAL} results={results} label={`Đã đi ${answers.length} trên ${TOTAL} tay, đúng ${results.filter(Boolean).length}`} />;

  if (next >= TOTAL) return <Finish good={results.filter(Boolean).length} bar={bar} />;

  const h = WELCOME_HANDS[next], labels = positionLabels(h.stacks.length), { node, stacks } = h;
  const hero = labels[node.hero], call = node.action === 'call';
  const price = pushFoldPrice({ stacks, ante: WELCOME_ANTE }, node), note = welcomeNote(h);
  const posted = stacks[node.hero] - price.behind[node.hero];
  const stackText = <>{posted > 0.01 ? 'stack' : 'còn'} <b>{fmtBb(stacks[node.hero])}bb</b>{posted > 0.01 && ` (đã đặt ${fmtBb(posted)}bb)`}</>;
  const act = (a: DrillAction) => {
    welcomeStore.set({ answers: [...answers, a] });
    requestAnimationFrame(() => { nextRef.current?.focus({ preventScroll: true }); nextRef.current?.scrollIntoView({ block: 'nearest' }); });
  };
  const deal = () => {
    welcomeStore.set({ next: next + 1 });
    requestAnimationFrame(() => promptRef.current?.focus({ preventScroll: true }));
  };
  const last = answered ? answers[next] : null;
  return (
    <section className="wl ov-spot" aria-labelledby="wl-h">
      <div className="wl-head">
        <h2 id="wl-h" >Bạn đi nước nào?</h2>
        {!next && <p>Năm tay bài: chọn một nước, app chấm ngay.</p>}
        <p className="muted">Giải {fmtInt(WELCOME_FIELD)} người, còn {fmtInt(h.left)}, {WELCOME_PAID} người có thưởng.</p>
        <div className="wl-bar">{bar}<span className="small muted">{next + 1}/{TOTAL}</span><button className="link small" onClick={leave}>Bỏ qua</button></div>
      </div>
      <div className="wl-table">
        <SeatOval
          hero={node.hero} pot={price.total} antes={price.antes}
          seats={labels.map((label, p) => {
            const shover = call && p === node.opener, out = p < node.hero && !shover;
            return { label, stack: price.behind[p], act: p === node.hero ? 'bạn' : shover ? 'shove' : out ? 'fold' : 'chờ', inHand: !out, allIn: shover, bet: price.bets[p] };
          })}
        ><Card c={h.cards[0]} /><Card c={h.cards[1]} /></SeatOval>
      </div>
      <div className="wl-play">
        {/* Answered: the table says it all, and the verdict fits in its place without a scroll. */}
        <p className={last ? 'sr-only' : 'wl-prompt'} ref={promptRef} tabIndex={-1}>
          {call ? <><b>{labels[node.opener]}</b> all-in {fmtBb(stacks[node.opener])}bb, mọi người fold tới bạn ở <b>{hero}</b>, {stackText}.{node.hero < labels.length - 1 && ` Sau bạn còn ${labels.slice(node.hero + 1).join(', ')}.`}</>
            : <>Bạn ở <b>{hero}</b>, {stackText}. {node.hero ? `${node.hero > 1 ? node.hero + ' người' : 'Người'} trước đã fold.` : 'Bạn đi đầu tiên.'}</>}
        </p>
        <div className="ov-do">
          <div aria-live="polite">{last && (
            <div className="dr-verdict">
              <GradeBadge grade={gradeWelcome(h, last).grade} />
              <p className="wl-line">{welcomeLine(h, last)}</p>
              <p className="small muted">{welcomeWhy(h)}</p>
            </div>
          )}</div>
          {last ? <div className="row dr-next"><button className="primary" ref={nextRef} onClick={deal}>{next + 1 < TOTAL ? 'Tay tiếp' : 'Xem kết quả'}</button></div> : (
            <div className="row dr-actions wl-actions">
              <button className="dr-act-fold" onClick={() => act('fold')}>Fold<span className="small">bỏ bài</span></button>
              <button className="dr-play" onClick={() => act('play')}>{call ? 'Call' : 'All-in'}<span className="small">{call ? `thêm ${fmtBb(price.toCall)}bb${price.callAllIn ? ', là all-in' : ''}` : `đẩy hết ${fmtBb(stacks[node.hero])}bb`}</span></button>
            </div>
          )}
          {note && !last && <p className="small muted wl-note">{note}</p>}
        </div>
      </div>
    </section>
  );
}

/** Stable, so a new render (settings changed) does not take the focus again. */
const focusOnMount = (e: HTMLElement | null) => e?.focus({ preventScroll: true });

function Finish({ good, bar }: { good: number; bar: React.ReactNode }) {
  const settings = useTournamentSettings();
  return (
    <section className="wl wl-end" aria-labelledby="wl-h">
      <h2 id="wl-h" tabIndex={-1} ref={focusOnMount}>{good}/{TOTAL} nước đúng</h2>
      <div className="wl-bar">{bar}</div>
      <p>{good === TOTAL ? 'Bạn đi chuẩn cả năm tay, kể cả những tay dễ nhầm.' : (good >= 3 ? 'Khá đấy, năm tay này được chọn vì dễ nhầm.' : 'Năm tay này cố tình chọn loại dễ nhầm, nên sai là chuyện thường.') + ' Luyện thêm vài chục tay, app sẽ chỉ ra chỗ bạn hay mất EV nhất.'}</p>
      <div className="row dr-next">
        <button className="primary" onClick={() => void practise(settings)}>Luyện tiếp</button>
        <button onClick={() => { closeWelcome(); go('bot'); }}>Chơi trọn ván với bot</button>
        <button className="link" onClick={leave}>Vào trang Hôm nay</button>
      </div>
    </section>
  );
}
