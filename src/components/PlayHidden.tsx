// The session against an unnamed opponent (T-11c, docs/BOTS.md): notes on what it did, the guess, then the answer with the
// choices that gave it away. The maths is lib/play/hidden.ts.
import { useEffect, useRef, useState } from 'react';
import { reveal, setConfig } from './playBotRun';
import { cardToString } from '../lib/cards';
import { signed } from '../lib/format';
import { BotId, botOf } from '../lib/play/bots';
import { ENOUGH_HANDS, evidence, hasExploit, HiddenRecord, HiddenSession, missing, notes, Probe, sessionTypes, tells, verdict } from '../lib/play/hidden';
import { BLUFF_EQUITY } from '../lib/play/review';

const STREET_LABELS = { preflop: 'preflop', flop: 'flop', turn: 'turn', river: 'river' } as const;
const pct = (x: number) => `${Math.round(100 * x)}%`;
const PROBES: Record<Exclude<Probe, 'hands'>, string> = {
  '3bet': '3-bet khi bot open',
  bet: 'bet hoặc raise sau flop để xem bot fold, call hay raise',
  check: 'check để xem bot có bet với tay yếu không',
};

function Notes({ s }: { s: HiddenSession }) {
  const rows = notes(s);
  if (!rows.length) return <p className="muted small">Chưa có gì để ghi: bot chưa phải quyết định trong các ván vừa rồi.</p>;
  return (
    <>
      <table className="pb-notes small">
        <thead><tr><th scope="col">Tình huống</th><th scope="col">Bot</th><th scope="col">Bot GTO</th></tr></thead>
        <tbody>{rows.map((n) => <tr key={n.label} className={n.clear ? 'pb-clear' : undefined}><th scope="row">{n.label}</th><td>{n.done}/{n.of}</td><td>{n.expected.toFixed(1)}</td></tr>)}</tbody>
      </table>
      <p className="muted small">
        Cột Bot GTO: số lần trung bình bot GTO làm vậy với đúng các tay đó. Dòng in đậm là lệch nhiều hơn mức may rủi thường gặp; các dòng khác có thể chỉ là ngẫu nhiên.
        Tay yếu: dưới {100 * BLUFF_EQUITY}% equity so với cả range của bạn ở đầu vòng.
      </p>
    </>
  );
}

const Totals = ({ s }: { s: HiddenSession }) => (
  <p className="small">
    <b>{s.totals.hands}</b> ván · thắng/thua <b>{signed(s.totals.net, 1)}bb</b> · EV mất so với GTO <b>{s.totals.lost.toFixed(1)}bb</b>
    {s.revealed && hasExploit(s) && <> · so với cách khai thác tốt nhất, nếu biết trước kiểu của bot, <b>{s.totals.exploitLost.toFixed(1)}bb</b></>}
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
  const { hands } = s.totals, need = missing(s), tries = need.flatMap((x) => (x === 'hands' ? [] : [PROBES[x]]));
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
        {need.includes('hands') && `Nên chơi ít nhất ${ENOUGH_HANDS} ván: ít hơn thì may rủi còn che mất điểm yếu. `}
        {tries.length > 0 ? `Muốn thấy rõ hơn, hãy thử thêm: ${tries.join('; ')}.` : !need.length && 'Bạn đã thấy đủ tình huống để đoán có cơ sở.'}
        {' '}Đoán là kết thúc phiên.
      </p>
    </div>
  );
}

function verdictText(s: Parameters<typeof verdict>[0]): string {
  const { verdict: v, top } = verdict(s);
  switch (v) {
    case 'right': return 'Các ván đã chơi cũng ủng hộ đáp án này.';
    case 'lucky': return 'Nhưng các ván đã chơi chưa đủ rõ, nên lần này có phần may.';
    case 'even': return 'Các ván đã chơi chưa phân biệt được kiểu này với đáp án.';
    case 'fair': return 'Với những ván đã chơi, đoán như vậy là có lý, dù không đúng.';
    case 'off': return `Các ván đã chơi nghiêng về “${top.bot.name}” hơn (${pct(top.p)}).`;
  }
}

function Answer({ s, record, focus }: { s: HiddenSession; record: HiddenRecord; focus: boolean }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) head.current?.focus(); }, [focus]);
  const bot = botOf(s.bot), flawed = hasExploit(s), right = s.guess === s.bot;
  const odds = evidence(s), moments = tells(s);
  return (
    <div className="panel pb-hidden">
      <h3 ref={head} tabIndex={-1}>{s.guess === null ? 'Đáp án' : right ? 'Đúng rồi' : 'Chưa đúng'}: đối thủ là {flawed ? `bot “${bot.name}”` : 'bot GTO'}</h3>
      {s.guess !== null && <p className="small">{!right && `Bạn đoán “${botOf(s.guess).name}”. `}{verdictText({ ...s, guess: s.guess })}</p>}
      <p className="small">{flawed && <b>Điểm yếu: </b>}{bot.weakness}</p>
      <Totals s={s} />
      {flawed && (
        <>
          <h4>Những lúc bot lộ kiểu rõ nhất</h4>
          {moments.length === 0 ? <p className="small muted">Phiên này bot chưa có hành động nào lộ rõ điểm yếu.</p> : (
            <ul className="small pb-tells">
              {moments.map(({ step, bot: b, gto }, i) => (
                <li key={i}>Ván {step.hand}, {STREET_LABELS[step.street]}: <b>{step.label}</b> với {step.cards.map(cardToString).join(' ')}. Với đúng tay này ở đây, kiểu này làm vậy {pct(b)} số lần, bot GTO {gto < 0.01 ? 'gần như không bao giờ' : pct(gto)}.</li>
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
