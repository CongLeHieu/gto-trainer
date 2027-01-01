// "Kế hoạch luyện" (T-8): the plan of the day, the biggest leaks, the hands under review and the weekly trend, over the
// history of both drills. Lazy chunk (App.tsx); state and loading in planRun.ts, maths in lib/leaks.ts and lib/dailyPlan.ts.
import './trainingPlan.css';
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { openGlossary } from './beginner';
import { botHistory, loadBotHistory } from './botHistoryRun';
import { decisionLog } from './decisionLog';
import { fmtBb } from './display';
import { accText, EV_RATE, GroupTable } from './DrillStatsLine';
import { GradeBadge } from './GradeBadge';
import { PetalRing } from './PetalRing';
import { closeDone, marksOf, ensurePlan, load, planStore, startLeak, startStep, trainRows } from './planRun';
import { clearReal, loadReal, realHistory } from './realHandsRun';
import { Term } from './Term';
import { go, Place } from './places';
import { planBar } from './trainerView';
import { useOpenSettings, useTournamentSettings } from './TournamentSettings';
import { SUIT_SYMBOLS } from '../lib/cards';
import { EVENT_LABELS, tableLabel } from '../lib/tournament';
import { planMinutes, PlanStep, REVIEW_MAX, stepHands, stepTitle } from '../lib/dailyPlan';
import { BotDecision, botLeaks, botSpotLabel, botWorst, BOT_HISTORY_MAX, BOT_POT_LABELS } from '../lib/play/botHistory';
import { SITUATION_LABELS } from '../lib/hhAnalysis';
import { realLeaks, realWorst, REAL_MAX } from '../lib/realHands';
import { HANDS_A_DAY, handsToday } from '../lib/play/handsToday';
import { PLAY_SPOTS } from '../lib/play/spots';
import { authLoadState } from '../lib/db';
import { DRILL_STAGE_LABELS, DrillGrade, DrillStage, DrillStats, GRADE_LABELS, GRADE_LIMITS, isGood } from '../lib/drill';
import { effectiveOf, situationText } from '../lib/drillReport';
import {
  breakdown, counted, dayOf, dayText, DIR_LABELS, dueCards, FEW_N, GROUP_N, LEAK_MIN_N, LeakGroup, leakProfile, ReviewCard, reviewCards, REVIEW_DAYS, SRC_LABELS, weekly,
} from '../lib/leaks';

const NOTHING = 'Phần này không chơi được với Thiết lập giải hiện tại (loại giải, payout, giai đoạn hoặc số ghế đã khác). Đổi lại thiết lập giải để chơi tiếp.';
const LEAKS_SHOWN = 5;

/** Today's day number, updated when the page is shown again (a page left open overnight). */
function useToday(): number {
  const [day, setDay] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const f = () => setDay(dayOf(new Date()));
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  return day;
}

/** A drill is being opened (its chunk may still load): a second press would find the plan left and end the first one's bar. */
let starting = false;

export function TrainingPlan({ uid = '' }: { uid?: string }) {
  const settings = useTournamentSettings();
  const st = planStore.use();
  const log = decisionLog.use();
  const day = useToday();
  // While a stored session is being restored the signed-out plan is not shown (it would be another player's).
  const restoring = useSyncExternalStore(authLoadState.subscribe, authLoadState.get, authLoadState.get).startup === 'restoring';
  useEffect(() => { closeDone(); if (!restoring) { load(uid); loadBotHistory(uid); } }, [uid, restoring]);
  const mine = st.uid === uid && !restoring;
  const loaded = mine ? st.loaded : null;
  useEffect(() => { if (loaded) ensurePlan(settings, day); }, [loaded, settings, day]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- trainRows reads the stores behind `loaded` and `log`
  const { recent, history } = useMemo(() => trainRows(), [loaded, log]);
  const leaks = useMemo(() => leakProfile(recent), [recent]);
  const review = useMemo(() => reviewCards(history), [history]);
  const [msg, setMsg] = useState<{ text: string } | null>(null); // a new object each time: the same message again is shown again
  const run = (start: () => Promise<boolean>) => {
    if (starting) return;
    starting = true;
    setMsg(null);
    start().then((ok) => { if (!ok) setMsg({ text: NOTHING }); }, (e: Error) => setMsg({ text: `Không mở được drill: ${e.message}` })).finally(() => { starting = false; });
  };

  if (mine && st.err) {
    return (
      <div className="tp">
        <div className="panel"><h2>Kế hoạch luyện</h2><p className="error small" role="alert">{st.err}</p><div className="row"><button className="primary" onClick={() => load(uid)}>Thử lại</button><button onClick={() => go('pushfold')}>Luyện không cần kế hoạch</button></div></div>
        <Ways />
      </div>
    );
  }
  if (!loaded || st.plan?.day !== day) return <p className="muted" role="status">Đang tải lịch sử luyện tập…</p>;
  const n = counted(recent).length;
  const { steps } = st.plan, marks = steps.map((s) => marksOf(s, history, day)), hands = handsToday(day);
  const play = (s: PlanStep) => run(() => startStep(settings, s));
  return (
    <div className="drill tp">
    <Now steps={steps} marks={marks} play={play} msg={msg} leak={leaks[0]} n={n} hands={hands} />
    <div className="two-col">
      <div>
        <Steps steps={steps} done={marks.map((m) => m.length)} play={play} hands={hands} />
        {n > 0 && <Leaks leaks={leaks} n={n} play={(g) => run(() => startLeak(settings, g))} />}
        <RealHands uid={uid} play={(g) => run(() => startLeak(settings, g))} />
        <BotLeaks retry={() => loadBotHistory(uid)} />
      </div>
      <div>
        <Ways />
        {history.length > 0 && <Review cards={review.cards} learnt={review.learnt} day={day} />}
        <Weeks weeks={weekly(recent, 6, loaded.from)} />
        {n > 0 && (
          <div className="panel">
            <h3>Chi tiết điểm mạnh, yếu</h3>
            {(['pushfold', 'preflop'] as const).map((src) => {
              const groups = breakdown(recent, src).filter((g) => g.rows.length);
              return groups.length > 0 && (
                <details key={src}><summary>{SRC_LABELS[src]}</summary>{groups.map((g) => <GroupTable key={g.title} title={g.title} rows={g.rows} />)}</details>
              );
            })}
          </div>
        )}
        {!uid && <p className="muted small">Chưa đăng nhập: kế hoạch dựa trên 500 quyết định gần nhất của mỗi drill trong trình duyệt này. Đăng nhập trước khi luyện để giữ lịch sử lâu hơn.</p>}
      </div>
    </div>
    </div>
  );
}

const WAYS: [Place, string, string][] = [
  ['bot', 'Chơi với bot', 'Trọn ván, từ preflop tới river'],
  ['study', 'Tra lời giải', 'Tay nào nên raise, all-in, call hay fold'],
  ['hands', 'Soi hand đã chơi', 'Dán hand từ PokerStars, GGPoker'],
];

/** The other ways into the app, beside the plan. */
function Ways() {
  return (
    <ul className="tp-ways">
      {WAYS.map(([place, title, text]) => (
        <li key={place}><button onClick={() => go(place)}><b>{title}</b><span className="muted small">{text}</span></button></li>
      ))}
      <li className="small muted tp-help">Gặp từ lạ? <button className="link" onClick={(e) => { void openGlossary(null, e.currentTarget); }}>Mở bảng thuật ngữ</button></li>
    </ul>
  );
}

/** "Open / shove · 7–10bb" breaks only between its parts. */
const unbroken = (label: string) => label.replace(/(\d)–(\d)/g, '$1\u2060–\u2060$2').replace(/ \/ /g, '\u00a0/\u00a0');

/** The top of the page: how far the exercise is, where the player loses most, and one button to go on. */
function Now({ steps, marks, play, msg, leak, n, hands }: { steps: PlanStep[]; marks: (DrillGrade | null)[][]; play: (s: PlanStep) => void; msg: { text: string } | null; leak: LeakGroup | undefined; n: number; hands: number }) {
  const next = steps.findIndex((s, i) => marks[i].length < stepHands(s)), step = steps[next];
  // Back from the bar above a drill: the keyboard goes on from here.
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!planBar.get().back) return;
    planBar.set({ back: false });
    ref.current?.focus();
  }, []);
  // The buttons of the lists below report here too, and may be far down the page.
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg) note.current?.scrollIntoView({ block: 'nearest' }); }, [msg]);
  const graded = marks.flat().filter((g) => g !== null);
  const bots = Math.min(hands, HANDS_A_DAY), over = !step && bots >= HANDS_A_DAY;
  return (
    <section className="tp-now" aria-labelledby="tp-now-h">
      <h2 id="tp-now-h" className="sr-only">Hôm nay</h2>
      {step ? <PetalRing total={stepHands(step)} marks={marks[next]} unit="tay" /> : <PetalRing total={HANDS_A_DAY} marks={Array<null>(bots).fill(null)} unit="ván với bot" />}
      <div className="tp-say">
        {step ? (
          <>
            <p>{leak ? <>{leak.few ? 'Có thể bạn hay mất EV ở' : 'Bạn hay mất EV nhất ở'} <b>{unbroken(leak.label)}</b>{leak.few ? ' (mới có ít tay)' : leak.dir && <>: {DIR_LABELS[leak.dir]}</>}.</>
              : n < LEAK_MIN_N ? 'Chơi vài chục tay, app sẽ chỉ ra chỗ bạn hay mất EV.' : 'Chưa thấy chỗ nào bạn mất EV rõ rệt.'}</p>
            <p className="muted">{steps.length > 1 && `Bài ${next + 1}/${steps.length}: `}{unbroken(stepTitle(step))}, khoảng {planMinutes(stepHands(step) - marks[next].length)} phút.</p>
          </>
        ) : <p>{over ? 'Xong kế hoạch hôm nay. Ngày mai có kế hoạch mới từ kết quả hôm nay.' : 'Xong phần luyện hôm nay. Giờ chơi vài ván với bot để dùng những gì vừa luyện.'}{graded.length > 0 && <> Hôm nay đúng <b>{graded.filter(isGood).length}/{graded.length}</b> tay luyện.</>}</p>}
        {step ? <button ref={ref} className="primary" onClick={() => play(step)}>{marks[next].length || next > 0 ? 'Đi tiếp' : 'Bắt đầu'}</button>
          : <button ref={ref} className={over ? undefined : 'primary'} onClick={() => go(over ? 'pushfold' : 'bot')}>{over ? 'Luyện thêm' : 'Chơi với bot'}</button>}
        {msg && <p ref={note} className="warn small" role="alert">{msg.text}</p>}
      </div>
    </section>
  );
}

/** Every exercise of the day, to pick one out of order. */
function Steps({ steps, done, play, hands }: { steps: PlanStep[]; done: number[]; play: (s: PlanStep) => void; hands: number }) {
  const left = steps.reduce((a, s, i) => a + stepHands(s) - done[i], 0);
  return (
    <div className="panel">
      <h2>Kế hoạch hôm nay</h2>
      {left > 0 && <p className="muted small">Còn khoảng {planMinutes(left)} phút luyện. Tay chơi hôm nay được tính cho kế hoạch ngày mai.</p>}
      <ol className="tp-steps">
        {steps.map((s, i) => {
          const of = stepHands(s), over = done[i] >= of;
          return (
            <li key={i} className={over ? 'tp-done' : undefined}>
              <span className="tp-what">{stepTitle(s)}</span>
              <span className="tp-count">{over ? 'Xong' : `${done[i]}/${of}`}</span>
              {!over && <button onClick={() => play(s)}>{done[i] ? 'Tiếp tục' : 'Bắt đầu'}<span className="sr-only"> {stepTitle(s)}</span></button>}
            </li>
          );
        })}
        <li className={hands >= HANDS_A_DAY ? 'tp-done' : undefined}>
          <span className="tp-what">Chơi với bot, mỗi ván từ preflop tới river</span>
          <span className="tp-count">{hands >= HANDS_A_DAY ? 'Xong' : `${hands}/${HANDS_A_DAY}`}</span>
          {hands < HANDS_A_DAY && <button onClick={() => go('bot')}>{hands ? 'Tiếp tục' : 'Bắt đầu'}<span className="sr-only"> chơi với bot</span></button>}
        </li>
      </ol>
    </div>
  );
}

const where = (l: LeakGroup): string => [l.position && `vị trí ${l.position}`, l.stage && DRILL_STAGE_LABELS[l.stage as DrillStage]].filter(Boolean).join(', ');

function Leaks({ leaks, n, play }: { leaks: LeakGroup[]; n: number; play: (group: string) => void }) {
  return (
    <div className="panel">
      <h2>Điểm yếu lớn nhất</h2>
      {!leaks.length ? (
        <p className="small">
          {n < LEAK_MIN_N ? 'Chưa đủ dữ liệu: chơi vài chục tay ở drill Push/fold hoặc Preflop, trang này sẽ chỉ ra tình huống bạn mất nhiều EV nhất.'
            : `Chưa thấy tình huống nào mất EV rõ rệt (cần từ ${LEAK_MIN_N} tay mỗi loại và có lỗi lặp lại).`}
        </p>
      ) : (
        <ol className="tp-leaks">
          {leaks.slice(0, LEAKS_SHOWN).map((l) => (
            <li key={l.key}>
              <div className="tp-what">
                <b>{l.label}</b> <span className="muted small">{SRC_LABELS[l.src]}</span>
                <p className="small">
                  {l.mistakes}/{l.stats.n} quyết định lệch hoặc sai · <Term id="ev-loss">{EV_RATE}</Term> {l.stats.bbPer100.toFixed(0)}bb
                  {!l.few && l.dir && <> · chủ yếu <b>{DIR_LABELS[l.dir]}</b></>}
                  {!l.few && where(l) && <> · mất nhiều nhất ở {where(l)}</>}
                  {l.few && <span className="muted"> · ít dữ liệu, chưa chắc chắn</span>}
                </p>
              </div>
              <button onClick={() => play(l.key)}>Luyện<span className="sr-only"> {l.label}</span></button>
            </li>
          ))}
        </ol>
      )}
      <details className="dr-grading">
        <summary className="small">Cách xếp hạng</summary>
        <p className="muted small">
          Mỗi nhóm là một loại tình huống ở một khoảng stack, tính trên {GROUP_N} tay gần nhất của nhóm, bỏ tay drill lại và tay hết giờ. Xếp theo EV mất mỗi tay; nhóm ít tay
          được kéo về mức trung bình của bạn và một tay chỉ tính tối đa 3bb, để một lỗi lớn không quyết định thứ hạng. Tình huống preflop hiếm gặp (như gặp 4-bet) được xếp thấp hơn. Dưới {FEW_N} tay, thứ hạng còn dễ đổi. Các cấp độ
          khó chia nhiều tay sát ngưỡng hơn, nên EV mất giữa các cấp không so sánh trực tiếp được. Lời giải dùng để chấm là xấp xỉ, không phải GTO chính xác.
        </p>
      </details>
    </div>
  );
}

/** "Ah 5h" as "A♥ 5♥". */
const suited = (cards: string) => cards.replace(/([2-9TJQKA])([cdhs])/g, (_, r: string, s: string) => r + SUIT_SYMBOLS['cdhs'.indexOf(s)]);
const MODEL_TEXT = { chip: 'theo chip', bounty: 'theo chip và bounty', icm: 'theo ICM' } as const;

/** The player's own tournament hands (T-8b): where they lose most, and the drill of it. */
function RealHands({ uid, play }: { uid: string; play: (group: string) => void }) {
  const settings = useTournamentSettings(), openSettings = useOpenSettings();
  const { rows, loading, err } = realHistory.use();
  const leaks = useMemo(() => realLeaks(rows), [rows]), worst = useMemo(() => realWorst(rows), [rows]);
  const hands = useMemo(() => new Set(rows.map((r) => r.hand_no)).size, [rows]);
  const [ask, setAsk] = useState(false), [msg, setMsg] = useState('');
  const open = <button className="link" onClick={() => go('hands')}>Soi hand</button>;
  if (!rows.length && !err) return null; // "Soi hand đã chơi" above is the way in
  return (
    <div className="panel">
      <h2>Hand thật của bạn</h2>
      {err ? <p className="error small" role="alert">{err} <button className="link" onClick={() => void loadReal(uid)}>Thử lại</button></p>
        : loading ? <p className="muted small" role="status">Đang tải hand thật…</p>
          : (
            <>
              <p className="muted small">{rows.length >= REAL_MAX ? `${REAL_MAX} quyết định gần nhất` : `${rows.length} quyết định preflop được chấm`} trong {hands} hand.{!leaks.length && ' Chưa thấy loại tình huống nào sai lặp lại.'} Thêm hand ở {open}.</p>
              {leaks.length > 0 && (
                <ol className="tp-leaks">
                  {leaks.slice(0, 3).map((l) => (
                    <li key={l.key}>
                      <div className="tp-what">
                        <b>{l.label}</b>
                        <p className="small">
                          {l.mistakes}/{l.n} quyết định lệch hoặc sai · {Math.round(100 * l.share)}% tổng EV mất
                          {l.dir && <> · chủ yếu <b>{DIR_LABELS[l.dir]}</b></>}{l.few && <span className="muted"> · ít dữ liệu, chưa chắc chắn</span>}
                        </p>
                      </div>
                      {l.group && <button onClick={() => play(l.group!)}>Luyện<span className="sr-only"> {l.label}</span></button>}
                    </li>
                  ))}
                </ol>
              )}
              {leaks.some((l) => l.group) && <p className="muted small">Bài luyện chia ván theo giải trong Thiết lập giải ({EVENT_LABELS[settings.eventType]}, {tableLabel(settings.tableSize)}), không phải đúng giải và giai đoạn của các hand này. <button className="link" onClick={() => openSettings()}>Đổi cho giống</button></p>}
              {worst.length > 0 && (
                <details>
                  <summary className="small">Quyết định tốn nhất ({worst.length})</summary>
                  <ul className="tp-worst small">
                    {worst.map((r) => (
                      <li key={`${r.hand_no} ${r.seq}`}>
                        <b>{suited(r.spot.cards)}</b> <GradeBadge grade={r.grade} /> mất {fmtBb(Math.round(10 * r.ev_loss_bb) / 10)}bb {MODEL_TEXT[r.model]}
                        <br /><span className="muted">{SITUATION_LABELS[r.kind]} · {r.spot.position} · {r.spot.players} người · {fmtBb(Math.round(10 * r.spot.stack) / 10)}bb · hand #{r.hand_no}</span>
                        <br />Bạn chọn {r.spot.act}, tốt nhất là <b>{r.spot.bestAct}</b>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <p className="small">
                {ask ? <>Xoá kết quả của {hands} hand đã lưu? <button onClick={() => { setAsk(false); setMsg(''); clearReal(uid).catch((e: Error) => setMsg(e.message)); }}>Xoá</button> <button className="link" onClick={() => setAsk(false)}>Giữ lại</button></>
                  : <button className="link" onClick={() => setAsk(true)}>Xoá hand đã lưu</button>}
              </p>
              {msg && <p className="error small" role="alert">{msg}</p>}
            </>
          )}
    </div>
  );
}

/** The bot game at the table where a leak costs most. */
async function playAt(spot: string) {
  if (!PLAY_SPOTS.some((s) => s.id === spot)) { go('mini'); return; }
  // a session against the unnamed opponent keeps its own table
  const { HIDDEN, inPlay, playStore, setConfig } = await import('./playBotRun'); // the bot game's chunk: not with the plan
  const { config, session } = playStore.get();
  if (!(config.bot === HIDDEN && session && !session.revealed) && !inPlay(playStore.get())) setConfig({ spot });
  go('bot');
}

/** Deals the hand of a costly decision again in "Đấu bot". */
async function playAgain(r: BotDecision): Promise<string> {
  const { canReplay, replayHand } = await import('./playBotRun');
  if (!canReplay(r)) return 'Ván này không chia lại được nữa: bộ flop của bot đã đổi từ lúc đó.';
  if (!replayHand(r)) return 'Bạn đang có ván chưa xong ở Đấu bot: chơi xong ván đó rồi quay lại đây.';
  go('bot');
  return '';
}

const potText = (r: BotDecision) => (r.spot.pot ? `${BOT_POT_LABELS[r.spot.pot]} · ` : '');

/** The whole hands against the bots (T-11e): where the EV goes, by street, and the costliest decisions. */
function BotLeaks({ retry }: { retry: () => void }) {
  const { rows, loading, err } = botHistory.use(), [no, setNo] = useState('');
  const leaks = useMemo(() => botLeaks(rows), [rows]), worst = useMemo(() => botWorst(rows), [rows]);
  const hands = useMemo(() => new Set(rows.map((r) => r.hand_id)).size, [rows]);
  if (!rows.length && !err && !loading) return null;
  return (
    <div className="panel">
      <h2>Ván đấu với bot</h2>
      {err ? <p className="error small" role="alert">{err} <button className="link" onClick={retry}>Thử lại</button></p>
        : loading ? <p className="muted small" role="status">Đang tải các ván với bot…</p>
          : (
            <>
              <p className="muted small">{rows.length >= BOT_HISTORY_MAX ? `${BOT_HISTORY_MAX} quyết định gần nhất` : `${rows.length} quyết định được chấm`} trong {hands} ván.{!leaks.length && ' Chơi thêm để thấy vòng nào mất nhiều EV.'}</p>
              {leaks.length > 0 && (
                <ol className="tp-leaks">
                  {leaks.slice(0, 3).map((l) => (
                    <li key={l.key}>
                      <div className="tp-what">
                        <b>{l.label}</b>
                        <p className="small">
                          {l.mistakes}/{l.n} quyết định lệch hoặc sai · {Math.round(100 * l.share)}% tổng EV mất
                          {l.few ? <span className="muted"> · ít dữ liệu, chưa chắc chắn</span> : l.dir && <> · chủ yếu <b>{DIR_LABELS[l.dir]}</b></>}
                        </p>
                      </div>
                      <button onClick={() => void playAt(l.spot)}>Chơi<span className="sr-only"> ở bàn mất nhiều nhất: {l.label}</span></button>
                    </li>
                  ))}
                </ol>
              )}
              {worst.length > 0 && (
                <details>
                  <summary className="small">Quyết định tốn nhất ({worst.length})</summary>
                  <ul className="tp-worst small">
                    {worst.map((r) => (
                      <li key={r.hand_id}>
                        <b>{suited(r.spot.cards)}</b>{r.spot.board && <> trên <b>{suited(r.spot.board)}</b></>} <GradeBadge grade={r.grade} /> mất {fmtBb(Math.round(10 * r.ev_loss_bb) / 10)}bb
                        <br /><span className="muted">{botSpotLabel(r.spot)} · bạn ngồi {r.spot.seat} · {potText(r)}pot {fmtBb(Math.round(10 * r.pot_bb) / 10)}bb</span>
                        <br />Bạn chọn {r.spot.act}, {r.bot === 'hidden' || r.bot === 'gto' ? 'tốt nhất là' : 'tốt nhất trước bot này là'} <b>{r.spot.bestAct}</b>
                        {r.spot.again && <><br /><button className="link" onClick={() => void playAgain(r).then(setNo)}>Chơi lại ván này</button></>}
                      </li>
                    ))}
                  </ul>
                  {no && <p className="small warn" role="alert">{no}</p>}
                </details>
              )}
              <p className="muted small">Với bot có điểm yếu, điểm so với cách khai thác tốt nhất; với bot GTO và đối thủ ẩn danh, so với solver. Mỗi quyết định tính tối đa 5bb.</p>
            </>
          )}
    </div>
  );
}

/** Situation of a card, without its answer. */
function cardText({ row }: ReviewCard): string {
  if (row.src === 'preflop') return `${row.rec.spot.title} · ${fmtBb(row.rec.stack_bb)}bb`;
  return `${row.position} · ${situationText(row.rec)} · ${fmtBb(effectiveOf(row.rec))}bb`;
}

function Review({ cards, learnt, day }: { cards: ReviewCard[]; learnt: number; day: number }) {
  const due = useMemo(() => dueCards(cards, day), [cards, day]);
  const shown = useMemo(() => [...cards].sort((a, b) => a.due - b.due).slice(0, 15), [cards]);
  return (
    <div className="panel">
      <h3>Ôn lại tay từng sai</h3>
      <p className="small">Đến hạn: <b>{due.length}</b> · Đang theo dõi: <b>{cards.length}</b> · Đã qua đủ {REVIEW_DAYS.length} lần ôn: <b>{learnt}</b></p>
      {!cards.length && <p className="muted small">Chưa có tay nào cần ôn. Tay bạn chơi sai trong hai drill push/fold và preflop sẽ tự quay lại đây sau {REVIEW_DAYS[0]} ngày. Câu sai ở «Gặp shove và call» thì kế hoạch xếp thêm cả bài đó.</p>}
      {due.length > REVIEW_MAX && <p className="muted small">Mỗi ngày kế hoạch lấy tối đa {REVIEW_MAX} tay, các tay còn lại chờ những ngày sau.</p>}
      {shown.length > 0 && (
        <details>
          <summary className="small">Lịch ôn ({shown.length < cards.length ? `${shown.length} tay gần nhất` : `${cards.length} tay`})</summary>
          <div className="scroll-x">
            <table className="icm-table small">
              <thead><tr><th>Ngày</th><th>Tay</th><th>Tình huống</th></tr></thead>
              <tbody>{shown.map((c) => <tr key={c.key}><td>{c.due <= day ? 'hôm nay' : dayText(c.due)}</td><td><b>{c.row.rec.hand}</b></td><td>{cardText(c)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      )}
      <details>
        <summary className="small">Cách ôn lại</summary>
        <p className="muted small">
          Tay bị chấm {GRADE_LABELS.mistake} hoặc {GRADE_LABELS.blunder} (mất từ {GRADE_LIMITS.inaccuracy}bb) quay lại sau {REVIEW_DAYS.join(', ')} ngày. Trả lời đúng thì sang bước sau, {GRADE_LABELS.inaccuracy} thì
          mai ôn lại ở bước cũ, sai thì về {REVIEW_DAYS[0]} ngày. Kế hoạch lấy các tay mất nhiều EV nhất và các tay chờ lâu nhất. Tay chơi với payout, bounty hoặc giai đoạn ICM khác sẽ chờ đến khi
          Thiết lập giải trở lại như lúc chơi, vì đáp án có thể khác.
        </p>
      </details>
    </div>
  );
}

const cells = (s: DrillStats | null) => (s ? <><td className="numc">{s.n}</td><td className="numc">{accText(s)}</td><td className="numc">{s.bbPer100.toFixed(0)}bb</td></> : <><td className="numc">—</td><td className="numc">—</td><td className="numc">—</td></>);

function Weeks({ weeks }: { weeks: ReturnType<typeof weekly> }) {
  if (!weeks.length) return null;
  const srcs = ['pushfold', 'preflop'] as const;
  return (
    <div className="panel">
      <h3>Tiến bộ theo tuần</h3>
      <div className="scroll-x" tabIndex={0} role="region" aria-label="Bảng tiến bộ theo tuần">
        <table className="icm-table small tp-weeks">
          <thead>
            <tr><th rowSpan={2}>Tuần từ</th>{srcs.map((s) => <th key={s} colSpan={3} className="numc">{SRC_LABELS[s]}</th>)}</tr>
            <tr>{srcs.map((s) => <Fragment key={s}><th className="numc">Số QĐ</th><th className="numc">Accuracy /100</th><th className="numc"><Term id="ev-loss">EV mất <span style={{ whiteSpace: 'nowrap' }}>/100 QĐ</span></Term></th></Fragment>)}</tr>
          </thead>
          <tbody>{weeks.map((w) => <tr key={w.start}><td>{dayText(w.start)}</td>{cells(w.pushfold)}{cells(w.preflop)}</tr>)}</tbody>
        </table>
      </div>
      <p className="muted small">{EV_RATE}: EV mất (bb) trên 100 quyết định, càng thấp càng tốt. Không tính tay drill lại, tay hết giờ và bài luyện điểm yếu. Lên cấp độ khó hơn thì số này thường tăng, vì cấp cao chia nhiều tay sát ngưỡng hơn.</p>
    </div>
  );
}
