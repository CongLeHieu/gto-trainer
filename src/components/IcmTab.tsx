import { useEffect, useMemo, useRef, useState } from 'react';
import { compute } from '../lib/compute';
import {
  bountyValue, FieldGroup, icmInputErrors, IcmApprox, IcmReport, MAX_FIELD_GROUPS, poolBuyIns, realisticField, riskPremiumFromBf,
} from '../lib/icm';
import { hasBounty, TournamentSettings } from '../lib/tournament';
import { useTournamentSettings } from './TournamentSettings';

const MIN_SEATS = 2;
const MAX_SEATS = 10;
const MAX_LEFT = 100000;
const DEFAULT_BB_CHIPS = 1000;

type Unit = 'bb' | 'chips';
/** How the players not at this table are described. */
type FieldMode = 'real' | 'avg' | 'custom';
interface Row { stack: string; bounty: string }
interface GroupRow { count: string; stack: string }
interface Form {
  unit: Unit;
  /** Chips per big blind (converts between units; the field average comes from the settings in bb). */
  bbChips: string;
  rows: Row[];
  hero: number;
  playersLeft: string;
  fieldMode: FieldMode;
  /** Average stack of the players not at this table, in `unit` ('real' and 'avg' modes). */
  fieldAvg: string;
  /** 'custom' mode: up to MAX_FIELD_GROUPS groups (count 0 = unused), stacks in `unit`. */
  groups: GroupRow[];
}

const fmtNum = (x: number, digits = 6) => String(Number(x.toPrecision(digits)));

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
    fieldMode: 'real',
    fieldAvg: fmtNum(s.avgStackBb),
    groups: [],
  };
}

// The tab is unmounted when another tab is shown: keep the user's edits for the same tournament settings.
let saved: { settings: TournamentSettings; form: Form } | null = null;

const num = (t: string) => (t.trim() === '' ? NaN : Number(t));

interface Parsed {
  stacks: number[];
  bounties: number[];
  /** Field groups sent to the engine (empty groups dropped). */
  others: FieldGroup[];
  /** Players not at the table (NaN when "Số người còn lại" is invalid). */
  othersCount: number;
  errors: string[];
}

function parseForm(f: Form, payouts: number[], withBounty: boolean, fieldSize: number): Parsed {
  const stacks = f.rows.map((r) => num(r.stack));
  const bounties = f.rows.map((r) => num(r.bounty));
  const left = num(f.playersLeft);
  const maxLeft = Math.min(MAX_LEFT, fieldSize);
  const m = Number.isInteger(left) ? left - stacks.length : NaN;
  const errors: string[] = [];
  if (!Number.isInteger(left) || left < stacks.length) errors.push(`Số người còn lại phải là số nguyên ≥ số người ở bàn (${stacks.length})`);
  else if (left > maxLeft) errors.push(`Số người còn lại tối đa ${maxLeft.toLocaleString('vi-VN')}${maxLeft === fieldSize ? ' (số entry của giải)' : ''}`);
  if (f.unit === 'chips' && !(num(f.bbChips) > 0)) errors.push('Giá trị 1bb (chip) phải lớn hơn 0');
  if (withBounty && !bounties.every((b) => Number.isFinite(b) && b > 0)) errors.push('Bounty mỗi ghế phải là số lớn hơn 0');
  let others: FieldGroup[] = [];
  if (m > 0) {
    if (f.fieldMode === 'custom') {
      others = f.groups.map((g) => ({ count: num(g.count), stack: num(g.stack) }));
      if (!others.every((g) => Number.isInteger(g.count) && g.count >= 0)) errors.push('Số người mỗi nhóm phải là số nguyên ≥ 0');
      else {
        const total = others.reduce((a, g) => a + g.count, 0);
        if (total !== m) errors.push(`Tổng số người các nhóm (${total.toLocaleString('vi-VN')}) phải bằng số người ngoài bàn (${m.toLocaleString('vi-VN')})`);
        others = others.filter((g) => g.count > 0);
      }
    } else {
      const avg = num(f.fieldAvg);
      others = f.fieldMode === 'avg' ? [{ count: m, stack: avg }] : realisticField(m, avg);
      if (!(Number.isFinite(avg) && avg > 0)) errors.push('Stack trung bình ngoài bàn phải lớn hơn 0');
    }
  }
  if (!errors.length) errors.push(...icmInputErrors(stacks, payouts, others));
  return { stacks, bounties, others, othersCount: m, errors };
}

/** Heatmap colour: neutral at BF 1, red as the bubble factor grows (≥ 2.5 = full), green below 1. */
function bfColor(bf: number): string {
  if (!Number.isFinite(bf)) return Number.isNaN(bf) ? 'transparent' : 'rgba(229,72,77,.9)';
  if (bf < 1) return `rgba(63,182,139,${Math.min(0.8, (1 - bf) * 2).toFixed(2)})`;
  return `rgba(229,72,77,${Math.min(0.9, ((bf - 1) / 1.5) * 0.9).toFixed(2)})`;
}

const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
/** BF at or above this: winning adds practically nothing (seat / prize already locked). */
const BF_LOCKED = 1e4;
const fmtBf = (bf: number) => (Number.isNaN(bf) ? '—' : bf >= BF_LOCKED ? '∞' : bf > 100 ? '> 100' : bf.toFixed(2));

function bfTitle(i: number, j: number, bf: number): string {
  if (i === j) return '';
  if (Number.isNaN(bf)) return `Ghế ${i + 1} vs ghế ${j + 1}: không đổi $EV`;
  const rp = riskPremiumFromBf(bf);
  const exact = bf === Infinity ? '∞' : bf.toFixed(2);
  const locked = bf >= BF_LOCKED ? ' — thắng gần như không thêm $EV (đã gần như chắc vé / chắc thưởng)' : '';
  return `Ghế ${i + 1} all-in với ghế ${j + 1}: BF ${exact}${locked} → cần ${pct(0.5 + rp, 1)} equity (risk premium +${pct(rp, 1)}; all-in 2 người, không tính dead money như blind/ante)`;
}

/** "xấp xỉ" detail for the status line and the matrix heading. */
function approxText(a: IcmApprox | undefined, seats: number, groups: number): string {
  if (!a) return 'xấp xỉ';
  const parts: string[] = [];
  if (a.explicitSeats < seats) parts.push(`gộp ${seats - a.explicitSeats} ghế có stack gần sân vào sân`);
  if (a.fieldGroups < groups) parts.push(a.fieldGroups === 1 ? 'sân gộp về 1 nhóm stack TB: stack ngắn bị đánh giá thấp' : `sân gộp còn ${a.fieldGroups} nhóm`);
  return `xấp xỉ${parts.length ? `: ${parts.join('; ')}` : ''}`;
}

function groupLabel(mode: FieldMode, g: FieldGroup, avg: number, index: number): string {
  if (mode === 'avg') return 'Mỗi người ngoài bàn';
  if (mode === 'custom') return `Ngoài bàn, nhóm ${index + 1}`;
  return `Ngoài bàn, nhóm ${g.stack < avg * 0.6 ? 'ngắn' : g.stack > avg * 1.5 ? 'lớn' : 'vừa'}`;
}

export function IcmTab() {
  const settings = useTournamentSettings();
  const [form, setForm] = useState<Form>(() => (saved && saved.settings === settings ? saved.form : formFrom(settings)));
  const [result, setResult] = useState<{ key: string; payouts: number[]; report?: IcmReport; error?: string } | null>(null);

  // New tournament settings → prefill again (compares with the settings the form was built for, so StrictMode's
  // double effect run does not wipe the saved edits).
  const formSettings = useRef(settings);
  useEffect(() => {
    if (formSettings.current === settings) return;
    formSettings.current = settings;
    setForm(formFrom(settings));
  }, [settings]);
  useEffect(() => { saved = { settings, form }; }, [settings, form]);

  const payouts = settings.payouts;
  const withBounty = hasBounty(settings.eventType) && !!settings.bounty;
  const bountyShare = withBounty ? settings.bounty!.share : 0;
  const progressive = withBounty ? settings.bounty!.progressive : 0;
  const pool = poolBuyIns(settings.fieldSize, bountyShare);
  const parsed = useMemo(() => parseForm(form, payouts, withBounty, settings.fieldSize), [form, payouts, withBounty, settings.fieldSize]);

  // Recompute in the Web Worker whenever the inputs are valid: immediately the first time, then debounced, with at
  // most one ICM request in flight (only the latest inputs are sent when it finishes). A result is only shown for the
  // inputs it was computed from, so "busy" is simply "no result for the current inputs yet".
  const reqKey = parsed.errors.length ? '' : JSON.stringify([parsed.stacks, parsed.others]);
  const inFlight = useRef(false);
  const queued = useRef<(() => void) | null>(null);
  const hasResult = useRef(false);
  useEffect(() => {
    if (!reqKey) return;
    let live = true;
    const [stacks, others] = JSON.parse(reqKey) as [number[], FieldGroup[]];
    const send = () => {
      if (!live) return;
      inFlight.current = true;
      const done = (r: { report?: IcmReport; error?: string }) => {
        inFlight.current = false;
        if (live) { hasResult.current = true; setResult({ key: reqKey, payouts, ...r }); }
        const next = queued.current;
        queued.current = null;
        next?.();
      };
      compute<IcmReport>({ kind: 'icm', stacks, payouts, others }).then(
        (report) => done({ report }),
        (e) => done({ error: (e as Error).message }),
      );
    };
    const timer = setTimeout(() => { if (inFlight.current) queued.current = send; else send(); }, hasResult.current ? 150 : 0);
    return () => {
      live = false;
      clearTimeout(timer);
      if (queued.current === send) queued.current = null;
    };
  }, [reqKey, payouts]);
  const current = result && result.key === reqKey && result.payouts === payouts ? result : null;
  const shown = current?.report ?? null;
  const calcErr = current?.error ?? '';
  const busy = !!reqKey && !current;

  // Keyboard focus after deleting a seat: the × of the row that took its place (or the previous one), else "+ Ghế".
  const delRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const focusAfterDelete = useRef<number | null>(null);
  useEffect(() => {
    const i = focusAfterDelete.current;
    if (i === null) return;
    focusAfterDelete.current = null;
    (delRefs.current[Math.min(i, form.rows.length - 1)] ?? addRef.current)?.focus();
  }, [form.rows.length]);

  const setRow = (i: number, patch: Partial<Row>) => setForm((f) => ({ ...f, rows: f.rows.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
  const addSeat = () => setForm((f) => ({ ...f, rows: [...f.rows, { stack: f.fieldAvg || '1', bounty: '1' }] }));
  const removeSeat = (i: number) => {
    focusAfterDelete.current = i;
    setForm((f) => ({
      ...f,
      rows: f.rows.filter((_, k) => k !== i),
      hero: f.hero === i ? 0 : f.hero > i ? f.hero - 1 : f.hero,
    }));
  };
  const setUnit = (unit: Unit) => setForm((f) => {
    if (unit === f.unit) return f;
    const k = num(f.bbChips);
    if (!(k > 0)) return f; // stays in chips: the "1bb" error tells the user what to fix
    const conv = (t: string) => { const x = num(t); return Number.isFinite(x) ? fmtNum(unit === 'chips' ? x * k : x / k, 12) : t; }; // 12 digits: 7+ digit chip counts survive a round trip
    return {
      ...f,
      unit,
      rows: f.rows.map((r) => ({ ...r, stack: conv(r.stack) })),
      fieldAvg: conv(f.fieldAvg),
      groups: f.groups.map((g) => ({ ...g, stack: conv(g.stack) })),
    };
  });
  const setFieldMode = (mode: FieldMode) => setForm((f) => {
    if (mode !== 'custom' || f.groups.length) return { ...f, fieldMode: mode };
    // First switch to custom: start from the realistic preset.
    const m = num(f.playersLeft) - f.rows.length;
    const preset = realisticField(Number.isInteger(m) && m > 0 ? m : 0, num(f.fieldAvg) > 0 ? num(f.fieldAvg) : 1);
    const groups = Array.from({ length: MAX_FIELD_GROUPS }, (_, i) => (preset[i]
      ? { count: String(preset[i].count), stack: fmtNum(preset[i].stack) }
      : { count: '0', stack: f.fieldAvg || '1' }));
    return { ...f, fieldMode: mode, groups };
  });
  const setGroup = (i: number, patch: Partial<GroupRow>) => setForm((f) => ({ ...f, groups: f.groups.map((g, k) => (k === i ? { ...g, ...patch } : g)) }));

  const others = parsed.othersCount;
  const paid = payouts.length;
  const unitLabel = form.unit === 'bb' ? 'bb' : 'chip';
  const avgNum = num(form.fieldAvg);
  // Money already paid to busted players (after ITM): the remaining players' $EV sums to less than 100%.
  const left = num(form.playersLeft);
  const paidPlaces = Math.min(paid, settings.fieldSize);
  const bustedPaid = Number.isInteger(left) ? Math.max(0, paidPlaces - left) : 0;
  const bustedShare = bustedPaid ? payouts.slice(left, paidPlaces).reduce((a, b) => a + b, 0) : 0;
  const fieldLabel = form.fieldMode === 'avg' ? 'sân: mọi người bằng stack TB' : `sân ${parsed.others.length} nhóm stack`;

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Máy tính ICM (Malmuth–Harville): $EV của mỗi người theo stack và bảng trả thưởng trong thiết lập giải
          ({settings.fieldSize.toLocaleString('vi-VN')} entry, trả {paid.toLocaleString('vi-VN')} hạng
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
          <button onClick={() => setForm(formFrom(settings))}>Lấy lại từ thiết lập giải</button>
        </div>
        {others > 0 && (
          <div className="row">
            <label className="small">Stack ngoài bàn:{' '}
              <select value={form.fieldMode} onChange={(e) => setFieldMode(e.target.value as FieldMode)} aria-label="Phân bố stack ngoài bàn">
                <option value="real">Phân bố thực tế (3 nhóm ngắn / vừa / lớn)</option>
                <option value="avg">Đều nhau (mọi người = stack TB)</option>
                <option value="custom">Tự nhập (tối đa {MAX_FIELD_GROUPS} nhóm)</option>
              </select>
            </label>
            {form.fieldMode !== 'custom' && (
              <label className="small">Stack TB ngoài bàn ({unitLabel}):{' '}
                <input className="num-input" type="number" min={0} value={form.fieldAvg} aria-label="Stack trung bình ngoài bàn"
                  onChange={(e) => setForm((f) => ({ ...f, fieldAvg: e.target.value }))} />
              </label>
            )}
            {form.fieldMode === 'custom' && form.groups.map((g, i) => (
              <span key={i} className="small icm-group">Nhóm {i + 1}:{' '}
                <input className="num-input" type="number" min={0} step={1} value={g.count} aria-label={`Số người nhóm ${i + 1}`}
                  onChange={(e) => setGroup(i, { count: e.target.value })} /> người ×{' '}
                <input className="num-input" type="number" min={0} value={g.stack} aria-label={`Stack nhóm ${i + 1}`}
                  onChange={(e) => setGroup(i, { stack: e.target.value })} /> {unitLabel}
              </span>
            ))}
          </div>
        )}
        {others > 0 && form.fieldMode === 'avg' && (
          <p className="small warn warn-note">
            Sân “đều nhau”: không ai ngoài bàn ngắn hơn stack TB, nên stack ngắn ở bàn bị loại trước quá thường xuyên → $EV
            và bubble factor của stack ngắn / vừa bị đánh giá THẤP (khoảng 10–25% BF ở bubble); stack lớn gần như không đổi.
            Dùng “Phân bố thực tế” để sát hơn.
          </p>
        )}

        <div className="scroll-x">
          <table className="icm-table">
            <thead>
              <tr>
                <th>Ghế</th><th>Bạn</th><th>Stack ({unitLabel})</th>{withBounty && <th>Bounty (× khởi điểm)</th>}
                <th>% chip</th><th>$EV (% pool)</th><th>$EV (buy-in)</th>
                {withBounty && <th title="Tiền mặt bạn nhận ngay khi loại người này">Loại được: tiền ngay (buy-in)</th>}
                {withBounty && progressive > 0 && <th title="Phần bounty cộng vào đầu bạn, chỉ nhận về sau">Cộng vào đầu bạn (buy-in)</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {form.rows.map((r, i) => {
                const bv = withBounty && Number.isFinite(parsed.bounties[i]) ? bountyValue(parsed.bounties[i], settings.bounty!) : null;
                return (
                  <tr key={i} className={i === form.hero ? 'hero' : ''}>
                    <td>{i + 1}</td>
                    <td><input type="radio" className="hero-radio" name="icm-hero" checked={i === form.hero} aria-label={`Ghế ${i + 1} là bạn`}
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
                    {withBounty && <td className="numc">{bv ? bv.cash.toFixed(2) : ''}</td>}
                    {withBounty && progressive > 0 && <td className="numc">{bv ? bv.toHead.toFixed(2) : ''}</td>}
                    <td>{form.rows.length > MIN_SEATS && (
                      <button className="link danger seat-del" aria-label={`Xoá ghế ${i + 1}`} ref={(el) => { delRefs.current[i] = el; }}
                        onClick={() => removeSeat(i)}>×</button>
                    )}</td>
                  </tr>
                );
              })}
              {others > 0 && parsed.others.filter((g) => Number.isInteger(g.count) && g.count > 0).map((g, gi) => (
                <tr className="muted" key={`g${gi}`}>
                  <td colSpan={3}>{groupLabel(form.fieldMode, g, avgNum, gi)} (×{g.count.toLocaleString('vi-VN')}{form.fieldMode === 'avg' ? '' : `, ${fmtNum(g.stack)} ${unitLabel}`})</td>
                  {withBounty && <td />}
                  <td className="numc">{shown ? pct(shown.groupChipShare[gi], 3) : ''}</td>
                  <td className="numc">{shown ? pct(shown.groupEach[gi], 3) : ''}</td>
                  <td className="numc">{shown ? (shown.groupEach[gi] * pool).toFixed(2) : ''}</td>
                  {withBounty && <td />}{withBounty && progressive > 0 && <td />}<td />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row">
          {form.rows.length < MAX_SEATS && <button ref={addRef} onClick={addSeat}>+ Ghế</button>}
          <span className="muted small icm-status" aria-live="polite">
            {busy ? 'Đang tính…' : shown ? `Prize pool ${pool.toLocaleString('vi-VN')} buy-in · ${shown.method === 'merged'
              ? `${approxText(shown.approx, form.rows.length, parsed.others.length)} (xem ghi chú)`
              : others > 0 ? `tính đủ theo mô hình (${fieldLabel})` : 'tính chính xác theo mô hình'}` : ''}
          </span>
        </div>
        {shown && bustedPaid > 0 && (
          <p className="muted small">
            Tổng $EV của {Number(left).toLocaleString('vi-VN')} người còn lại = {pct(1 - bustedShare, 1)} pool (&lt; 100%) vì đã trả
            thưởng cho {bustedPaid.toLocaleString('vi-VN')} người bị loại ({pct(bustedShare, 1)} pool).
          </p>
        )}
        {parsed.errors.length > 0 && <ul className="error small settings-errors">{parsed.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {calcErr && <p className="error">{calcErr}</p>}
      </div>

      {shown && (
        <div className="panel bf-panel">
          <h3>Bubble factor giữa các ghế{shown.matrix.method === 'merged' ? ` (${approxText(shown.matrix.approx, form.rows.length, parsed.others.length)})` : ''}</h3>
          <p className="muted small">
            Ô hàng A, cột B: A all-in với B (stack hiệu dụng = stack nhỏ hơn) — $EV A mất khi thua chia cho $EV A được khi thắng.
            1.00 = như chipEV; càng lớn càng phải chặt. Equity cần để call = BF / (1 + BF) cho all-in 2 người KHÔNG có dead
            money (blind, ante trong pot làm giảm mức này); di chuột để xem. “&gt; 100”: rất lớn; “∞”: thắng gần như không thêm
            $EV (đã gần như chắc vé / chắc thưởng).
          </p>
          <table className="bf-matrix">
            <thead>
              <tr><th>A \ B</th>{form.rows.map((_, j) => <th key={j}>{j + 1}</th>)}</tr>
            </thead>
            <tbody>
              {shown.matrix.bf.map((row, i) => (
                <tr key={i} className={i === form.hero ? 'hero' : ''}>
                  <th>{i + 1}</th>
                  {row.map((bf, j) => (
                    <td key={j} className="numc" style={{ background: i === j ? undefined : bfColor(bf) }} title={bfTitle(i, j, bf)}>{i === j ? '' : fmtBf(bf)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel">
        <h3>Giả định của mô hình</h3>
        <ul className="muted small">
          <li>Malmuth–Harville: xác suất về nhất = stack / tổng chip; các hạng sau tính lần lượt theo cùng quy tắc. Không mô phỏng các ván sau (không FGS), không tính kỹ năng, vị trí hay blind. So với kết quả thực tế / FGS, mô hình này hơi đánh giá cao stack ngắn và đánh giá thấp stack lớn.</li>
          <li>Người chơi ngoài bàn được mô tả bằng tối đa {MAX_FIELD_GROUPS} nhóm (số người × stack). “Phân bố thực tế” chia sân theo phân bố log-normal (hệ số biến thiên 0,8) thành 30% stack ngắn (≈ 0,37× TB), 45% vừa (≈ 0,84× TB) và 25% lớn (≈ 2,05× TB), tổng chip bằng số người × stack TB. “Đều nhau” cho mọi người stack TB: stack ngắn bị đánh giá thấp.</li>
          <li>Khi số trạng thái quá lớn (sân hàng trăm / nghìn người, nhiều hạng trả thưởng), mỗi phép tính giữ riêng các ghế xa stack sân nhất (stack ngắn được giữ trước), gộp các ghế gần stack sân vào nhóm gần nhất, và nếu vẫn quá lớn thì gộp các nhóm stack lớn của sân trước — kết quả ghi “xấp xỉ” kèm phần đã gộp.</li>
          <li>Prize pool = số entry × buy-in (bỏ qua phí; giải re-entry tính mỗi lần mua vào){withBounty ? '; với PKO/KO chỉ tính phần không phải bounty' : ''}.
            {withBounty && (progressive > 0
              ? ` Bounty KHÔNG cộng vào $EV ICM. PKO: loại một người, bạn nhận ngay ${pct(1 - progressive, 0)} bounty của họ bằng tiền (cột “tiền ngay”), ${pct(progressive, 0)} còn lại cộng vào bounty trên đầu bạn (không phải tiền ngay: người loại bạn sẽ nhận phần đó; nếu vô địch bạn nhận lại).`
              : ' Bounty KHÔNG cộng vào $EV ICM. KO: loại một người, bạn nhận ngay toàn bộ bounty của họ bằng tiền.')}</li>
        </ul>
      </div>
    </div>
  );
}
