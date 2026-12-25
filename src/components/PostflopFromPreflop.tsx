// The postflop lab's "ranges from the preflop solver" panel: pick a called pot of the shipped preflop grid, and its two
// ranges, pot and stack fill the lab's form (lib/postflop/preflopSpot.ts). The sub-game comes from the interactive worker.
import { useEffect, useRef, useState } from 'react';
import { compute } from '../lib/compute';
import { positionLabels } from '../lib/chips';
import { fmtBb } from '../lib/format';
import { CalledPot, calledPotChips, PreflopGame } from '../lib/preflop';
import { PF_GRID } from '../lib/preflopGrid';
import type { PreflopSolution } from '../lib/preflopService';
import { CALLED_POTS, PreflopSpot, preflopSpot, RARE_SHARE } from '../lib/postflop/preflopSpot';

const ANTE_LABEL: Record<string, string> = { bb: 'BB ante 1 bb', classic: 'Ante 0.125 bb mỗi người', none: 'Không ante' };

const START = { n: 9, stackBb: 30, ante: 0, openBb: 2.2, opener: 6, pot: 'srp' as CalledPot, caller: 8 };

/** Only the SB limps, and only the BB plays on behind it. */
const isLimped = (pot: CalledPot) => pot === 'limpPot' || pot === 'isoPot';

/** The picks with positions that exist at the table: the opener before the BB, the other player after the opener. */
function normalize(c: typeof START): typeof START {
  const limped = isLimped(c.pot);
  const opener = limped ? c.n - 2 : Math.min(c.opener, c.n - 2);
  const caller = c.pot === 'srp' || limped ? c.n - 1 : Math.min(Math.max(c.caller, opener + 1), c.n - 1);
  return { ...c, opener, caller };
}

export function PostflopFromPreflop({ onSpot }: { onSpot: (s: PreflopSpot) => void }) {
  const [c, setC] = useState(START);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [rare, setRare] = useState('');
  /** Request number: an answer for picks changed meanwhile is dropped. */
  const latest = useRef(0);
  useEffect(() => () => { latest.current = -1; }, []);
  const labels = positionLabels(c.n);
  const game: PreflopGame = { n: c.n, stackBb: c.stackBb, ante: { type: PF_GRID.antes[c.ante].type, amount: PF_GRID.antes[c.ante].amount }, openBb: c.openBb, ...(isLimped(c.pot) ? { sbLimp: true } : {}) };
  const chips = calledPotChips(game, c.opener, c.caller, c.pot);
  /** The first shipped stack that has this pot, when the one picked does not. */
  const deeper = PF_GRID.stacks.find((s) => calledPotChips({ ...game, stackBb: s }, c.opener, c.caller, c.pot));
  const update = (over: Partial<typeof START>) => {
    latest.current++;
    setBusy(false);
    setError('');
    setNote('');
    setRare('');
    setC((cur) => {
      const next = { ...cur, ...over };
      // positions are counted from the BB when the table changes size (BTN stays BTN)
      if (over.n !== undefined) {
        next.opener = Math.max(0, cur.opener + over.n - cur.n);
        next.caller = cur.caller + over.n - cur.n;
      }
      return normalize(next);
    });
  };

  async function fill() {
    const id = ++latest.current;
    setBusy(true);
    setError('');
    setNote('');
    setRare('');
    try {
      const res = await compute<PreflopSolution>({ kind: 'preflop', game, opener: c.opener });
      if (latest.current !== id) return;
      const spot = preflopSpot(game, res, c.caller, c.pot);
      if (!spot) throw new Error('Trong lời giải preflop, không có tay nào đi tới pot này.');
      onSpot(spot);
      const [oop, ip] = spot.seats.map((s) => labels[s]);
      setNote(`Đã điền: OOP là ${oop}, IP là ${ip}, pot ${fmtBb(spot.pot)} bb, còn ${fmtBb(spot.stack)} bb. Size cược đặt lại theo mẫu flop.`);
      const p = spot.shares[0] <= spot.shares[1] ? 0 : 1;
      if (spot.shares[p] < RARE_SHARE) {
        setRare(`Lời giải preflop gần như không chơi nhánh này: ${labels[spot.seats[p]]} chỉ tới flop với ${(spot.shares[p] * 100).toFixed(2)}% số tay, nên range vừa điền không đáng tin.`);
      }
    } catch (e) {
      if (latest.current === id) setError((e as Error).message);
    } finally {
      if (latest.current === id) setBusy(false);
    }
  }

  const select = (label: string, value: number | string, options: readonly (readonly [number | string, string])[], onPick: (v: string) => void) => (
    <label className="field">{label}
      <select value={value} onChange={(e) => onPick(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
  const seats = (from: number, to: number) => labels.map((l, p) => [p, l] as const).slice(from, to);
  return (
    <section className="panel" aria-labelledby="pfl-pre-title">
      <h2 id="pfl-pre-title" className="pfl-h2">Lấy range từ lời giải preflop</h2>
      <p className="muted small">
        Chọn một pot rồi bấm Điền: range hai bên, pot và stack ở đầu flop lấy từ solver preflop của app (tính theo chip, mô hình rút gọn:
        chỉ BB được call một raise). Số sau dấu hai chấm là tần suất so với tay hay gặp nhất trong range. Điền xong vẫn sửa tay được.
      </p>
      <div className="field-row pfl-pre">
        {select('Số người', c.n, PF_GRID.tables.map((n) => [n, `${n} người`]), (v) => update({ n: +v }))}
        {select('Stack đầu tay', c.stackBb, PF_GRID.stacks.map((s) => [s, `${s} bb`]), (v) => update({ stackBb: +v }))}
        {select('Ante', c.ante, PF_GRID.antes.map((a, i) => [i, ANTE_LABEL[a.type]]), (v) => update({ ante: +v }))}
        {select('Cỡ open (SB: thêm 1 bb)', c.openBb, PF_GRID.opens.map((o) => [o, `${o} bb`]), (v) => update({ openBb: +v }))}
        {select('Người open', c.opener, isLimped(c.pot) ? seats(c.n - 2, c.n - 1) : seats(0, c.n - 1), (v) => update({ opener: +v }))}
        {select('Diễn biến', c.pot, CALLED_POTS, (v) => update({ pot: v as CalledPot }))}
        {select('Đối thủ', c.caller, c.pot === 'srp' || isLimped(c.pot) ? seats(c.n - 1, c.n) : seats(c.opener + 1, c.n), (v) => update({ caller: +v }))}
      </div>
      <div className="row">
        <button disabled={!chips} aria-busy={busy || undefined} onClick={() => { if (!busy) void fill(); }}>{busy ? 'Đang lấy…' : 'Điền'}</button>
        {!chips && <span className="muted small" role="note">Ở stack này cú raise đó đã là all-in, nên không còn flop để chơi{deeper ? `: chọn stack từ ${deeper} bb` : ', kể cả ở stack lớn nhất có dữ liệu'}.</span>}
        <span className="muted small" role="status">{note}</span>
        {rare && <span className="warn small" role="note">{rare}</span>}
        {error && <span className="error small" role="alert">{error}</span>}
      </div>
    </section>
  );
}
