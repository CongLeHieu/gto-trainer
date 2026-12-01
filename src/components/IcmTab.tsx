import { useEffect, useMemo, useRef, useState } from 'react';
import { compute } from '../lib/compute';
import { bountyBuyIns, icmInputErrors, IcmReport, poolBuyIns, riskPremiumFromBf } from '../lib/icm';
import { hasBounty, TournamentSettings } from '../lib/tournament';
import { useTournamentSettings } from './TournamentSettings';

const MIN_SEATS = 2;
const MAX_SEATS = 10;
const DEFAULT_BB_CHIPS = 1000;

type Unit = 'bb' | 'chips';
interface Row { stack: string; bounty: string }
interface Form {
  unit: Unit;
  /** Chips per big blind (converts between units; the field average comes from the settings in bb). */
  bbChips: string;
  rows: Row[];
  hero: number;
  playersLeft: string;
  /** Average stack of the players not at this table, in `unit`. */
  fieldAvg: string;
}

const fmtNum = (x: number) => String(Number(x.toPrecision(6)));

/** Prefill: stacks / bounties / hero seat from the settings when set, else one full table at the average stack. */
function formFrom(s: TournamentSettings): Form {
  const seats = s.stacks?.length ? s.stacks.length : Math.min(s.tableSize, s.playersLeft);
  const stacks = s.stacks?.length ? s.stacks : Array<number>(seats).fill(s.avgStackBb);
  return {
    unit: 'bb',
    bbChips: String(DEFAULT_BB_CHIPS),
    rows: stacks.map((x, i) => ({ stack: fmtNum(x), bounty: fmtNum(s.bounties?.[i] ?? 1) })),
    hero: Math.min(Math.max(0, s.heroSeat - 1), seats - 1),
    playersLeft: String(s.playersLeft),
    fieldAvg: fmtNum(s.avgStackBb),
  };
}

const num = (t: string) => (t.trim() === '' ? NaN : Number(t));

interface Parsed {
  stacks: number[];
  bounties: number[];
  others: { count: number; stack: number };
  errors: string[];
}

function parseForm(f: Form, payouts: number[], withBounty: boolean): Parsed {
  const stacks = f.rows.map((r) => num(r.stack));
  const bounties = f.rows.map((r) => num(r.bounty));
  const left = num(f.playersLeft);
  const others = { count: Number.isInteger(left) ? left - stacks.length : NaN, stack: num(f.fieldAvg) };
  const errors: string[] = [];
  if (!Number.isInteger(left) || left < stacks.length) errors.push(`Số người còn lại phải là số nguyên ≥ số người ở bàn (${stacks.length})`);
  else if (left > 100000) errors.push('Số người còn lại tối đa 100.000');
  if (f.unit === 'chips' && !(num(f.bbChips) > 0)) errors.push('Giá trị 1bb (chip) phải lớn hơn 0');
  if (withBounty && !bounties.every((b) => Number.isFinite(b) && b > 0)) errors.push('Bounty mỗi ghế phải là số lớn hơn 0');
  if (!errors.length) errors.push(...icmInputErrors(stacks, payouts, others));
  return { stacks, bounties, others, errors };
}

/** Heatmap colour: neutral at BF 1, red as the bubble factor grows (≥ 2.5 = full), green below 1. */
function bfColor(bf: number): string {
  if (!Number.isFinite(bf)) return Number.isNaN(bf) ? 'transparent' : 'rgba(229,72,77,.9)';
  if (bf < 1) return `rgba(63,182,139,${Math.min(0.8, (1 - bf) * 2).toFixed(2)})`;
  return `rgba(229,72,77,${Math.min(0.9, ((bf - 1) / 1.5) * 0.9).toFixed(2)})`;
}

const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
const fmtBf = (bf: number) => (Number.isNaN(bf) ? '—' : bf === Infinity ? '∞' : bf.toFixed(2));

export function IcmTab() {
  const settings = useTournamentSettings();
  const [form, setForm] = useState<Form>(() => formFrom(settings));
  const [result, setResult] = useState<{ key: string; payouts: number[]; report?: IcmReport; error?: string } | null>(null);

  // New tournament settings → prefill again.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setForm(formFrom(settings));
  }, [settings]);

  const payouts = settings.payouts;
  const withBounty = hasBounty(settings.eventType) && !!settings.bounty;
  const bountyShare = withBounty ? settings.bounty!.share : 0;
  const pool = poolBuyIns(settings.fieldSize, bountyShare);
  const parsed = useMemo(() => parseForm(form, payouts, withBounty), [form, payouts, withBounty]);

  // Recompute (debounced) in the Web Worker whenever the inputs are valid. A result is only shown for the inputs it
  // was computed from (stale answers are ignored), so "busy" is simply "no result for the current inputs yet".
  const reqKey = parsed.errors.length ? '' : JSON.stringify([parsed.stacks, parsed.others]);
  useEffect(() => {
    if (!reqKey) return;
    let live = true;
    const [stacks, others] = JSON.parse(reqKey) as [number[], { count: number; stack: number }];
    const timer = setTimeout(() => {
      compute<IcmReport>({ kind: 'icm', stacks, payouts, others }).then(
        (report) => { if (live) setResult({ key: reqKey, payouts, report }); },
        (e) => { if (live) setResult({ key: reqKey, payouts, error: (e as Error).message }); },
      );
    }, 150);
    return () => { live = false; clearTimeout(timer); };
  }, [reqKey, payouts]);
  const current = result && result.key === reqKey && result.payouts === payouts ? result : null;
  const shown = current?.report ?? null;
  const calcErr = current?.error ?? '';
  const busy = !!reqKey && !current;

  const setRow = (i: number, patch: Partial<Row>) => setForm((f) => ({ ...f, rows: f.rows.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
  const addSeat = () => setForm((f) => ({ ...f, rows: [...f.rows, { stack: f.fieldAvg || '1', bounty: '1' }] }));
  const removeSeat = (i: number) => setForm((f) => ({
    ...f,
    rows: f.rows.filter((_, k) => k !== i),
    hero: f.hero === i ? 0 : f.hero > i ? f.hero - 1 : f.hero,
  }));
  const setUnit = (unit: Unit) => setForm((f) => {
    if (unit === f.unit) return f;
    const k = num(f.bbChips) > 0 ? num(f.bbChips) : DEFAULT_BB_CHIPS;
    const conv = (t: string) => { const x = num(t); return Number.isFinite(x) ? fmtNum(unit === 'chips' ? x * k : x / k) : t; };
    return { ...f, unit, rows: f.rows.map((r) => ({ ...r, stack: conv(r.stack) })), fieldAvg: conv(f.fieldAvg) };
  });

  const others = parsed.others.count;
  const paid = payouts.length;
  const unitLabel = form.unit === 'bb' ? 'bb' : 'chip';

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Máy tính ICM (Malmuth–Harville): $EV của mỗi người theo stack và bảng trả thưởng trong thiết lập giải
          ({settings.fieldSize.toLocaleString('vi-VN')} người, trả {paid.toLocaleString('vi-VN')} hạng
          {withBounty ? `; payout là phần prize pool không tính bounty (${pct(1 - bountyShare, 0)} buy-in)` : ''}).
          Đổi bảng trả thưởng trong nút thiết lập giải ở đầu trang.
        </p>
        <div className="row">
          <label className="small">Đơn vị stack:{' '}
            <select value={form.unit} onChange={(e) => setUnit(e.target.value as Unit)} aria-label="Đơn vị stack">
              <option value="bb">bb</option>
              <option value="chips">chip</option>
            </select>
          </label>
          {form.unit === 'chips' && (
            <label className="small">1bb ={' '}
              <input className="num-input" type="number" min={1} value={form.bbChips} aria-label="Số chip của 1bb"
                onChange={(e) => setForm((f) => ({ ...f, bbChips: e.target.value }))} /> chip
            </label>
          )}
          <label className="small">Số người còn lại:{' '}
            <input className="num-input" type="number" min={2} step={1} value={form.playersLeft} aria-label="Số người còn lại"
              onChange={(e) => setForm((f) => ({ ...f, playersLeft: e.target.value }))} />
          </label>
          {others > 0 && (
            <label className="small">Stack TB ngoài bàn ({unitLabel}):{' '}
              <input className="num-input" type="number" min={0} value={form.fieldAvg} aria-label="Stack trung bình ngoài bàn"
                onChange={(e) => setForm((f) => ({ ...f, fieldAvg: e.target.value }))} />
            </label>
          )}
          <button onClick={() => setForm(formFrom(settings))}>Lấy lại từ thiết lập giải</button>
        </div>

        <div className="scroll-x">
          <table className="icm-table">
            <thead>
              <tr>
                <th>Ghế</th><th>Bạn</th><th>Stack ({unitLabel})</th>{withBounty && <th>Bounty (× khởi điểm)</th>}
                <th>% chip</th><th>$EV (% pool)</th><th>$EV (buy-in)</th>{withBounty && <th>Bounty (buy-in)</th>}<th />
              </tr>
            </thead>
            <tbody>
              {form.rows.map((r, i) => (
                <tr key={i} className={i === form.hero ? 'hero' : ''}>
                  <td>{i + 1}</td>
                  <td><input type="radio" name="icm-hero" checked={i === form.hero} aria-label={`Ghế ${i + 1} là bạn`}
                    onChange={() => setForm((f) => ({ ...f, hero: i }))} /></td>
                  <td><input className="num-input" type="number" min={0} value={r.stack} aria-label={`Stack ghế ${i + 1}`}
                    onChange={(e) => setRow(i, { stack: e.target.value })} /></td>
                  {withBounty && (
                    <td><input className="num-input" type="number" min={0} step={0.5} value={r.bounty} aria-label={`Bounty ghế ${i + 1}`}
                      onChange={(e) => setRow(i, { bounty: e.target.value })} /></td>
                  )}
                  <td className="numc">{shown ? pct(shown.chipShare[i]) : ''}</td>
                  <td className="numc eqc">{shown ? pct(shown.equity[i], 3) : ''}</td>
                  <td className="numc">{shown ? (shown.equity[i] * pool).toFixed(2) : ''}</td>
                  {withBounty && <td className="numc">{Number.isFinite(parsed.bounties[i]) ? bountyBuyIns(parsed.bounties[i], bountyShare).toFixed(2) : ''}</td>}
                  <td>{form.rows.length > MIN_SEATS && (
                    <button className="link danger" aria-label={`Xoá ghế ${i + 1}`} onClick={() => removeSeat(i)}>×</button>
                  )}</td>
                </tr>
              ))}
              {others > 0 && (
                <tr className="muted">
                  <td colSpan={3}>Mỗi người ngoài bàn (×{others.toLocaleString('vi-VN')})</td>
                  {withBounty && <td />}
                  <td className="numc">{shown ? pct(shown.othersChipShare, 3) : ''}</td>
                  <td className="numc">{shown ? pct(shown.othersEach, 3) : ''}</td>
                  <td className="numc">{shown ? (shown.othersEach * pool).toFixed(2) : ''}</td>
                  {withBounty && <td />}<td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="row">
          {form.rows.length < MAX_SEATS && <button onClick={addSeat}>+ Ghế</button>}
          <span className="muted small icm-status" aria-live="polite">
            {busy ? 'Đang tính…' : shown ? `Prize pool ${pool.toLocaleString('vi-VN')} buy-in${shown.method === 'merged' ? ' · xấp xỉ (sân lớn, xem ghi chú)' : others > 0 ? ' · tính đủ theo mô hình (sân gộp theo stack TB)' : ' · tính chính xác theo mô hình'}` : ''}
          </span>
        </div>
        {parsed.errors.length > 0 && <ul className="error small settings-errors">{parsed.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {calcErr && <p className="error">{calcErr}</p>}
      </div>

      {shown && (
        <div className="panel bf-panel">
          <h3>Bubble factor giữa các ghế{shown.matrix.method === 'merged' ? ' (xấp xỉ)' : ''}</h3>
          <p className="muted small">
            Ô hàng A, cột B: A all-in với B (stack hiệu dụng = stack nhỏ hơn) — $EV A mất khi thua chia cho $EV A được khi thắng.
            1.00 = như chipEV; càng lớn càng phải chặt. Equity cần để call (không có dead money) = BF / (1 + BF); di chuột để xem.
          </p>
          <table className="bf-matrix">
            <thead>
              <tr><th>A \ B</th>{form.rows.map((_, j) => <th key={j}>{j + 1}</th>)}</tr>
            </thead>
            <tbody>
              {shown.matrix.bf.map((row, i) => (
                <tr key={i} className={i === form.hero ? 'hero' : ''}>
                  <th>{i + 1}</th>
                  {row.map((bf, j) => {
                    const rp = riskPremiumFromBf(bf);
                    const title = i === j ? '' : Number.isNaN(bf) ? `Ghế ${i + 1} vs ghế ${j + 1}: không đổi $EV`
                      : `Ghế ${i + 1} all-in với ghế ${j + 1}: BF ${fmtBf(bf)} → cần ${pct(0.5 + rp, 1)} equity (risk premium +${pct(rp, 1)})`;
                    return <td key={j} className="numc" style={{ background: i === j ? undefined : bfColor(bf) }} title={title}>{i === j ? '' : fmtBf(bf)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h3>Giả định của mô hình</h3>
        <ul className="muted small">
          <li>Malmuth–Harville: xác suất về nhất = stack / tổng chip; các hạng sau tính lần lượt theo cùng quy tắc. Không mô phỏng các ván sau (không FGS), không tính kỹ năng, vị trí hay blind.</li>
          <li>Người chơi ngoài bàn được gộp lại, mỗi người có stack trung bình (xấp xỉ). Khi số trạng thái quá lớn (sân hàng nghìn người, hàng nghìn hạng trả thưởng), các ghế khác trong bàn cũng được gộp vào sân theo stack trung bình khi tính từng ghế — kết quả ghi “xấp xỉ”.</li>
          <li>Prize pool = số người × buy-in (bỏ qua phí){withBounty ? '; với PKO/KO chỉ tính phần không phải bounty' : ''}.
            {withBounty && ' Cột Bounty (buy-in) = giá trị bounty trên đầu người đó (×bounty khởi điểm), KHÔNG cộng vào $EV ICM — bạn chỉ nhận được bằng cách loại người đó (bounty của chính mình: khi vô địch).'}</li>
        </ul>
      </div>
    </div>
  );
}
