// The hand against a bot on screen, shared by the single hands (PlayBot.tsx) and the mini-tournament (PlayMini.tsx): the table with the
// player's options, the review with the grades, and the keyboard.
import { ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import './playBot.css';
import { useGlossaryOpen } from './beginner';
import { Card } from './Card';
import { GradeBadge } from './GradeBadge';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { OvalSeat, SeatOval } from './SeatOval';
import { openInStudy } from './studyLink';
import { useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { buttonPos, positionLabels } from '../lib/chips';
import { isGood } from '../lib/drill';
import { classOf } from '../lib/hands';
import { fmtBb, signed } from '../lib/format';
import { isFlawed } from '../lib/play/bots';
import { Choice, ExploitGrade, PlayDecision, PlayStreet, PlayView, SizeRange, Who } from '../lib/play/playHand';
import { visibleBottom } from './places';
import { DEEP_JAM_BB } from '../lib/play/fairGrade';
import { botPlay, deviation, deepJamBest, handText, mainGrade, noGradeText, RAISED_BY_FLOATER, rareChoice, waitText, weaknessFits, weaknessText } from '../lib/play/review';
import { ALLIN_FROM } from '../lib/play/sizes';
import { playGame } from '../lib/play/spots';
import { pctRow, preflopGameFromSettings, studyChoice } from '../lib/preflopStudy';

export const STREET_LABELS: Record<PlayStreet, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };
const NAMES: Record<Who, string> = { hero: 'Bạn', bot: 'Bot' };
const bb = (x: number) => `${fmtBb(Math.round(x * 10) / 10)}bb`;

type Option = PlayDecision['options'][number];
const KEYS: Record<Option['kind'], string> = { fold: 'F', check: 'C', call: 'C', bet: 'B', raise: 'R', allin: 'A' };
/** The key of each option, as in the drills (B-112): F fold, C check / call, B bet, R raise, A all-in; two sizes by their numbers, which work for all (the letter: the smaller one). */
export const keysOf = (options: readonly Option[]): string[] => options.map((o, i) => (options.filter((x) => x.kind === o.kind).length === 1 ? KEYS[o.kind] : String(i + 1)));
/** The option a key stands for, or -1. */
export const optionOf = (options: readonly Option[], key: string): number => (/^[1-9]$/.test(key) ? (+key <= options.length ? +key - 1 : -1) : options.findIndex((o) => KEYS[o.kind] === key.toUpperCase()));
/** An all-in of the shorter stack by the player who has more is a bet that puts the other all-in (B-102). */
const shown = (o: Option, who: Who, behind?: Record<Who, number>): string =>
  o.kind === 'allin' && behind && behind[who] > 0.05 ? `${o.label.replace('All-in', 'Đặt')} (${who === 'bot' ? 'đủ để bạn all-in' : 'hết stack của bot'})` : o.label;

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
      const i = optionOf(v.ask.options, e.key);
      if (i >= 0) now.current.act(i);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [get]);
}

/** When the player is asked something (or the hand is over), the table and the buttons are on screen. */
export function useTableInSight(table: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>, on: boolean, turn: unknown): void {
  useEffect(() => {
    const t = table.current, b = box.current;
    if (!on || !t || !b) return;
    // a phone holds the seats, the board and the buttons only when the table begins at the top of the screen
    if (matchMedia('(max-width: 560px)').matches) { if (b.getBoundingClientRect().bottom > visibleBottom() || t.getBoundingClientRect().top < 0) t.scrollIntoView({ block: 'start' }); }
    else if (b.getBoundingClientRect().bottom > visibleBottom()) b.scrollIntoView({ block: 'nearest' });
  }, [table, box, on, turn]);
}

/**
 * The hand on the table: the two seats, the board, what happened, the player's options and, when it is over, the outcome.
 * `behind`: chips (bb) a player has beyond the stack in play.
 */
export function HandTable({ v, dealing, act, next, behind }: {
  v: PlayView; dealing: boolean; act: (i: Choice) => void; next: { go: () => void; label: ReactNode } | null; behind?: Record<Who, number>;
}) {
  const ref = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const labels = positionLabels(playGame(v.spot).n);
  const done = v.status === 'done';
  // the focus stays in the hand when the buttons go; its end gives the focus to "Ván tiếp"
  useEffect(() => { if (mayTakeFocus(document.activeElement)) ref.current?.focus({ preventScroll: true }); }, [v.log.length]);
  // the options must be in sight when it is the player's turn (the first hand comes in below the page's heading)
  const box = useRef<HTMLDivElement>(null);
  useTableInSight(ref, box, !!v.ask || done, v.log.length);
  useEffect(() => { if (done && mayTakeFocus(document.activeElement)) button.current?.focus({ preventScroll: true }); }, [done]);
  const lastOf = (w: Who) => { const own = v.log.filter((d) => d.who === w), d = own[own.length - 1]; return d && d.street === v.street ? shown(d.options[d.chosen], w, behind) : ''; };
  const at = (x: number) => Math.round(x * 10) / 10;
  // The two of them face to face; everybody else has folded, the blinds they left are in the pot.
  const two = ([v.hero, v.bot] as const).map((x, i): OvalSeat => {
    const w = i ? 'bot' : 'hero', said = lastOf(w), stack = at(v.stack[w] + (behind?.[w] ?? 0));
    const folded = done && v.result!.end === 'fold' && v.result!.winner !== w;
    return {
      label: labels[x.seat], stack, act: folded ? (i ? 'đã fold, mở bài để học' : 'Fold') : said || (i ? '' : 'bạn'), say: !!said || folded, inHand: !folded, allIn: !done && stack < 0.05, bet: done ? 0 : at(v.bet[w]),
      name: i ? 'Bot' : undefined, cards: i && (done || v.runout) ? x.cards : null,
    };
  });
  const streets = (['preflop', 'flop', 'turn', 'river'] as const).map((s) => [s, v.log.filter((d) => d.street === s)] as const).filter(([, ds]) => ds.length > 0);
  return (
    <div className="dr-spot pb-table" ref={ref} tabIndex={-1} role="group" aria-label="Ván bài" aria-busy={v.status === 'think'}>
      <SeatOval seats={two} hero={0} button={[v.hero.seat, v.bot.seat].indexOf(buttonPos(labels.length))} pot={at(v.pot)} potLabel={done ? 'Pot đã chia' : v.street === 'preflop' ? 'Pot, có blind và ante' : undefined} board={v.board}>
        {v.hero.cards.map((c) => <Card key={c} c={c} />)}
      </SeatOval>
      <div className={`pb-do${done && !next ? ' pb-last' : ''}`} ref={box}>
        {v.ask && (
          <>
            <p className="dr-prompt" role="status">{STREET_LABELS[v.ask.street]}, pot {bb(v.ask.pot)}. {v.ask.options.some((o) => o.kind === 'call') ? `Bạn cần thêm ${bb(v.ask.toCall)} để theo.` : 'Đến lượt bạn.'}</p>
            <div className="row dr-actions">
              {v.ask.options.map((o, i) => (
                <button key={o.label} className="pfd-act" onClick={() => act(i)}>
                  {shown(o, 'hero', behind)}{o.kind === 'bet' && <span className="small"> {Math.round((100 * o.adds) / v.ask!.pot)}%</span>} <span className="kbd">({keysOf(v.ask!.options)[i]})</span>
                </button>
              ))}
            </div>
            {v.ask.size && <OwnSize key={v.log.length} range={v.ask.size} act={act} />}
            {v.ask.street === 'preflop' && v.ask.options.some((o) => o.kind === 'raise' || o.kind === 'allin') && v.stack.hero > 1 && (
              <p className="muted small pb-note">Preflop bot chỉ biết các cỡ ở trên.{v.ask.options.some((o) => o.kind === 'check') && v.ask.options.some((o) => o.kind === 'raise') && ` Raise${v.spot.stackBb >= DEEP_JAM_BB ? ' và all-in' : ''} ở đây không được chấm.`}{v.log.length === 0 && v.spot.opener < v.bot.seat - 1 && v.ask.options.some((o) => o.kind === 'raise') && ' Ở bàn thật bạn còn limp được.'}{v.stack.bot > 0.05 && !v.ask.options.some((o) => o.kind === 'raise') && ` Ở bàn thật bạn còn có thể ${v.ask.options.some((o) => o.kind === 'call' || o.kind === 'check') ? ['raise nhỏ', '3-bet nhỏ', '4-bet nhỏ'][Math.min(2, v.log.filter((d) => ['raise', 'allin'].includes(d.options[d.chosen].kind)).length)] : v.stack.hero > 2 ? 'limp hoặc raise nhỏ' : 'limp'}.`}</p>
            )}
            {v.ask.street === 'flop' && v.ask.size && <p className="muted small pb-note">Ở flop, cỡ tự nhập không được chấm.</p>}
          </>
        )}
        {v.status === 'think' && <p className="muted dr-prompt" role="status">{v.runout ? 'Hai bên đã all-in, chia nốt board…' : v.board.length > 3 ? 'Bot đang tính (vài giây)…' : 'Bot đang nghĩ…'}</p>}
        {done && (
          <>
            <Outcome v={v} />
            {next && <div className="row dr-next"><button className="primary" ref={button} disabled={dealing} onClick={next.go}>{next.label}</button></div>}
          </>
        )}
      </div>
      <ul className="small pb-log" aria-label="Diễn biến">
        {streets.map(([s, ds]) => <li key={s}><b>{STREET_LABELS[s]}</b> {ds.map((d) => `${NAMES[d.who]} ${shown(d.options[d.chosen], d.who, behind)}${d.options.length === 1 ? ' (tự động)' : ''}`).join(', ')}</li>)}
      </ul>
    </div>
  );
}

/** The sizes players use most: shares of the pot for a bet, multiples of the last bet for a raise. */
export function quickSizes(r: SizeRange): [string, number][] {
  const at = (x: number) => Math.round(10 * x) / 10;
  const all: [string, number][] = r.kind === 'bet'
    ? [['⅓ pot', at(r.base.level + r.base.pot / 3)], ['½ pot', at(r.base.level + r.base.pot / 2)], ['¾ pot', at(r.base.level + 0.75 * r.base.pot)], ['Pot', at(r.base.level + r.base.pot)]]
    : [['Tối thiểu', Math.ceil(10 * r.min - 1e-6) / 10], ['2.5x', at(2.5 * r.base.level)], ['3x', at(3 * r.base.level)], ['Pot', at(r.base.level + r.base.pot)]];
  return all.filter(([, x], i) => x >= r.min - 1e-9 && x <= ALLIN_FROM * r.max && all.findIndex(([, y]) => y === x) === i);
}

/** A bet or raise of the player's own size, in bb. */
export function OwnSize({ range: r, act, quick = false, limit = 'stack ngắn hơn trong hai bên' }: { range: SizeRange; act: (c: Choice) => void; /** Buttons that fill in the common sizes. */ quick?: boolean; limit?: string }) {
  const [text, setText] = useState('');
  const to = parseFloat(text.replace(',', '.')), ok = to >= r.min && to <= r.max + 0.05, jam = to > ALLIN_FROM * r.max;
  const name = r.kind === 'bet' ? 'Bet' : 'Raise lên', id = 'pb-own';
  const share = Math.round((100 * (to - r.base.level)) / r.base.pot);
  return (
    <form className="row pb-own" onSubmit={(e) => { e.preventDefault(); if (ok) act({ to: Math.min(to, r.max) }); }}>
      <label className="small" htmlFor={id}>Cỡ khác</label>
      <input id={id} inputMode="decimal" autoComplete="off" value={text} placeholder={`${fmtBb(r.min)}–${fmtBb(Math.floor(10 * r.max) / 10)}`} aria-invalid={text !== '' && !ok} onChange={(e) => setText(e.target.value)} />
      <span className="small">bb</span>
      <button disabled={!ok}>{ok && jam ? `All-in ${bb(r.max)}` : name}{ok && !jam && ` ${bb(to)}`}{ok && !jam && r.kind === 'bet' && <span className="small"> {share}%</span>}</button>
      {text !== '' && !ok && <span className="small" role="status">Từ {bb(r.min)} tới {fmtBb(Math.floor(10 * r.max) / 10)}bb ({limit})</span>}
      {quick && <span className="pb-quick">{quickSizes(r).map(([label, x]) => <button type="button" key={label} onClick={() => setText(String(x))}>{label}</button>)}</span>}
    </form>
  );
}

function Outcome({ v }: { v: PlayView }) {
  const r = v.result!;
  const made = (w: Who) => handText([...v[w].cards, ...v.board], [...v[w === 'hero' ? 'bot' : 'hero'].cards, ...v.board]);
  const flawed = isFlawed(v.opponent);
  const grades = v.log.flatMap((d) => { const x = mainGrade(v.opponent, d); return x?.grade && x.loss ? [{ d, grade: x.grade, lost: x.loss[d.chosen] }] : []; });
  const skipped = v.log.filter((d) => d.who === 'hero' && d.options.length > 1 && !mainGrade(v.opponent, d)?.grade).length;
  const worst = grades.filter((x) => !isGood(x.grade)).sort((a, b) => b.lost - a.lost)[0];
  return (
    <p className="pb-outcome" role="status">
      <b>{r.winner === null ? 'Chia pot' : r.winner === 'hero' ? 'Bạn thắng' : 'Bot thắng'} ({r.winner === 'bot' && 'bạn '}{signed(r.net, 1)}bb)</b>
      {r.end === 'showdown' ? <>. Bạn: {made('hero')}. Bot: {made('bot')}.</> : <>. {r.winner === 'hero' ? 'Bot' : 'Bạn'} fold.</>}
      {grades.length > 0 && <> EV mất {(flawed ? r.exploitLost : r.lost).toFixed(2)}bb{flawed && ' so với cách khai thác tốt nhất'} trong {grades.length} quyết định được chấm{skipped > 0 && `, ${skipped} quyết định không chấm`}.</>}
      {worst && <> Tốn nhất: {STREET_LABELS[worst.d.street].toLowerCase()} {worst.d.options[worst.d.chosen].label} (−{worst.lost.toFixed(2)}bb).</>}
    </p>
  );
}

const lossText = (x: number, right = false) => (x < 0.005 ? (right ? 'ổn' : 'tốt nhất') : `−${x.toFixed(2)}bb`);

/** Badge and EV lost of a graded choice. */
function Lost({ d, g }: { d: PlayDecision; g: Pick<ExploitGrade, 'grade' | 'loss'> }) {
  if (!g.grade || !g.loss) return null;
  const x = g.loss[d.chosen];
  return (
    <>
      <GradeBadge grade={g.grade} />
      {x >= 0.005 && <span className="small">mất {x.toFixed(2)}bb{d.street !== 'preflop' && ` (${x < 0.01 * d.pot ? 'dưới 1' : Math.round((100 * x) / d.pot)}% pot)`}</span>}
    </>
  );
}

/** Every decision of the hand: what was played, how often the solver plays each option with that hand, what it loses. */
export function HandReview({ v, again }: { v: PlayView; again?: () => void }) {
  const flawed = isFlawed(v.opponent), pushFold = !v.spot.pots.length, settings = useTournamentSettings();
  const own = useMemo(() => preflopGameFromSettings(settings, v.spot.stackBb), [settings, v.spot.stackBb]);
  const choiceOf = (d: PlayDecision) => (d.who === 'hero' && d.node ? studyChoice({ game: playGame(v.spot), node: d.node }, own) : null);
  return (
    <div className="panel pb-review">
      <h3>Xem lại ván</h3>
      <ol>
        {v.log.map((d, i) => {
          if (d.options.length === 1) return null; // automatic checks: in the log beside the table
          const share = d.freq && pctRow(d.freq), played = d.played && pctRow(d.played);
          const other = deviation(d);
          const choice = choiceOf(d);
          const tag = d.who === 'bot' ? botPlay(v.log, i) : null;
          const grade = mainGrade(v.opponent, d)?.grade;
          return (
            <li key={i} className={`pb-step pb-${d.who}${grade ? ` dr-g-${grade}` : ''}`}>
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
              {d.note && <p className="small">{flawed && 'Về điểm GTO: '}{d.note}</p>}
              {deepJamBest(d, v.spot.stackBb) && !d.note && <p className="small">Mô hình preflop all-in ở stack này nhiều hơn người chơi thật. Đừng học theo tần suất all-in ở đây.</p>}
              {d.who === 'hero' && d.street !== 'preflop' && d.street !== 'flop' && d.grade && !d.freq && <p className="small muted">Solver không tới đây với tay này. Điểm vẫn dùng được: nó so các lựa chọn của bạn trước đúng range và cách chơi của bot từ đây trở đi.</p>}
              {!flawed && rareChoice(d) && <p className="small">Solver gần như không chơi cách này, nhưng EV mất rất ít.</p>}
              {other && <p className="small">Trước bot này tốt nhất là <b>{d.options[other.exploit].label}</b>, còn solver thường {d.options[other.solver].label}{other.mixed && ' (cũng có lúc chơi như cách khai thác)'}. {other.waits ? waitText(d, other.exploit, d.street === 'river' && !v.heroOop, v.opponent) : weaknessFits(v.opponent, d, other.exploit, pushFold) && (v.opponent.id === 'floater' && d.options[other.exploit].kind === 'call' && v.log.slice(0, i).some((x) => x.who === 'hero' && x.street === d.street && x.options[x.chosen].kind === 'bet') ? RAISED_BY_FLOATER : `Điểm yếu của bot: ${weaknessText(v.opponent, pushFold)}`)}</p>}
              <p className="small muted pb-mix">
                {d.options.map((o, k) => (
                  <span key={o.label} className={k === d.chosen ? 'pb-chosen' : undefined}>
                    {o.label}{played ? ` ${played[k]}%${share && share[k] !== played[k] ? ` (solver ${share[k]}%)` : ''}` : share ? ` ${share[k]}%` : ''}
                    {d.who === 'hero' && (flawed && d.exploit?.grade && d.exploit.loss ? ` (khai thác ${lossText(d.exploit.loss[k], d.exploit.best !== undefined && k !== d.exploit.best)})` : flawed && !(d.grade && d.loss) ? '' : d.grade && d.loss && ` (${flawed ? 'GTO ' : ''}${lossText(d.loss[k], d.best !== undefined && k !== d.best)})`)}
                  </span>
                ))}
              </p>
              {choice && <p className="small"><button className="link" onClick={() => openInStudy({ model: 'chipEV', cls: classOf(...v.hero.cards), choice })}>Xem cả range trong Tra cứu</button></p>}
              {d.rare && <p className="small muted">Solver hiếm khi đi tới đây, nên bot chỉ chọn các hành động gần tốt nhất, không theo đúng tần suất.</p>}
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
      {v.spot.players !== 2 && !v.log.some(choiceOf) && <p className="muted small">Ván này được giải với BB ante 1bb và open {playGame(v.spot).openBb}bb. Đổi Thiết lập giải cho giống thì mở được range của từng quyết định trong Tra cứu.</p>}
      {again && <button onClick={again}>Chơi lại ván này</button>}
    </div>
  );
}
