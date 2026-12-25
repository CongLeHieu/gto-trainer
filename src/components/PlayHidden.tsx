// The session against an unnamed opponent (T-11c, docs/BOTS.md): notes on what it did, the guess, then the answer with the
// choices that gave it away. The maths is lib/play/hidden.ts.
import { useEffect, useRef, useState } from 'react';
import { reveal, setConfig } from './playBotRun';
import { cardToString } from '../lib/cards';
import { signed } from '../lib/format';
import { BotId, botOf } from '../lib/play/bots';
import { evidence, hasExploit, HiddenRecord, HiddenSession, notes, sessionTypes, tells } from '../lib/play/hidden';
import { BLUFF_EQUITY } from '../lib/play/review';

const STREET_LABELS = { preflop: 'preflop', flop: 'flop', turn: 'turn', river: 'river' } as const;
const pct = (x: number) => `${Math.round(100 * x)}%`;
/**
 * Hands worth playing before the guess. Simulated on btn40 (120 hands per type): an observer who knows every type's exact
 * frequencies names the right one about 8 times in 10 after 20 hands, 6 in 10 after 10.
 */
const ENOUGH_HANDS = 20;

function Notes({ s }: { s: HiddenSession }) {
  const rows = notes(s);
  if (!rows.length) return <p className="muted small">Chưa có gì để ghi: bot chưa phải quyết định trong các ván vừa rồi.</p>;
  return (
    <>
      <table className="pb-notes small">
        <thead><tr><th scope="col">Tình huống</th><th scope="col">Bot</th><th scope="col">Solver</th></tr></thead>
        <tbody>{rows.map((n) => <tr key={n.label}><th scope="row">{n.label}</th><td>{n.done}/{n.of}</td><td>{n.expected.toFixed(1)}</td></tr>)}</tbody>
      </table>
      <p className="muted small">Cột Solver: số lần solver làm vậy, tính trung bình với đúng các tay bot đã cầm. Lệch một hai lần có thể chỉ là ngẫu nhiên. Tay yếu là tay dưới {100 * BLUFF_EQUITY}% equity.</p>
    </>
  );
}

const Totals = ({ s }: { s: HiddenSession }) => (
  <p className="small">
    <b>{s.totals.hands}</b> ván · thắng/thua <b>{signed(s.totals.net, 1)}bb</b> · EV mất so với GTO <b>{s.totals.lost.toFixed(1)}bb</b>
    {s.revealed && hasExploit(s) && <> · so với cách khai thác tốt nhất <b>{s.totals.exploitLost.toFixed(1)}bb</b></>}
  </p>
);

export function PlayHidden({ session: s, record, busy }: { session: HiddenSession; record: HiddenRecord; busy: boolean }) {
  // the answer takes the focus from the button it replaces, but not when the page opens on it
  const asked = useRef(false);
  if (!s.revealed) asked.current = true;
  return s.revealed ? <Answer s={s} record={record} focus={asked.current} /> : <Guess s={s} busy={busy} />;
}

function Guess({ s, busy }: { s: HiddenSession; busy: boolean }) {
  const [pick, setPick] = useState<BotId | null>(null);
  const { hands } = s.totals;
  return (
    <div className="panel pb-hidden">
      <h3>Đối thủ này là kiểu nào?</h3>
      {hands === 0 ? <p className="muted small">Chơi xong ván đầu tiên rồi bạn có thể đoán bất cứ lúc nào.</p> : (
        <>
          <Totals s={s} />
          <details>
            <summary className="small">Sổ ghi về đối thủ</summary>
            <Notes s={s} />
          </details>
        </>
      )}
      <fieldset className="pb-types">
        <legend className="small">Các kiểu có thể gặp, khả năng ban đầu như nhau</legend>
        {sessionTypes(s).map((b) => (
          <label key={b.id}>
            <input type="radio" name="pb-guess" value={b.id} checked={pick === b.id} onChange={() => setPick(b.id)} />
            <span><b>{b.name}</b> <span className="small muted">{b.weakness}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="row">
        <button disabled={busy || !hands || !pick} onClick={() => reveal(pick)}>Đoán và xem đáp án</button>
        {hands > 0 && <button className="link small" disabled={busy} onClick={() => reveal(null)}>Xem đáp án không đoán</button>}
      </div>
      <p className="muted small">
        {busy && hands > 0 ? 'Chơi xong ván này rồi hãy đoán. ' : ''}
        {hands < ENOUGH_HANDS ? `Nên chơi khoảng ${ENOUGH_HANDS} ván: ít hơn thì may rủi còn che mất điểm yếu.` : 'Đã đủ ván để đoán có cơ sở.'}
        {' '}Đoán là kết thúc phiên.
      </p>
    </div>
  );
}

function Answer({ s, record, focus }: { s: HiddenSession; record: HiddenRecord; focus: boolean }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) head.current?.focus(); }, [focus]);
  const bot = botOf(s.bot), flawed = hasExploit(s), right = s.guess === s.bot;
  const odds = evidence(s), moments = tells(s);
  const of = (id: BotId) => odds.find((x) => x.bot.id === id)!.p;
  return (
    <div className="panel pb-hidden">
      <h3 ref={head} tabIndex={-1}>{s.guess === null ? 'Đáp án' : right ? 'Đúng rồi' : 'Chưa đúng'}: đối thủ là {flawed ? `bot “${bot.name}”` : 'bot GTO'}</h3>
      {s.guess !== null && !right && (
        <p className="small">
          Bạn đoán “{botOf(s.guess).name}”. {of(s.guess) > of(s.bot) ? 'Với những ván đã chơi, đoán như vậy là có lý: bot chưa để lộ kiểu thật.' : 'Những ván đã chơi nghiêng về đáp án hơn là về kiểu bạn đoán.'}
        </p>
      )}
      <p className="small">{flawed && <b>Điểm yếu: </b>}{bot.weakness}</p>
      <Totals s={s} />
      {flawed && (
        <>
          <h4>Những lúc bot lộ kiểu rõ nhất</h4>
          {moments.length === 0 ? <p className="small muted">Phiên này bot chưa có hành động nào lộ rõ điểm yếu.</p> : (
            <ul className="small pb-tells">
              {moments.map(({ step, bot: b, gto }, i) => (
                <li key={i}>Ván {step.hand}, {STREET_LABELS[step.street]}: <b>{step.label}</b> với {step.cards.map(cardToString).join(' ')}. Kiểu này làm vậy {pct(b)} số lần, bot GTO {gto < 0.01 ? 'gần như không bao giờ' : pct(gto)}.</li>
              ))}
            </ul>
          )}
        </>
      )}
      <h4>Các ván đã chơi nói gì</h4>
      <ul className="pb-odds small">
        {odds.map(({ bot: b, p }) => (
          <li key={b.id} className={b.id === s.bot ? 'pb-true' : undefined}>
            <span>{b.name}{b.id === s.bot && ' (đáp án)'}{b.id === s.guess && b.id !== s.bot && ' (bạn đoán)'}</span>
            <span className="pb-bar" aria-hidden="true"><span style={{ width: `${100 * p}%` }} /></span>
            <span>{p < 0.01 ? '<1%' : pct(p)}</span>
          </li>
        ))}
      </ul>
      <p className="muted small">Xác suất của từng kiểu, tính từ mọi quyết định của bot với đúng bài nó cầm, khi ban đầu các kiểu có khả năng như nhau.</p>
      <details>
        <summary className="small">Sổ ghi về đối thủ</summary>
        <Notes s={s} />
      </details>
      {record.guesses > 0 && <p className="small">Bạn đã đoán đúng <b>{record.right}/{record.guesses}</b> phiên (trên máy này).</p>}
      {flawed && <p><button onClick={() => setConfig({ bot: s.bot, spot: s.spot })}>Luyện tiếp với bot này</button></p>}
    </div>
  );
}
