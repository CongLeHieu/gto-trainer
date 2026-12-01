import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ANTE_LABELS, AnteType, defaultSeats, defaultSettings, EVENT_LABELS, EVENT_TYPES, EventType, FIELD_SIZES, hasBounty, MAX_FIELD_SIZE,
  MAX_PASTE_CHARS, PAYOUT_LABELS, parsePayoutTable, PayoutPresetId, SITE_LABELS, SITE_PRESETS, sitePreset, SitePresetId, Speed,
  SPEED_LABELS, SPEEDS, Stage, STAGE_LABELS, STAGES, TABLE_SIZES, TableSize, TournamentSettings, validateSettings, withCustomPayouts,
  withEventType, withFieldSize, withPayoutPreset, withStage, withTableSize,
} from '../lib/tournament';

const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`;
/** Controlled number inputs must never receive NaN (React warns); an empty / invalid entry shows as ''. */
const num = (x: number | undefined) => (typeof x === 'number' && Number.isFinite(x) ? x : '');
/** Pasted text larger than this is parsed after a short pause instead of on every keystroke. */
const IMMEDIATE_PARSE_CHARS = 20000;

/** The textarea content for a stored custom table (the original pasted text is not persisted). */
const payoutsToText = (p: number[]) => p.map((x, i) => `${i + 1}. ${Number((x * 100).toPrecision(6))}%`).join('\n');

const FOCUSABLE = 'button:not([disabled]),select:not([disabled]),input:not([disabled]),textarea:not([disabled]),[href],[tabindex]:not([tabindex="-1"])';

export default function SettingsDrawer({ initial, syncVersion, onClose, onSave }: {
  initial: TournamentSettings;
  syncVersion: number;
  onClose: () => void;
  onSave: (s: TournamentSettings) => void;
}) {
  const [s, setS] = useState<TournamentSettings>(initial);
  const [paste, setPaste] = useState(() => (initial.payoutPreset === 'custom' ? payoutsToText(initial.payouts) : ''));
  const [pasteMsg, setPasteMsg] = useState<{ ok: boolean; text: string; warning?: string } | null>(null);
  const [stacksText, setStacksText] = useState(initial.stacks?.join(', ') ?? '');
  const [stacksError, setStacksError] = useState('');
  const [bountiesText, setBountiesText] = useState(initial.bounties?.join(', ') ?? '');
  const [bountiesError, setBountiesError] = useState('');
  const [fieldCustom, setFieldCustom] = useState(!FIELD_SIZES.includes(initial.fieldSize));
  const [syncNotice, setSyncNotice] = useState(false);
  // Whether the user edited anything (an account sync then asks before replacing the edits).
  const touched = useRef(false);
  // Whether the user typed a satellite seat count (otherwise seats follow the field size).
  const seatsTouched = useRef(false);
  const dialogRef = useRef<HTMLElement>(null);
  const pasteTimer = useRef<number | undefined>(undefined);
  // Only a click that both starts and ends on the backdrop closes the drawer (not a text selection dragged out of it).
  const downOnBackdrop = useRef(false);

  const reset = useCallback((next: TournamentSettings) => {
    setS(next);
    setFieldCustom(!FIELD_SIZES.includes(next.fieldSize));
    setPaste(next.payoutPreset === 'custom' ? payoutsToText(next.payouts) : '');
    setPasteMsg(null);
    setStacksText(next.stacks?.join(', ') ?? '');
    setStacksError('');
    setBountiesText(next.bounties?.join(', ') ?? '');
    setBountiesError('');
    seatsTouched.current = false;
  }, []);

  // Account sync finished while the drawer is open: reload, or offer to when the user already edited.
  const firstSync = useRef(syncVersion);
  useEffect(() => {
    if (syncVersion === firstSync.current) return;
    if (touched.current) setSyncNotice(true);
    else reset(initial);
  }, [syncVersion]);

  // Focus: move into the dialog on open and trap Tab inside (Esc is handled by the opener, which restores focus).
  useEffect(() => {
    const root = dialogRef.current;
    root?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => () => window.clearTimeout(pasteTimer.current), []);

  const errors = [
    ...validateSettings(s), ...(stacksError ? [stacksError] : []), ...(bountiesError ? [bountiesError] : []),
    ...(pasteMsg && !pasteMsg.ok ? [pasteMsg.text] : []),
  ];
  const edit = (f: (x: TournamentSettings) => TournamentSettings) => { touched.current = true; setS(f); };
  const set = (patch: Partial<TournamentSettings>) => edit((x) => ({ ...x, ...patch }));

  const parsePaste = (text: string) => {
    if (!text.trim()) { setPasteMsg(null); return; }
    const r = parsePayoutTable(text);
    if ('error' in r) setPasteMsg({ ok: false, text: r.error });
    else {
      setPasteMsg({ ok: true, text: `${r.note} — ${r.payouts.length} giải`, warning: r.warning });
      edit((x) => withCustomPayouts(x, r.payouts));
    }
  };
  const applyPaste = (text: string) => {
    touched.current = true;
    setPaste(text);
    window.clearTimeout(pasteTimer.current);
    if (text.length <= IMMEDIATE_PARSE_CHARS) parsePaste(text);
    else pasteTimer.current = window.setTimeout(() => parsePaste(text), 200);
  };

  const parseList = (text: string): number[] | null => {
    const nums = text.split(/[,;\s]+/).filter(Boolean).map(Number);
    return nums.some((n) => !Number.isFinite(n)) ? null : nums;
  };
  const applyStacks = (text: string) => {
    setStacksText(text);
    if (!text.trim()) { setStacksError(''); edit((x) => { const n = { ...x }; delete n.stacks; return n; }); return; }
    const nums = parseList(text);
    if (!nums) { setStacksError('Stack phải là số (bb), cách nhau bởi dấu phẩy'); return; }
    setStacksError('');
    set({ stacks: nums });
  };
  const applyBounties = (text: string) => {
    setBountiesText(text);
    if (!text.trim()) { setBountiesError(''); edit((x) => { const n = { ...x }; delete n.bounties; return n; }); return; }
    const nums = parseList(text);
    if (!nums) { setBountiesError('Bounty từng ghế phải là số, cách nhau bởi dấu phẩy'); return; }
    setBountiesError('');
    set({ bounties: nums });
  };

  const applyField = (n: number) => edit((x) => {
    const y = withFieldSize(x, n);
    // Seats the user never typed follow the field (1 seat per 10 entries).
    if (y.eventType === 'satellite' && !seatsTouched.current && Number.isInteger(n) && n >= 2 && n <= MAX_FIELD_SIZE) {
      return withPayoutPreset(y, y.payoutPreset, defaultSeats(n));
    }
    return y;
  });

  const p = s.payouts;
  const minCashMultiple = p.length ? p[p.length - 1] * s.fieldSize : 0;
  const seatMax = s.stacks?.length ?? s.tableSize;

  return (
    <div className="drawer-backdrop"
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) onClose(); downOnBackdrop.current = false; }}>
      <aside ref={dialogRef} className="drawer" role="dialog" aria-modal="true" aria-label="Thiết lập giải đấu" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2 className="grow" style={{ margin: 0 }}>Thiết lập giải đấu</h2>
          <button className="link" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <p className="muted small">
          Mọi công cụ (ICM, solver, study, drill) sẽ dùng thiết lập này. Preset site là cấu trúc điển hình (xấp xỉ, không phải cấu trúc chính thức), có thể sửa từng mục.
        </p>
        {syncNotice && (
          <p className="small warn">
            Thiết lập trên tài khoản vừa được tải về.{' '}
            <button className="link" onClick={() => { reset(initial); touched.current = false; setSyncNotice(false); }}>Dùng bản từ tài khoản</button>
          </p>
        )}

        <label className="field">Site preset
          <select value={s.site} onChange={(e) => { reset(sitePreset(e.target.value as SitePresetId)); touched.current = true; }}>
            {SITE_PRESETS.map((id) => <option key={id} value={id}>{SITE_LABELS[id]} (xấp xỉ)</option>)}
          </select>
        </label>

        <label className="field">Số ghế mỗi bàn
          <select value={s.tableSize} onChange={(e) => edit((x) => withTableSize(x, Number(e.target.value) as TableSize))}>
            {TABLE_SIZES.map((t) => <option key={t} value={t}>{t === 2 ? 'Heads-up' : `${t}-max`}</option>)}
          </select>
        </label>

        <label className="field">Loại giải
          <select value={s.eventType} onChange={(e) => {
            const ev = e.target.value as EventType;
            edit((x) => withEventType(x, ev));
            if (!hasBounty(ev)) { setBountiesText(''); setBountiesError(''); }
            if (ev !== 'satellite') seatsTouched.current = false;
          }}>
            {EVENT_TYPES.map((t) => <option key={t} value={t}>{EVENT_LABELS[t]}</option>)}
          </select>
        </label>

        {hasBounty(s.eventType) && s.bounty && (
          <>
            <div className="field-row">
              <label className="field">Bounty (% buy-in)
                <input type="number" min={0} max={99} step={5} value={num(Math.round(s.bounty.share * 1000) / 10)}
                  onChange={(e) => set({ bounty: { ...s.bounty!, share: e.target.valueAsNumber / 100 } })} />
              </label>
              <label className="field">Cộng vào đầu mình (%)
                <input type="number" min={0} max={100} step={5} value={num(Math.round(s.bounty.progressive * 1000) / 10)}
                  onChange={(e) => set({ bounty: { ...s.bounty!, progressive: e.target.valueAsNumber / 100 } })} />
              </label>
            </div>
            <label className="field">Bounty từng ghế (× bounty khởi điểm, tuỳ chọn)
              <input type="text" value={bountiesText} placeholder="vd: 1, 1.5, 1, 2 (mặc định 1)" onChange={(e) => applyBounties(e.target.value)} />
            </label>
          </>
        )}

        <label className="field">Tốc độ (ghi chú, chưa dùng trong tính toán)
          <select value={s.speed} onChange={(e) => set({ speed: e.target.value as Speed })}>
            {SPEEDS.map((t) => <option key={t} value={t}>{SPEED_LABELS[t]}</option>)}
          </select>
        </label>

        <div className="field-row">
          <label className="field">Ante
            <select value={s.ante.type} onChange={(e) => {
              const type = e.target.value as AnteType;
              set({ ante: { type, amount: type === 'none' ? 0 : type === 'bb' ? 1 : 0.125 } });
            }}>
              {(Object.keys(ANTE_LABELS) as AnteType[]).map((t) => <option key={t} value={t}>{ANTE_LABELS[t]}</option>)}
            </select>
          </label>
          {s.ante.type !== 'none' && (
            <label className="field">Mức ante (bb)
              <input type="number" min={0} max={s.ante.type === 'bb' ? 2 : 0.5} step={s.ante.type === 'bb' ? 0.1 : 0.025} value={num(s.ante.amount)}
                onChange={(e) => set({ ante: { ...s.ante, amount: e.target.valueAsNumber } })} />
            </label>
          )}
        </div>
        {s.ante.type === 'classic' && <p className="small muted">Ante cổ điển: mỗi người trả mức này (tổng = mức × số người ở bàn).</p>}

        <div className="field-row">
          <label className="field">Số người chơi
            <select value={fieldCustom ? 'custom' : s.fieldSize} onChange={(e) => {
              if (e.target.value === 'custom') { setFieldCustom(true); return; }
              setFieldCustom(false);
              applyField(Number(e.target.value));
            }}>
              {FIELD_SIZES.map((n) => <option key={n} value={n}>{n.toLocaleString('en-US')}</option>)}
              <option value="custom">Tự nhập…</option>
            </select>
          </label>
          {fieldCustom && (
            <label className="field">Nhập số người
              <input type="number" min={2} max={MAX_FIELD_SIZE} step={1} value={num(s.fieldSize)}
                onChange={(e) => applyField(e.target.valueAsNumber)} />
            </label>
          )}
        </div>

        <label className="field">Trả thưởng
          <select value={s.payoutPreset} onChange={(e) => {
            const preset = e.target.value as PayoutPresetId;
            edit((x) => withPayoutPreset(x, preset));
            // Start a custom table from the current one (short tables only; long ones are pasted).
            setPaste(preset === 'custom' && s.payouts.length <= 1000 ? payoutsToText(s.payouts) : '');
            setPasteMsg(null);
          }}>
            {(Object.keys(PAYOUT_LABELS) as PayoutPresetId[])
              .filter((id) => (id === 'satellite') === (s.eventType === 'satellite') || id === 'custom')
              .map((id) => <option key={id} value={id}>{PAYOUT_LABELS[id]}</option>)}
          </select>
        </label>
        {s.eventType === 'satellite' && (
          <label className="field">Số ghế (seat)
            <input type="number" min={1} max={MAX_FIELD_SIZE} step={1} value={num(s.seats)}
              onChange={(e) => { seatsTouched.current = true; const k = e.target.valueAsNumber; edit((x) => withPayoutPreset(x, x.payoutPreset, k)); }} />
          </label>
        )}
        {s.payoutPreset === 'custom' && (
          <label className="field">Dán bảng trả thưởng (mỗi hạng một dòng: %, tỉ lệ hoặc số tiền; "4-5: 10%" = mỗi hạng 10%)
            <textarea rows={4} value={paste} maxLength={MAX_PASTE_CHARS} placeholder={'1. 25%\n2. 15%\n3. 10%\n4-5. 7%\n…'} onChange={(e) => applyPaste(e.target.value)} />
            {pasteMsg && <span className={`small ${pasteMsg.ok ? 'ok' : 'error'}`}>{pasteMsg.text}</span>}
            {pasteMsg?.warning && <span className="small warn">{pasteMsg.warning}</span>}
          </label>
        )}
        {p.length > 0 && (
          <p className="small muted payout-preview">
            {p.length} giải · 1st {pct(p[0])}{p[1] !== undefined && <> · 2nd {pct(p[1])}</>}{p[2] !== undefined && <> · 3rd {pct(p[2])}</>}
            {Number.isFinite(minCashMultiple) && p.length > 3 && <> · min-cash ≈ {minCashMultiple.toFixed(2)}× buy-in</>}
            {Number.isFinite(s.fieldSize) && s.fieldSize > 0 && <> · trả {pct(Math.min(1, p.length / s.fieldSize))} số người</>}
            {hasBounty(s.eventType) && <><br />Tỉ lệ trên là phần quỹ thưởng không tính bounty.</>}
            {s.payoutPreset !== 'custom' && s.payoutPreset !== 'satellite' && <><br />Bảng ước lượng theo công thức (không phải bảng chính thức của site) — dán bảng thật nếu có.</>}
          </p>
        )}

        <label className="field">Giai đoạn
          <select value={s.stage} onChange={(e) => edit((x) => withStage(x, e.target.value as Stage))}>
            {STAGES.map((t) => <option key={t} value={t}>{STAGE_LABELS[t]}</option>)}
          </select>
        </label>
        <div className="field-row">
          <label className="field">Số người còn lại
            <input type="number" min={2} max={Number.isFinite(s.fieldSize) ? s.fieldSize : undefined} step={1} value={num(s.playersLeft)}
              onChange={(e) => set({ playersLeft: e.target.valueAsNumber })} />
          </label>
          <label className="field">Stack TB (bb)
            <input type="number" min={1} step={1} value={num(s.avgStackBb)} onChange={(e) => set({ avgStackBb: e.target.valueAsNumber })} />
          </label>
          <label className="field">Stack đầu (bb)
            <input type="number" min={1} step={1} value={num(s.startingStackBb)} onChange={(e) => set({ startingStackBb: e.target.valueAsNumber })} />
          </label>
        </div>
        <p className="small muted">Số người còn lại và stack trung bình tự đặt theo giai đoạn (ước lượng), có thể sửa.</p>
        <label className="field">Stack từng ghế (bb, tuỳ chọn — ví dụ bàn cuối)
          <input type="text" value={stacksText} placeholder="vd: 25, 40, 12.5, 60" onChange={(e) => applyStacks(e.target.value)} />
        </label>
        <div className="field-row">
          <label className="field">Ghế của bạn (hero)
            <input type="number" min={1} max={seatMax} step={1} value={num(s.heroSeat)} onChange={(e) => set({ heroSeat: e.target.valueAsNumber })} />
          </label>
          <label className="field">Ghế button
            <input type="number" min={1} max={seatMax} step={1} value={num(s.buttonSeat)} onChange={(e) => set({ buttonSeat: e.target.valueAsNumber })} />
          </label>
        </div>

        <div className="field-row">
          <label className="field">Open size (bb)
            <input type="number" min={2} max={5} step={0.1} value={num(s.open.openBb)}
              onChange={(e) => set({ open: { ...s.open, openBb: e.target.valueAsNumber } })} />
          </label>
          <label className="field">SB
            <select value={s.open.sb} onChange={(e) => set({ open: { ...s.open, sb: e.target.value as TournamentSettings['open']['sb'] } })}>
              <option value="limpRaise">Limp hoặc raise</option>
              <option value="raiseOnly">Chỉ raise</option>
            </select>
          </label>
        </div>

        {errors.length > 0 && (
          <ul className="error small settings-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        )}
        <div className="row">
          <button className="primary" disabled={errors.length > 0} onClick={() => onSave(s)}>Lưu</button>
          <button onClick={onClose}>Huỷ</button>
          <button className="link" onClick={() => { reset(defaultSettings()); touched.current = true; }}>Mặc định (GG · 8-max · PKO)</button>
        </div>
      </aside>
    </div>
  );
}
