import './icm.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { computeLatest } from '../lib/compute';
import {
  bountyValue, fieldCount, FieldGroup, fieldGroups, icmInputErrors, IcmReport, MAX_FIELD_GROUPS, paidOut, poolBuyIns,
  REALISTIC_FIELD_SHAPE, realisticField, chipChop, realisticGroups, riskPremiumFromBf,
} from '../lib/icm';
import { isInt } from '../lib/num';
import { equalSeats, defaultBountyUnits, hasBounty, seatedNote, TournamentSettings } from '../lib/tournament';
import { useTournamentSettings } from './TournamentSettings';
import { BF_LOCKED, diverging, fmtBf, pct } from './display';
import { Term } from './Term';

const MIN_SEATS = 2;
const MAX_SEATS = 10;
const DEFAULT_BB_CHIPS = 1000;
const BB_CHIPS_ERROR = 'Giá trị 1bb (chip) phải lớn hơn 0';

type Unit = 'bb' | 'chips';
/** How the players not at this table are described. */
type FieldMode = 'real' | 'avg' | 'custom';
/**
 * A stack as typed, with the unit it was typed in. The unit selector is display-only: values are never rewritten, and
 * the engine always gets bb (so switching the unit reuses the last result).
 */
interface Amount { text: string; unit: Unit }
interface Row { stack: Amount; bounty: string }
interface GroupRow { count: string; stack: Amount }
interface Form {
  /** Display unit. */
  unit: Unit;
  /** Chips per big blind (only needed to show / read stacks in the other unit). */
  bbChips: string;
  rows: Row[];
  hero: number;
  playersLeft: string;
  /** Price of a buy-in, to show the prize money ('' = in buy-ins). */
  buyIn: string;
  fieldMode: FieldMode;
  /** Average stack of the players not at this table ('real' and 'avg' modes). */
  fieldAvg: Amount;
  /** 'custom' mode: up to MAX_FIELD_GROUPS groups (count 0 = unused). */
  groups: GroupRow[];
}

const fmtNum = (x: number, digits = 6) => String(Number(x.toPrecision(digits)));
/** Field-row stack: 3 significant digits, whole units kept (14.6 bb, 50.9 bb, 14643 chip; QA FIX-2 T-1). */
const fmtStack = (x: number) => (Math.abs(x) >= 100 ? String(Math.round(x)) : fmtNum(x, 3));
const bbAmount = (x: number): Amount => ({ text: fmtNum(x), unit: 'bb' });

/** Prefill: stacks / bounties / hero seat from the settings when set, else one full table at the average stack. */
function formFrom(s: TournamentSettings): Form {
  const seats = s.stacks?.length ? s.stacks.length : Math.min(s.tableSize, s.playersLeft);
  const stacks = s.stacks?.length ? s.stacks : Array<number>(seats).fill(s.avgStackBb);
  return {
    unit: 'bb',
    bbChips: String(DEFAULT_BB_CHIPS),
    // Missing bounties: the stage's mean bounty (B-61), as the solvers use.
    rows: stacks.map((x, i) => ({ stack: bbAmount(x), bounty: fmtNum(s.bounties?.[i] ?? defaultBountyUnits(s), s.bounties ? 6 : 3) })),
    hero: Math.min(Math.max(0, s.heroSeat - 1), seats - 1),
    playersLeft: String(s.playersLeft),
    buyIn: '',
    fieldMode: 'real',
    fieldAvg: bbAmount(s.avgStackBb),
    groups: [],
  };
}

// The tab is unmounted when another tab is shown: keep the user's edits for the same tournament settings.
let saved: { settings: TournamentSettings; form: Form } | null = null;

const num = (t: string) => (t.trim() === '' ? NaN : Number(t));

interface Parsed {
  /** Table stacks in bb. */
  stacks: number[];
  bounties: number[];
  /** Non-empty field groups sent to the engine (stacks in bb; 'real' mode: with their shape label). */
  others: (FieldGroup & { label?: string })[];
  /** Players not at the table (NaN when "Số người còn lại" is invalid). */
  othersCount: number;
  errors: string[];
  /** No blocking error: the inputs can be computed (a bad "1bb" value only blocks when a stack was typed in chips). */
  ok: boolean;
}

/** Form-level checks; the stack / payout / field-group checks are the engine's own (icmInputErrors). */
function parseForm(f: Form, payouts: number[], withBounty: boolean, fieldSize: number): Parsed {
  const k = num(f.bbChips);
  const toBb = (a: Amount) => (a.unit === 'bb' ? num(a.text) : num(a.text) / k);
  const stacks = f.rows.map((r) => toBb(r.stack));
  const bounties = f.rows.map((r) => num(r.bounty));
  const left = num(f.playersLeft);
  const m = Number.isInteger(left) ? left - stacks.length : NaN;
  const errors: string[] = [];
  if (!Number.isInteger(left) || left < stacks.length) errors.push(`Số người còn lại phải là số nguyên ≥ số người ở bàn (${stacks.length})`);
  else if (left > fieldSize) errors.push(`Số người còn lại tối đa ${fieldSize.toLocaleString('en-US')} (số entry của giải)`);
  if (withBounty && !bounties.every((b) => Number.isFinite(b) && b > 0)) errors.push('Bounty mỗi ghế phải là số lớn hơn 0');
  const custom = m > 0 && f.fieldMode === 'custom';
  let field: (FieldGroup & { label?: string })[] = [];
  if (custom) {
    field = f.groups.map((g) => ({ count: num(g.count), stack: toBb(g.stack) }));
    const total = fieldCount(field);
    if (field.every((g) => isInt(g.count) && g.count >= 0) && total !== m) {
      errors.push(`Tổng số người các nhóm (${total.toLocaleString('en-US')}) phải bằng số người ngoài bàn (${m.toLocaleString('en-US')})`);
    }
  } else if (m > 0) {
    const avg = toBb(f.fieldAvg);
    if (!(Number.isFinite(avg) && avg > 0)) errors.push('Stack trung bình ngoài bàn phải lớn hơn 0');
    field = f.fieldMode === 'avg' ? [{ count: m, stack: avg }] : realisticField(m, avg);
  }
  const typedInChips = [...f.rows.map((r) => r.stack), ...(custom ? f.groups.map((g) => g.stack) : m > 0 ? [f.fieldAvg] : [])]
    .some((a) => a.unit === 'chips');
  const badBbChips = !(k > 0) && (f.unit === 'chips' || typedInChips);
  if (badBbChips && typedInChips) errors.push(BB_CHIPS_ERROR);
  if (!errors.length) errors.push(...icmInputErrors(stacks, payouts, field));
  const ok = !errors.length;
  if (badBbChips && !typedInChips) errors.push(BB_CHIPS_ERROR); // only the display needs it
  return { stacks, bounties, others: fieldGroups(field), othersCount: m, errors, ok };
}

/** The point of the matrix in a sentence: what the hero's most expensive all-in needs. */
function HeroNeed({ bf, hero }: { bf: readonly number[] | undefined; hero: number }) {
  const worst = bf?.reduce((b, x, j) => (j !== hero && Number.isFinite(x) && (b < 0 || x > bf[b]) ? j : b), -1) ?? -1;
  if (!bf || worst < 0) return null;
  const same = bf.every((x, j) => j === hero || Math.abs(x - bf[worst]) < 0.005);
  return <p>{same ? `Bạn (ghế ${hero + 1}) all-in với bất kỳ ai ở bàn` : `Đắt nhất với bạn (ghế ${hero + 1}) là all-in với ghế ${worst + 1}`}: cần khoảng <b>{Math.round((100 * bf[worst]) / (1 + bf[worst]))}% equity</b>; nếu chỉ tính chip là 50%.</p>;
}

/** Heatmap colour: neutral at BF 1, brown as the bubble factor grows (≥ 2.5 = full), blue below 1. */
function bfColor(bf: number): string {
  if (!Number.isFinite(bf)) return Number.isNaN(bf) ? 'transparent' : diverging(false, '.9');
  if (bf < 1) return diverging(true, Math.min(0.8, (1 - bf) * 2).toFixed(2));
  return diverging(false, Math.min(0.9, ((bf - 1) / 1.5) * 0.9).toFixed(2));
}


function bfTitle(i: number, j: number, bf: number): string {
  if (i === j) return '';
  if (Number.isNaN(bf)) return `Ghế ${i + 1} vs ghế ${j + 1}: không đổi $EV`;
  const rp = riskPremiumFromBf(bf);
  const exact = bf === Infinity ? '∞' : bf.toFixed(2);
  const locked = bf >= BF_LOCKED ? ' — thắng gần như không thêm $EV (đã gần như chắc vé / chắc thưởng)' : '';
  return `Ghế ${i + 1} all-in với ghế ${j + 1}: BF ${exact}${locked} → cần ${pct(0.5 + rp, 1)} equity (risk premium +${pct(rp, 1)}; all-in 2 người, không tính dead money như blind/ante)`;
}

/** Label of field group i. */
function groupLabel(mode: FieldMode, groups: Parsed['others'], i: number): string {
  if (mode === 'avg') return 'Mỗi người ngoài bàn';
  return `Ngoài bàn, nhóm ${mode === 'real' && groups[i].label ? groups[i].label : i + 1}`;
}

/** "Phân bố thực tế" description, from the preset itself: "30% stack ngắn (≈ 0,37× TB), …". */
const shapeParts = REALISTIC_FIELD_SHAPE.map((g, i) => `${Math.round(g.share * 100)}% ${i === 0 ? 'stack ' : ''}${g.label} (≈ ${g.factor.toFixed(2).replace('.', ',')}× TB)`);
const SHAPE_TEXT = `${shapeParts.slice(0, -1).join(', ')} và ${shapeParts[shapeParts.length - 1]}`;
const SHAPE_OPTION = `Phân bố thực tế (${REALISTIC_FIELD_SHAPE.length} nhóm ${REALISTIC_FIELD_SHAPE.map((g) => g.label).join(' / ')})`;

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
    setForm((f) => ({ ...formFrom(settings), buyIn: f.buyIn }));
  }, [settings]);
  useEffect(() => { saved = { settings, form }; }, [settings, form]);

  const payouts = settings.payouts;
  const bounty = hasBounty(settings.eventType) ? settings.bounty : undefined;
  const withBounty = !!bounty;
  const bountyShare = bounty?.share ?? 0;
  const progressive = bounty?.progressive ?? 0;
  const pool = poolBuyIns(settings.fieldSize, bountyShare);
  const parsed = useMemo(() => parseForm(form, payouts, withBounty, settings.fieldSize), [form, payouts, withBounty, settings.fieldSize]);

  // Recompute in the Web Worker whenever the inputs are valid: immediately the first time, then debounced, latest
  // inputs only (computeLatest). A result is only shown for the inputs it was computed from, so "busy" is simply "no
  // result for the current inputs yet". The key only depends on the engine input (bb), not on the display unit.
  const reqKey = useMemo(() => (parsed.ok ? JSON.stringify([parsed.stacks, parsed.others]) : ''), [parsed]);
  const hasResult = useRef(false);
  useEffect(() => {
    if (!reqKey) return;
    const { stacks, others } = parsed; // the parsed inputs that produced reqKey
    let cancel: (() => void) | undefined;
    const timer = setTimeout(() => {
      cancel = computeLatest<IcmReport>('icm', { kind: 'icm', stacks, payouts, others }, ({ result, error }) => {
        hasResult.current = true;
        setResult({ key: reqKey, payouts, report: result, error });
      });
    }, hasResult.current ? 150 : 0);
    return () => {
      clearTimeout(timer);
      cancel?.();
    };
  }, [reqKey, payouts]); // not `parsed`: reqKey identifies its engine input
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

  // The "Kéo ngang" hint only while the seat table really overflows its box (QA UX-1 R-8).
  const scrollRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const check = () => setOverflow(box.scrollWidth > box.clientWidth + 1);
    const ro = new ResizeObserver(check);
    ro.observe(box);
    if (box.firstElementChild) ro.observe(box.firstElementChild);
    check();
    return () => ro.disconnect();
  }, []);

  const setRow = (i: number, patch: Partial<Row>) => setForm((f) => ({ ...f, rows: f.rows.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
  const addSeat = () => setForm((f) => ({ ...f, rows: [...f.rows, { stack: f.fieldAvg.text ? f.fieldAvg : { text: '1', unit: f.unit }, bounty: '1' }] }));
  const removeSeat = (i: number) => {
    focusAfterDelete.current = i;
    setForm((f) => ({
      ...f,
      rows: f.rows.filter((_, k) => k !== i),
      hero: f.hero === i ? 0 : f.hero > i ? f.hero - 1 : f.hero,
    }));
  };
  // Display only (stays in chips without a valid "1bb": its error tells the user what to fix).
  const setUnit = (unit: Unit) => setForm((f) => (num(f.bbChips) > 0 ? { ...f, unit } : f));
  const setFieldMode = (mode: FieldMode) => setForm((f) => {
    if (mode !== 'custom' || f.groups.length) return { ...f, fieldMode: mode };
    // First switch to custom: start from the realistic preset (every group, in the unit of the field average).
    const avg = num(f.fieldAvg.text);
    const groups = realisticGroups(num(f.playersLeft) - f.rows.length, avg > 0 ? avg : 1)
      .map((g) => ({ count: String(g.count), stack: { text: fmtNum(g.stack), unit: f.fieldAvg.unit } }));
    return { ...f, fieldMode: mode, groups };
  });
  const setGroup = (i: number, patch: Partial<GroupRow>) => setForm((f) => ({ ...f, groups: f.groups.map((g, k) => (k === i ? { ...g, ...patch } : g)) }));
  /** A stack typed in an input: in the unit shown. */
  const typed = (text: string): Amount => ({ text, unit: form.unit });

  // Stacks in the display unit.
  const bbChips = num(form.bbChips);
  const toUnit = (bb: number) => (form.unit === 'chips' ? bb * bbChips : bb);
  const display = (a: Amount): string => {
    if (a.unit === form.unit) return a.text;
    const x = num(a.text) * (form.unit === 'chips' ? bbChips : 1 / bbChips);
    return bbChips > 0 && Number.isFinite(x) ? fmtNum(x) : '';
  };

  const others = parsed.othersCount;
  const paid = payouts.length;
  const unitLabel = form.unit === 'bb' ? 'bb' : 'chip';
  const left = num(form.playersLeft);
  // $EV and bounties in money once the price of a buy-in is typed.
  const price = num(form.buyIn) > 0 ? num(form.buyIn) : null;
  const prizeUnit = price ? 'tiền' : 'buy-in';
  const money = (buyIns: number) => (price ? (buyIns * price).toLocaleString('en-US', { maximumFractionDigits: buyIns * price < 1000 ? 2 : 0 }) : buyIns.toFixed(2));
  // Only when everyone left sits here: a deal by chips next to the ICM one.
  const chop = others === 0 && parsed.ok ? chipChop(parsed.stacks, payouts) : null;
  /** A satellite's seat as a share of the pool: players there think in seats. 0 when a custom table has unequal places (more than a last cash prize). */
  const seatShare = settings.eventType === 'satellite' && equalSeats({ eventType: settings.eventType, payouts }) >= paid - 1 ? payouts[0] ?? 0 : 0;
  const busted = paidOut(payouts, left, settings.fieldSize);
  // B-20: a satellite where everyone left has a seat: every action has the same $EV.
  // Only for a valid players left (QA FIX-2 T-2): an input error describes no state this message could apply to.
  const seatedMsg = parsed.errors.length ? '' : seatedNote({ eventType: settings.eventType, payouts, playersLeft: left });
  const fieldLabel = form.fieldMode === 'avg' ? 'sân: mọi người bằng stack TB' : `sân ${parsed.others.length} nhóm stack`;

  return (
    <div>
      <div className="panel">
        <h2>Tính ICM</h2>
        <p className="muted small">
          Theo bảng trả thưởng trong Thiết lập giải (<Term id="malmuth-harville">Malmuth–Harville</Term>, {settings.fieldSize.toLocaleString('en-US')} entry, trả {paid.toLocaleString('en-US')} hạng
          {withBounty ? `; payout là phần prize pool không tính bounty (${pct(1 - bountyShare, 0)} buy-in)` : ''}).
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
          <label className="small">Giá buy-in (không gồm phí):{' '}
            <input className="num-input" type="number" min={0} value={form.buyIn} placeholder="vd. 10" aria-label="Giá buy-in, để xem $EV ra tiền"
              onChange={(e) => setForm((f) => ({ ...f, buyIn: e.target.value }))} />
          </label>
          <button onClick={() => setForm((f) => ({ ...formFrom(settings), buyIn: f.buyIn }))}>Lấy lại từ thiết lập giải</button>
        </div>
        {others > 0 && (
          <div className="row">
            <label className="small">Stack ngoài bàn:{' '}
              <select value={form.fieldMode} onChange={(e) => setFieldMode(e.target.value as FieldMode)} aria-label="Phân bố stack ngoài bàn">
                <option value="real">{SHAPE_OPTION}</option>
                <option value="avg">Đều nhau (mọi người = stack TB)</option>
                <option value="custom">Tự nhập (tối đa {MAX_FIELD_GROUPS} nhóm)</option>
              </select>
            </label>
            {form.fieldMode !== 'custom' && (
              <label className="small">Stack TB ngoài bàn ({unitLabel}):{' '}
                <input className="num-input" type="number" min={0} value={display(form.fieldAvg)} aria-label="Stack trung bình ngoài bàn"
                  onChange={(e) => { const fieldAvg = typed(e.target.value); setForm((f) => ({ ...f, fieldAvg })); }} />
              </label>
            )}
            {form.fieldMode === 'custom' && form.groups.map((g, i) => (
              <span key={i} className="small icm-group">Nhóm {i + 1}:{' '}
                <input className="num-input" type="number" min={0} step={1} value={g.count} aria-label={`Số người nhóm ${i + 1}`}
                  onChange={(e) => setGroup(i, { count: e.target.value })} /> người ×{' '}
                <input className="num-input" type="number" min={0} value={display(g.stack)} aria-label={`Stack nhóm ${i + 1}`}
                  onChange={(e) => setGroup(i, { stack: typed(e.target.value) })} /> {unitLabel}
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

        <div className="scroll-x" ref={scrollRef}>
          <table className="icm-table icm-seats">
            <thead>
              <tr>
                <th>Ghế (bạn)</th><th>Stack ({unitLabel})</th>{withBounty && <th>Bounty (× khởi điểm)</th>}
                <th>% chip</th><th>$EV (<Term id="pool">% pool</Term>)</th><th>$EV ({prizeUnit})</th>{chop && <th title="Mỗi người nhận hạng thấp nhất còn lại, phần còn lại chia theo chip">Chia theo chip ({prizeUnit})</th>}
                {withBounty && <th title="Tiền mặt bạn nhận ngay khi loại người này">Loại được: tiền ngay ({prizeUnit})</th>}
                {withBounty && progressive > 0 && <th title="Phần bounty cộng vào đầu bạn, chỉ nhận về sau">Cộng vào đầu bạn ({prizeUnit})</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {form.rows.map((r, i) => {
                const bv = bounty && Number.isFinite(parsed.bounties[i]) ? bountyValue(parsed.bounties[i], bounty) : null;
                return (
                  <tr key={i} className={i === form.hero ? 'hero' : ''}>
                    <td><label className="icm-seat"><input type="radio" className="hero-radio" name="icm-hero" checked={i === form.hero} aria-label={`Ghế ${i + 1} là bạn`}
                      onChange={() => setForm((f) => ({ ...f, hero: i }))} />{i + 1}</label></td>
                    <td><input className="num-input" type="number" min={0} value={display(r.stack)} aria-label={`Stack ghế ${i + 1}`}
                      onChange={(e) => setRow(i, { stack: typed(e.target.value) })} /></td>
                    {withBounty && (
                      <td><input className="num-input" type="number" min={0} step={0.5} value={r.bounty} aria-label={`Bounty ghế ${i + 1}`}
                        onChange={(e) => setRow(i, { bounty: e.target.value })} /></td>
                    )}
                    <td className="numc">{shown ? pct(shown.chipShare[i], others > 1000 ? 4 : 2) : ''}</td>
                    <td className="numc eqc">{shown ? pct(shown.equity[i], 3) : ''}{shown && seatShare > 0 && <span className="muted"> ({(shown.equity[i] / seatShare).toFixed(2)} vé)</span>}</td>
                    <td className="numc">{shown ? money(shown.equity[i] * pool) : ''}</td>
                    {chop && <td className="numc">{money(chop[i] * pool)}</td>}
                    {withBounty && <td className="numc">{bv ? money(bv.cash) : ''}</td>}
                    {withBounty && progressive > 0 && <td className="numc">{bv ? money(bv.toHead) : ''}</td>}
                    <td>{form.rows.length > MIN_SEATS && (
                      <button className="link danger seat-del" aria-label={`Xoá ghế ${i + 1}`} ref={(el) => { delRefs.current[i] = el; }}
                        onClick={() => removeSeat(i)}>×</button>
                    )}</td>
                  </tr>
                );
              })}
              {others > 0 && parsed.others.map((g, i) => (
                <tr className="muted" key={`g${i}`}>
                  <td colSpan={2}>{groupLabel(form.fieldMode, parsed.others, i)} (×{g.count.toLocaleString('en-US')}{form.fieldMode === 'avg' ? '' : `, ${fmtStack(toUnit(g.stack))} ${unitLabel}`})</td>
                  {withBounty && <td />}
                  <td className="numc">{shown ? pct(shown.groupChipShare[i], 3) : ''}</td>
                  <td className="numc">{shown ? pct(shown.groupEach[i], 3) : ''}</td>
                  <td className="numc">{shown ? money(shown.groupEach[i] * pool) : ''}</td>
                  {withBounty && <td />}{withBounty && progressive > 0 && <td />}<td />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={`muted small icm-scroll-hint${overflow ? ' icm-overflow' : ''}`}>Kéo ngang để xem thêm cột →</p>
        <div className="row">
          {form.rows.length < MAX_SEATS && <button ref={addRef} onClick={addSeat}>+ Ghế</button>}
          <span className="muted small icm-status" aria-live="polite">
            {busy ? 'Đang tính…' : shown ? `Prize pool ${pool.toLocaleString('en-US')} buy-in · ${others > 0 ? `tính đủ theo mô hình (${fieldLabel})` : 'tính chính xác theo mô hình'}` : ''}
            {seatedMsg && <>{busy || shown ? ' · ' : ''}{seatedMsg}</>}
          </span>
        </div>
        {chop && (
          <p className="muted small">
            Chia theo chip: ai cũng nhận hạng thấp nhất còn lại, phần còn lại chia theo số chip.{' '}
            {chop.length === 2 ? 'Còn 2 người thì cách này và ICM cho cùng kết quả.' : 'Cách này thường cho người nhiều chip hơn mức ICM, đôi khi hơn cả giải nhất, nên khi bàn deal hãy so với cột $EV.'}
            {withBounty && ' Chưa gồm bounty: bounty trên đầu mỗi người phải thoả thuận riêng.'}
          </p>
        )}
        {shown && busted.players > 0 && (
          <p className="muted small">
            Tổng $EV của {left.toLocaleString('en-US')} người còn lại = {pct(1 - busted.share, 1)} pool (&lt; 100%) vì đã trả
            thưởng cho {busted.players.toLocaleString('en-US')} người bị loại ({pct(busted.share, 1)} pool).
          </p>
        )}
        {parsed.errors.length > 0 && <ul className="error small settings-errors">{parsed.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {calcErr && <p className="error">{calcErr}</p>}
      </div>

      {shown && (
        <div className="panel bf-panel">
          <h3><Term id="bubble-factor">Bubble factor</Term> giữa các ghế</h3>
          <HeroNeed bf={shown.bf[form.hero]} hero={form.hero} />
          <p className="muted small">
            Ô hàng A, cột B: A all-in với B (stack hiệu dụng = stack nhỏ hơn) — $EV A mất khi thua chia cho $EV A được khi thắng.
            1.00 = như chipEV; càng lớn càng phải chặt. Equity cần để call = BF / (1 + BF) cho all-in 2 người KHÔNG có dead
            money (blind, ante trong pot làm giảm mức này). “&gt; 100”: rất lớn; “∞”: thắng gần như không thêm
            $EV (đã gần như chắc vé / chắc thưởng).
          </p>
          <table className="bf-matrix">
            <thead>
              <tr><th>A \ B</th>{form.rows.map((_, j) => <th key={j}>{j + 1}</th>)}</tr>
            </thead>
            <tbody>
              {shown.bf.map((row, i) => (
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

      <details className="panel">
        <summary>Giả định của mô hình</summary>
        <ul className="muted small">
          <li>Malmuth–Harville: xác suất về nhất = stack / tổng chip; các hạng sau tính lần lượt theo cùng quy tắc. Không mô phỏng các ván sau (muốn tính thêm: chọn <Term id="fgs">FGS</Term> ở Lời giải push/fold hoặc Bảng push/fold), không tính kỹ năng, vị trí hay blind. So với kết quả thực tế / FGS, mô hình này hơi đánh giá cao stack ngắn và đánh giá thấp stack lớn.</li>
          <li>Người chơi ngoài bàn được mô tả bằng tối đa {MAX_FIELD_GROUPS} nhóm (số người × stack). “Phân bố thực tế” chia sân theo phân bố log-normal (hệ số biến thiên 0,8) thành {SHAPE_TEXT}, tổng chip bằng số người × stack TB. “Đều nhau” cho mọi người stack TB: stack ngắn bị đánh giá thấp.</li>
          <li>Tính đúng theo mô hình cho mọi cỡ giải, kể cả hàng chục nghìn người: không gộp ghế hay nhóm stack nào.</li>
          <li>Prize pool = số entry × buy-in (bỏ qua phí; giải re-entry tính mỗi lần mua vào){withBounty ? '; với PKO/KO chỉ tính phần không phải bounty' : ''}.
            {withBounty && (progressive > 0
              ? ` Bounty KHÔNG cộng vào $EV ICM. PKO: loại một người, bạn nhận ngay ${pct(1 - progressive, 0)} bounty của họ bằng tiền (cột “tiền ngay”), ${pct(progressive, 0)} còn lại cộng vào bounty trên đầu bạn (không phải tiền ngay: người loại bạn sẽ nhận phần đó; nếu vô địch bạn nhận lại).`
              : ' Bounty KHÔNG cộng vào $EV ICM. KO: loại một người, bạn nhận ngay toàn bộ bounty của họ bằng tiền.')}
            {withBounty && ' Bubble factor ở trang này vì thế cao hơn thực tế. Push/fold, Study và các bài luyện tính thêm phần bounty bạn còn ăn được về sau (theo tỉ lệ chip), nên risk premium ở đó thấp hơn.'}</li>
        </ul>
      </details>
    </div>
  );
}
