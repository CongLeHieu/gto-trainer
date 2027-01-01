// "Tra cứu → Sau flop" (plan step 6): how often to bet by type of board, over the solved flops of the bot game, and any of them (or a
// flop of the player's own) walked through to the river. Reads lib/play/flopLookup.ts; state in postflopLookupRun.ts.
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { makeCard, parseCards } from '../lib/cards';
import { fmtBb } from '../lib/format';
import { classOf, HAND_CLASSES } from '../lib/hands';
import { BOT_POT_LABELS, BotPot } from '../lib/play/botHistory';
import { average, BOARD_TYPES, byType, ICM_STAGES, Lack, leadLine, lineTitle, ReportAct, ReportLine, samePath, seatNames } from '../lib/play/flopLookup';
import { actionFrequencies, classActionEv, classMix, PostflopNode, reachAlong, STREETS } from '../lib/postflop/postflop';
import { actionLabel, endNote, potLabel } from '../lib/postflop/labels';
import type { CalledPot } from '../lib/preflop';
import { hasBounty, STAGE_LABELS } from '../lib/tournament';
import { Card } from './Card';
import { UP } from './display';
import { HandCell, HandGrid } from './HandGrid';
import { useBackCloses } from './places';
import { actionColors, cardLabel, mixCells, pcts } from './postflopParts';
import { useTournamentSettings } from './TournamentSettings';
import { closeHand, dealNext, takePlace, lookup, LookupModel, LOOKUP_SPOTS, openFlop, openOwn, pickSpot, reportOf, spotNow, stopLookup, StreetAt, walkTo } from './postflopLookupRun';
import './postflopLab.css';
import './postflopTab.css';

const actName = ({ kind, share }: ReportAct) => ({
  fold: 'Fold', check: 'Check', call: 'Call', raise: 'Raise', allin: 'All-in', bet: `Bet ${Math.round(100 * share)}%`,
}[kind]);
const pct = (x: number) => `${Math.round(100 * x)}%`;
const aggression = (acts: readonly ReportAct[], freq: readonly number[]) => freq.reduce((s, f, i) => (['bet', 'raise', 'allin'].includes(acts[i].kind) ? s + f : s), 0);

/** "Check 20% · Bet 80%": the sizes are in the bar. */
function shortMix(acts: readonly ReportAct[], freq: readonly number[]): string {
  const calm = acts.flatMap((a, i) => (['fold', 'check', 'call'].includes(a.kind) ? [i] : []));
  const names = [...calm.map((i) => actName(acts[i])), acts[0].kind === 'fold' ? 'Raise' : 'Bet'], shares = pcts([...calm.map((i) => freq[i]), aggression(acts, freq)]);
  return names.map((n, k) => `${n} ${shares[k]}`).join(' · ');
}

function Bar({ freq, colors }: { freq: readonly number[]; colors: readonly string[] }) {
  return <span className="pft-bar" aria-hidden="true">{freq.map((f, i) => (f > 0.004 ? <i key={i} style={{ flexGrow: f, background: colors[i] }} /> : null))}</span>;
}

export function PostflopTab() {
  const { streets } = lookup.use();
  return <div className="pft">{streets.length ? <Hand /> : <Report />}</div>;
}

/** Hands a player of the BB brings to the flop and the model does not: it changes which boards are good for him. */
const lackText = (x: readonly Lack[]) => `Lưu ý: trong lời giải preflop, BB đã 3-bet hoặc all-in với mọi ${x.map((k) => (k === 'pairs' ? 'đôi' : 'tay có A')).join(' và ')}, nên ở đây BB không có các tay đó. Ở bàn thật nhiều người chỉ call với chúng: BB của họ trúng board nhiều hơn, và bạn nên bet ít hơn bảng này một chút.`;

function Report() {
  const st = lookup.use(), spot = spotNow(st), { pot, busy } = st, settings = useTournamentSettings();
  const report = reportOf(spot, pot)!, names = seatNames(spot);
  const lead = leadLine(spot, pot), i = Math.max(0, report.lines.findIndex((l) => l.key === (st.line ?? lead)));
  const line = report.lines[i], colors = actionColors(line.acts), who = names[line.player];
  const all = average(report, i, report.flops), rows = byType(report, i);
  const type = BOARD_TYPES.find((t) => t.key === st.type);
  const flops = report.flops.map((f, k) => ({ ...f, k, aggr: aggression(line.acts, f.freq[i]) })).filter((f) => !type || type.is(f.flop)).sort((a, b) => b.aggr - a.aggr);
  const pots = spot.pots.filter((p) => reportOf(spot, p));
  const list = useRef<HTMLUListElement>(null);
  // back from a flop: to the place in the list where it was opened
  useEffect(() => {
    const was = takePlace();
    if (!was) return;
    scrollTo(0, was.y);
    list.current?.querySelector<HTMLButtonElement>(`[data-k="${was.k}"]`)?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <section className="panel">
        <h2>Sau flop: bet hay check trên từng loại board</h2>
        <p className="muted small">
          Chọn spot preflop và câu hỏi. Số trong bảng là trung bình của {report.flops.length} flop đại diện đã giải sẵn; bấm một flop để xem từng tay, tới tận river.
        </p>
        <div className="field-row">
          <label className="field">Spot
            <select value={spot.id} onChange={(e) => pickSpot(LOOKUP_SPOTS.find((s) => s.id === e.target.value)!, pot)}>
              {LOOKUP_SPOTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <label className="field">Loại pot
            <select value={pot} onChange={(e) => pickSpot(spot, e.target.value as CalledPot)}>
              {pots.map((p) => <option key={p} value={p}>{BOT_POT_LABELS[p as BotPot]}</option>)}
            </select>
          </label>
        </div>
        <label className="field">Lượt cần xem
          <select value={line.key} onChange={(e) => lookup.set({ line: e.target.value })}>
            {report.lines.map((l) => <option key={l.key} value={l.key}>{lineTitle(l.key, names)}{l.key === lead ? (pot === 'limpPot' ? '' : ' (người raise cuối preflop)') : ''}</option>)}
          </select>
        </label>
        <p className="small">Đầu flop: pot {fmtBb(report.pot)}bb, mỗi người còn {fmtBb(report.stack)}bb. {names[0]} đi trước, {names[1]} đi sau ở mọi street sau flop.</p>
        {report.bbLacks.length > 0 && <p className="small">{lackText(report.bbLacks)}</p>}
      </section>

      <section className="panel">
        <h3>{lineTitle(line.key, names)}</h3>
        <p>{takeaway(line, rows, who)}</p>
        <div className="pft-scroll">
          <table className="pft-table">
            <thead><tr><th scope="col">Loại board</th>{line.acts.map((a, k) => <th key={k} scope="col"><i className="nc-swatch" style={{ background: colors[k] }} /> {actName(a)}</th>)}<th scope="col">Equity {who}</th></tr></thead>
            <tbody>
              <Row label="Mọi flop" n={all.n} freq={all.freq} equity={all.equity} colors={colors} on={!type} onPick={() => lookup.set({ type: null })} />
            </tbody>
            {[...new Set(rows.map((r) => r.group))].map((g) => (
              <tbody key={g}>
                <tr className="pft-group"><th scope="rowgroup" colSpan={line.acts.length + 2}>{g}</th></tr>
                {rows.filter((r) => r.group === g).map((r) => (
                  <Row key={r.key} label={r.label} n={r.n} freq={r.freq} equity={r.equity} colors={colors} on={st.type === r.key} onPick={() => lookup.set({ type: st.type === r.key ? null : r.key })} />
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <p className="muted small">
          Bấm một loại để lọc danh sách flop bên dưới. Dòng mờ (dưới {ENOUGH} flop) chỉ để tham khảo: vài board không đại diện cho cả loại. Lời giải tính theo chip (chưa có ICM),
          mỗi lượt chỉ có một hai size bet, nên hãy đọc xu hướng hơn là từng phần trăm.
        </p>
      </section>

      <section className="panel">
        <h3>{type ? `Flop: ${type.group.toLowerCase()} · ${type.label}` : 'Từng flop'} ({flops.length})</h3>
        <p className="muted small">Xếp từ bet / raise nhiều nhất tới ít nhất.</p>
        {spot.players !== 2 && (
          <label className="field pft-model">Khi mở một flop, tính theo
            <select value={st.model} disabled={!!busy} onChange={(e) => lookup.set({ model: e.target.value as LookupModel })}>
              <option value="chips">Chip (có sẵn)</option>
              {ICM_STAGES.map((x) => <option key={x} value={x}>ICM: {STAGE_LABELS[x]}</option>)}
            </select>
          </label>
        )}
        {st.model !== 'chips' && <p className="muted small">Theo tiền thưởng của giải trong Thiết lập giải, cả bàn cùng stack{hasBounty(settings.eventType) && '. Chưa tính bounty: có bounty thì nên call và all-in rộng hơn lời giải này'}. Flop được giải lại ngay trên máy, thường 1 tới 3 phút. Số trong danh sách vẫn là theo chip, để so sánh.</p>}
        <ul className="pft-flops" ref={list}>
          {flops.map((f) => (
            <li key={f.k}>
              <button type="button" data-k={f.k} disabled={!!busy} onClick={() => openFlop(f.k, settings)} aria-label={`Flop ${f.flop.map(cardLabel).join(' ')}: ${pcts(f.freq[i]).map((p, k) => `${actName(line.acts[k])} ${p}`).join(', ')}`}>
                <span className="pft-cards">{f.flop.map((c) => <Card key={c} c={c} />)}</span>
                <span className="pft-mix"><Bar freq={f.freq[i]} colors={colors} /><span className="small">{shortMix(line.acts, f.freq[i])}</span></span>
              </button>
            </li>
          ))}
        </ul>
        <OwnFlop />
        <Busy />
      </section>
    </>
  );
}

function Row({ label, n, freq, equity, colors, on, onPick }: { label: string; n: number; freq: number[]; equity: number; colors: string[]; on: boolean; onPick: () => void }) {
  return (
    <tr className={`${on ? 'pft-on' : ''}${n < ENOUGH ? ' pft-few' : ''}`}>
      <th scope="row"><button type="button" className="link" aria-pressed={on} onClick={onPick}>{label}</button> <span className="muted small">{n} flop</span><Bar freq={freq} colors={colors} /></th>
      {pcts(freq).map((p, i) => <td key={i}>{p}</td>)}
      <td>{pct(equity)}</td>
    </tr>
  );
}

/** Flops of a type from which its average says something about the type. */
const ENOUGH = 6;
/** ", chủ yếu 33% pot": the bet size chosen at least twice as often as the others together. */
function mainSize({ acts }: ReportLine, freq: readonly number[]): string {
  const bets = acts.flatMap((a, i) => (a.kind === 'bet' ? [{ a, f: freq[i] }] : [])).sort((x, y) => y.f - x.f);
  return bets.length > 1 && bets[0].f >= 2 * bets.slice(1).reduce((s, x) => s + x.f, 0) ? `, chủ yếu ${Math.round(100 * bets[0].a.share)}% pot` : '';
}
/** One sentence with the two ends of the table, among the types with enough flops. */
function takeaway(line: ReportLine, rows: ReturnType<typeof byType>, who: string): string {
  const facing = line.acts[0].kind === 'fold', of = (r: (typeof rows)[number]) => (facing ? r.freq[0] : aggression(line.acts, r.freq));
  const big = rows.filter((r) => r.n >= ENOUGH).sort((a, b) => of(b) - of(a)), hi = big[0], lo = big[big.length - 1];
  if (!hi) return '';
  const name = (r: typeof hi) => `«${r.group}: ${r.label}»`, verb = facing ? 'fold' : 'bet';
  if (of(hi) < 0.08) return `${who} gần như không ${verb} ở đây, board nào cũng vậy.`;
  if (of(hi) - of(lo) < 0.08) return `${who} ${verb} khoảng ${pct(of(hi))} số tay, gần như nhau ở mọi loại board.`;
  return `Trong các loại có từ ${ENOUGH} flop, ${who} ${verb} nhiều nhất trên ${name(hi)} (${pct(of(hi))} số tay${facing ? '' : mainSize(line, hi.freq)}), ít nhất trên ${name(lo)} (${pct(of(lo))}${facing ? '' : mainSize(line, lo.freq)}).`;
}

function OwnFlop() {
  const [text, setText] = useState(''), [error, setError] = useState('');
  const { busy } = lookup.use(), settings = useTournamentSettings();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    try {
      const cards = parseCards(text);
      if (cards.length !== 3) throw new Error('Flop cần đúng 3 lá, ví dụ Kd 8s 5h.');
      setError('');
      openOwn(cards, settings);
    } catch (x) { setError((x as Error).message); }
  };
  return (
    <form className="pft-own" onSubmit={submit}>
      <label className="field">Flop khác
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Kd 8s 5h" spellCheck={false} autoCapitalize="off" aria-describedby="pft-own-note" />
      </label>
      <button disabled={!!busy}>Xem flop này</button>
      <p className="muted small" id="pft-own-note">Flop chưa có sẵn được giải ngay trên máy bạn: thường 1 tới 3 phút, tốn vài trăm MB bộ nhớ, điện thoại chậm hơn.</p>
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  );
}

function Busy() {
  const { busy, error } = lookup.use(), [now, setNow] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const tick = () => setNow(Math.round((Date.now() - busy.since) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [busy]);
  const stop = useRef<HTMLButtonElement>(null), slow = !!busy?.slow;
  // the button pressed is off while it solves: the focus goes to the one that stops it
  useEffect(() => { if (slow) stop.current?.focus({ preventScroll: true }); }, [slow]);
  return (
    <div className={`pft-busy${busy ? ' pft-working' : ''}`} role="status">
      {busy && <p>{busy.text} <span aria-hidden="true">{now > 0 ? `${now} giây` : ''}</span> <button type="button" ref={stop} onClick={stopLookup}>Dừng</button></p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function Hand() {
  const st = lookup.use(), { streets, busy } = st, spot = spotNow(st), names = seatNames(spot);
  useBackCloses(closeHand);
  const s = streets.length - 1, at = streets[s], id = at.path[at.path.length - 1], node = at.sol.nodes[id];
  const head = useRef<HTMLHeadingElement>(null);
  const key = `${s}:${id}`;
  // the new decision is read from its start, not from wherever the last one was scrolled to
  useEffect(() => { head.current?.focus({ preventScroll: true }); head.current?.scrollIntoView({ block: 'nearest' }); }, [key]);
  return (
    <section className="panel pft-hand">
      <button type="button" onClick={closeHand}>‹ Về bảng theo loại board</button>
      <h2>{spot.label} · {BOT_POT_LABELS[st.pot as BotPot]}{at.model === 'chips' ? '' : ` · ICM, ${STAGE_LABELS[at.model]}`}</h2>
      <div className="row pfl-board" aria-label="Board">{at.board.map((c) => <Card key={c} c={c} />)}</div>
      <nav className="pfl-path small" aria-label="Các bước đã đi">
        {streets.map((x, k) => <Steps key={k} at={x} s={k} last={k === s} names={names} />)}
      </nav>
      {node.type === 'decision' && <Decision key={key} at={at} s={s} node={node} names={names} head={head} />}
      {node.type === 'chance' && (
        <>
          <h3 ref={head} tabIndex={-1}>Chọn lá {STREETS[s + 1]} · {potLabel(at.pot, at.stack, node.x)}</h3>
          <p className="muted small">{STREETS[s + 1] === 'turn' ? 'Turn' : 'River'} được giải ngay trên máy từ những tay còn lại ở nhánh này, thường vài giây.</p>
          <div className="pfl-rivers" role="group" aria-label={`Lá ${STREETS[s + 1]}`}>
            {Array.from({ length: 52 }, (_, i) => makeCard(12 - Math.floor(i / 4), i % 4)).map((c) => (at.board.includes(c)
              ? <span key={c} className="pfl-river pfl-river-dead" aria-hidden="true" />
              : <button key={c} type="button" className="pfl-river" disabled={!!busy} aria-label={cardLabel(c)} onClick={() => dealNext(c)}><Card c={c} /></button>))}
          </div>
        </>
      )}
      <Busy />
    </section>
  );
}

/** The actions of a street as links back to each decision. */
function Steps({ at, s, last, names }: { at: StreetAt; s: number; last: boolean; names: readonly string[] }) {
  const name = `${STREETS[s][0].toUpperCase()}${STREETS[s].slice(1)}`;
  return (
    <span>
      {s > 0 && ' › '}
      <button type="button" className="link" onClick={() => walkTo(s, 0)} aria-current={last && at.path.length === 1 ? 'step' : undefined}>{name}{s > 0 ? ` ${cardLabel(at.board[at.board.length - 1])}` : ''}</button>
      {at.path.slice(0, -1).map((id, k) => {
        const n = at.sol.nodes[id] as PostflopNode & { type: 'decision' }, a = n.actions.find((x) => x.child === at.path[k + 1])!;
        return <span key={k}> › <button type="button" className="link" title="Quay lại lượt này" onClick={() => walkTo(s, k)}>{names[n.player]} {actionLabel(a, n.x, n.player, at.pot, [0, 0])}</button></span>;
      })}
    </span>
  );
}

const ROUGH = 1;
function Decision({ at, s, node, names, head }: { at: StreetAt; s: number; node: PostflopNode & { type: 'decision' }; names: readonly string[]; head: React.RefObject<HTMLHeadingElement | null> }) {
  const { sol, path, pot, stack } = at, id = path[path.length - 1], p = node.player;
  const [hand, setHand] = useState<number | null>(null);
  const [theirs, setTheirs] = useState(false);
  const [loss, setLoss] = useState<Float64Array | null | undefined>(undefined);
  const reach = useMemo(() => reachAlong(sol, path), [sol, path]);
  const labels = node.actions.map((a) => actionLabel(a, node.x, p, pot, [0, 0])), colors = actionColors(node.actions);
  const text = labels.join('|'), bounty = hasBounty(useTournamentSettings().eventType);
  /** The same decision played for chips. */
  const chip = useMemo(() => {
    const other = at.chips, to = other && sol.exploitability <= ROUGH ? samePath(sol, path, other) : null, n = to && other!.nodes[to[to.length - 1]];
    return n && n.type === 'decision' && n.actions.map((a) => a.kind).join() === node.actions.map((a) => a.kind).join()
      ? pcts(actionFrequencies(other!, to[to.length - 1], reachAlong(other!, to)[n.player])) : null;
  }, [at, sol, node, path]);
  const [freqs, mix] = useMemo(() => [pcts(actionFrequencies(sol, id, reach[p])), classMix(sol, id, reach[p])], [sol, id, reach, p]);
  const cells = useMemo(() => (theirs ? rangeCells(sol.hands[1 - p], reach[1 - p]) : mixCells(mix, text.split('|'), actionColors(node.actions))), [theirs, sol, reach, p, mix, text, node]);
  const asked = hand !== null && !theirs;
  useEffect(() => {
    if (!asked) return;
    let live = true;
    at.loss(id, reach[1 - p]).then((x) => { if (live) setLoss(x); }, () => { if (live) setLoss(null); });
    return () => { live = false; };
  }, [at, id, reach, p, asked]);
  const who = names[p], foe = names[1 - p], nh = reach[p].length;
  const combos = hand === null ? [] : sol.hands[p].flatMap(({ cards }, h) => (reach[p][h] > 0 && classOf(cards[0], cards[1]) === hand
    ? [{ h, name: [...cards].sort((a, b) => b - a).map(cardLabel).join('') }] : []));
  const lost = (h: number, a: number) => (loss?.length ? loss[a * nh + h] : NaN);
  const mean = hand === null || !loss?.length ? null : classActionEv(sol, id, reach[p], loss, hand);
  return (
    <>
      <h3 ref={head} tabIndex={-1}>Lượt {who} · {potLabel(pot, stack, node.x, p)}</h3>
      <div className="row">
        {node.actions.map((a, i) => {
          const body = <><i style={{ background: colors[i] }} /> {labels[i]} <b>{freqs[i]}</b>{chip && <span className="muted small">chip {chip[i]}</span>}</>, cls = `pfl-act${freqs[i] === '0%' ? ' pfl-zero' : ''}`;
          const end = endNote(sol, a, STREETS[s]), next = sol.nodes[a.child].type === 'chance';
          // after the river there is nothing more to deal
          if (end !== null || (next && s === 2)) return <span key={i} className={`${cls} pfl-end`}>{body} <span className="muted">· {end ?? 'lật bài'}</span></span>;
          return <button key={i} type="button" className={cls} onClick={() => walkTo(s, path.length - 1, a.child)}>{body}{next && <span className="muted"> · sang {STREETS[s + 1]}</span>}</button>;
        })}
      </div>
      <p className="muted small">Bấm một hành động để đi tiếp theo nhánh đó.</p>
      {at.live && sol.exploitability > ROUGH && <p className="warn small">Lời giải này dừng vì hết thời gian, còn lệch {sol.exploitability.toFixed(1)}% pot: chỉ nên xem hướng chung.</p>}
      <div className="row">
        <button type="button" className={theirs ? '' : 'active'} aria-pressed={!theirs} onClick={() => setTheirs(false)}>{who} chơi thế nào</button>
        <button type="button" className={theirs ? 'active' : ''} aria-pressed={theirs} onClick={() => setTheirs(true)}>{foe} còn những tay nào</button>
      </div>
      <div className="grid-split">
      <HandGrid label={theirs ? `Range còn lại của ${foe}` : `Chiến lược của ${who}`} cells={cells} className="pfl-grid" hl={theirs ? -1 : hand ?? -1} selected={theirs ? -1 : hand ?? -1}
        onSelect={theirs ? undefined : setHand} />
      <div className="grid-side">
      {theirs ? <p className="muted small">Ô càng đầy: {foe} càng hay có tay đó khi tới đây, so với tay hay có nhất.</p>
        : hand === null ? <p className="muted small">Bấm một tay để xem từng chất và mỗi hành động kém nước tốt nhất bao nhiêu.</p>
          : !combos.length ? <p className="small"><b>{HAND_CLASSES[hand].label}</b>: {who} không có tay này ở đây.</p>
            : (
              <div className="pft-scroll">
                <table className="pft-table pft-combos">
                  <caption className="small"><b>{HAND_CLASSES[hand].label}</b>: tỉ lệ từng hành động, và số bb kém nước tốt nhất{loss === undefined ? (at.live ? ' (đang tính; có thể phải giải lại street này)' : ' (đang tính…)') : loss === null ? ' (không tính được)' : ''}</caption>
                  <thead><tr><th scope="col">Tay</th>{labels.map((l, i) => <th key={i} scope="col"><i className="nc-swatch" style={{ background: colors[i] }} /> {l}</th>)}</tr></thead>
                  <tbody>
                    {combos.length > 1 && <ComboRow name="Trung bình" freqs={mix[hand].freqs} lost={labels.map((_, a) => mean?.[a] ?? NaN)} />}
                    {combos.map((c) => <ComboRow key={c.h} name={c.name} freqs={labels.map((_, a) => node.strategy[a * nh + c.h])} lost={labels.map((_, a) => lost(c.h, a))} />)}
                  </tbody>
                </table>
              </div>
            )}
      </div>
      </div>
      <p className="muted small">Chênh dưới khoảng {fmtBb(0.03 * pot)}bb có thể chỉ là sai số của lời giải: coi như ngang nhau. {at.worth ? `Tính theo tiền thưởng (ICM), đổi ra bb${bounty ? '; chưa tính bounty' : ''}.` : 'Tính theo chip, chưa có ICM.'}</p>
    </>
  );
}

const ComboRow = ({ name, freqs, lost }: { name: string; freqs: number[]; lost: number[] }) => (
  <tr><th scope="row">{name}</th>{pcts(freqs).map((p, i) => <td key={i}>{p}{Number.isFinite(lost[i]) && <span className="muted small"> {lost[i] < 0.005 ? 'tốt nhất' : `−${lost[i].toFixed(2)}`}</span>}</td>)}</tr>
);

/** Share of every hand class still held, against the class held most (per combo). */
function rangeCells(hands: readonly { cards: readonly [number, number] }[], reach: Float64Array): HandCell[] {
  const sum = new Float64Array(169), n = new Float64Array(169);
  hands.forEach(({ cards }, h) => { const c = classOf(cards[0], cards[1]); sum[c] += reach[h]; n[c]++; });
  const top = Math.max(...sum.map((x, c) => x / (n[c] || 1)));
  return HAND_CLASSES.map((h) => {
    const x = sum[h.index] / (n[h.index] || 1) / top;
    return x < 0.005 ? { className: 'pfl-out', aria: `${h.label}: không còn`, content: <span>{h.label}</span> } : {
      aria: `${h.label}: ${pct(x)}`,
      content: <><span className="pfl-mix" aria-hidden="true"><span style={{ flexGrow: x, background: `rgb(${UP})` }} /><span style={{ flexGrow: 1 - x }} /></span><span className="on-fill-label">{h.label}</span></>,
    };
  });
}
