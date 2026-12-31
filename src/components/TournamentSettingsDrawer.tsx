import { RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SettingsFocus } from './TournamentSettings';
import { fmtBb, pctShare } from '../lib/format';
import { poolInBuyIns } from '../lib/study';
import {
  ANTE_DEFAULTS, ANTE_LABELS, ANTE_MAX, AnteType, defaultBountyUnits, defaultSettings, EVENT_LABELS, EVENT_TYPES, EventType, FIELD_SIZE_ERROR, FIELD_SIZES,
  hasBounty, itmNote, MAX_FIELD_SIZE, MAX_PASTE_CHARS, PAYOUT_LABELS, parsePayoutTable, PayoutPresetId, SB_LABELS, SITE_LABELS, SITE_PRESETS,
  seatedNote, sitePreset, SitePresetId, Stage, STAGE_LABELS, STAGES, TABLE_SIZES, tableLabel, TableSize, TournamentSettings,
  validateSettings, validField, withCustomPayouts, withEventType, withFieldSize, withPayoutPreset, withStage, withTableSize,
} from '../lib/tournament';

const pct = (x: number) => pctShare(x, x < 0.1 ? 2 : 1);
/** Error of a paste box cleared after it held text (B-16): Save stays blocked until a table is pasted or a preset chosen. */
const PASTE_EMPTY = 'Dán bảng trả thưởng hoặc chọn preset';
/** Controlled number inputs must never receive NaN (React warns); an empty / invalid entry shows as ''. */
const num = (x: number | undefined) => (typeof x === 'number' && Number.isFinite(x) ? x : '');
/** Pasted text larger than this is parsed after a short pause instead of on every keystroke. */
const IMMEDIATE_PARSE_CHARS = 20000;
/** Typed field sizes above this regenerate the payout table after a short pause (or on blur), not on every keystroke. */
const IMMEDIATE_FIELD_SIZE = 10000;

/** The textarea content for a stored custom table (the original pasted text is not persisted). */
const payoutsToText = (p: number[]) => p.map((x, i) => `${i + 1}. ${Number((x * 100).toPrecision(6))}%`).join('\n');

/** Optional per-seat lists typed as text, with the message shown when the text is not a list of numbers. */
const LIST_ERRORS = {
  stacks: 'Stack phải là số (bb), cách nhau bởi dấu phẩy',
  bounties: 'Bounty từng ghế phải là số, cách nhau bởi dấu phẩy',
} as const;
type ListKey = keyof typeof LIST_ERRORS;
const LIST_KEYS = Object.keys(LIST_ERRORS) as ListKey[];
const parseList = (text: string): number[] | null => {
  const nums = text.split(/[,;\s]+/).filter(Boolean).map(Number);
  return nums.some((n) => !Number.isFinite(n)) ? null : nums;
};

/** Control that keeps focus when the form is reloaded with new settings. */
type FocusTarget = 'site' | 'defaults' | SettingsFocus;
type Load = (settings: TournamentSettings, edited: boolean, focus?: FocusTarget) => void;

/** Dialog body (lazy-loaded inside the modal shell of TournamentSettings.tsx). */
export default function SettingsDrawer({ initial, focus, syncVersion, onSave, onCancel }: {
  initial: TournamentSettings;
  /** Field to focus first (opened from another tab). */
  focus?: SettingsFocus;
  syncVersion: number;
  onSave: (s: TournamentSettings) => void;
  onCancel: () => void;
}) {
  // Loading other settings (site preset, defaults, account copy) remounts the form via `key`.
  const [form, setForm] = useState<{ key: number; settings: TournamentSettings; focus?: FocusTarget }>({ key: 0, settings: initial, focus });
  const [syncNotice, setSyncNotice] = useState(false);
  // Whether the user edited anything (an account sync then asks before replacing the edits).
  const touched = useRef(false);
  const load: Load = (settings, edited, focus) => {
    touched.current = edited;
    setForm((f) => ({ key: f.key + 1, settings, focus }));
  };

  // Account sync finished while the dialog is open: reload, or offer to when the user already edited.
  const firstSync = useRef(syncVersion);
  useEffect(() => {
    if (syncVersion === firstSync.current) return;
    if (touched.current) setSyncNotice(true);
    else load(initial, false);
  }, [syncVersion]);

  return (
    <>
      <p className="muted small">
        Lời giải, Bảng push/fold, ICM và drill «Bàn của tôi» dùng toàn bộ thiết lập này; drill «Bàn ngẫu nhiên» dùng định dạng, payout, ante và giai đoạn. Preset site là cấu trúc điển hình (xấp xỉ, không phải cấu trúc chính thức), có thể sửa từng mục.
      </p>
      {syncNotice && (
        <p className="small warn">
          Thiết lập trên tài khoản vừa được tải về.{' '}
          <button className="link" onClick={() => { load(initial, false); setSyncNotice(false); }}>Dùng bản từ tài khoản</button>
        </p>
      )}
      <SettingsForm key={form.key} initial={form.settings} focus={form.focus} touched={touched} load={load} onSave={onSave} onCancel={onCancel} />
    </>
  );
}

function SettingsForm({ initial, focus, touched, load, onSave, onCancel }: {
  initial: TournamentSettings;
  focus?: FocusTarget;
  touched: RefObject<boolean>;
  load: Load;
  onSave: (s: TournamentSettings) => void;
  onCancel: () => void;
}) {
  const [s, setS] = useState<TournamentSettings>(initial);
  const [paste, setPaste] = useState(() => (initial.payoutPreset === 'custom' ? payoutsToText(initial.payouts) : ''));
  const [pasteMsg, setPasteMsg] = useState<{ ok: boolean; text: string; warning?: string } | null>(null);
  const [lists, setLists] = useState<Record<ListKey, string>>(() => ({
    stacks: initial.stacks?.join(', ') ?? '', bounties: initial.bounties?.join(', ') ?? '',
  }));
  const [fieldCustom, setFieldCustom] = useState(!FIELD_SIZES.includes(initial.fieldSize));
  // Typed field size not applied yet: invalid (reported below) or large and waiting for the typing to pause.
  const [fieldDraft, setFieldDraft] = useState<number | null>(null);
  const pasteTimer = useRef<number | undefined>(undefined);
  // Custom table started from a long (> 1,000 rows) current table with an empty box: clearing the box after an edit goes
  // back to it with the hint, not to an error (QA FIX-2 R-6a; B-16 AC 3).
  const longStart = useRef<number[] | null>(null);
  const fieldTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => { window.clearTimeout(pasteTimer.current); window.clearTimeout(fieldTimer.current); }, []);
  /** Empties the paste box: its text, message, pending parse and long-table start. */
  const resetPaste = () => { window.clearTimeout(pasteTimer.current); setPaste(''); setPasteMsg(null); longStart.current = null; };
  // The table left 'custom' (preset or event type change): the box is gone, so is its state — before paint, so no stale
  // error blocks Save and no pending parse switches the table back to custom (B-16 regression, QA FIX-2 R-6b).
  useLayoutEffect(() => { if (s.payoutPreset !== 'custom') resetPaste(); }, [s.payoutPreset]);

  const validation = useMemo(() => validateSettings(s), [s]);
  const errors = [...new Set([
    ...validation,
    ...(fieldDraft !== null && !validField(fieldDraft) ? [FIELD_SIZE_ERROR] : []),
    ...LIST_KEYS.filter((k) => lists[k].trim() && !parseList(lists[k])).map((k) => LIST_ERRORS[k]),
    ...(pasteMsg && !pasteMsg.ok ? [pasteMsg.text] : []),
  ])];
  const edit = (f: (x: TournamentSettings) => TournamentSettings) => { touched.current = true; setS(f); };
  const set = (patch: Partial<TournamentSettings>) => edit((x) => ({ ...x, ...patch }));

  const parsePaste = (text: string) => {
    if (!text.trim()) {
      const base = longStart.current;
      if (base) { setPasteMsg(null); edit((x) => (x.payouts === base ? x : withCustomPayouts(x, base))); }
      else setPasteMsg({ ok: false, text: PASTE_EMPTY });
      return;
    }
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

  /** Stacks / bounties text: an empty box removes the list, a list of numbers is applied, anything else is reported. */
  const applyList = (key: ListKey, text: string) => {
    setLists((l) => ({ ...l, [key]: text }));
    if (!text.trim()) edit((x) => { const n = { ...x }; delete n[key]; return n; });
    else {
      const nums = parseList(text);
      if (nums) set({ [key]: nums } as Partial<TournamentSettings>);
    }
  };

  // Field size: satellite seats that were the default follow the new field (withFieldSize). Only valid sizes are applied.
  const commitField = (n: number) => {
    window.clearTimeout(fieldTimer.current);
    setFieldDraft(null);
    edit((x) => withFieldSize(x, n));
  };
  const typeField = (n: number) => {
    window.clearTimeout(fieldTimer.current);
    if (validField(n) && n <= IMMEDIATE_FIELD_SIZE) { commitField(n); return; }
    touched.current = true;
    setFieldDraft(n);
    if (validField(n)) fieldTimer.current = window.setTimeout(() => commitField(n), 250);
  };
  const pendingField = fieldDraft !== null && validField(fieldDraft) ? fieldDraft : null;
  const save = () => {
    const next = pendingField === null ? s : withFieldSize(s, pendingField);
    if (next !== s && validateSettings(next).length) commitField(pendingField!);
    else onSave(next);
  };

  const p = s.payouts;
  const minCashMultiple = p.length ? p[p.length - 1] * poolInBuyIns(s) : 0;
  const seated = seatedNote(s);
  const seatMax = s.stacks?.length ?? s.tableSize;

  return (
    <>
      <fieldset className="field-group">
        <legend>Giải đấu</legend>
      <label className="field">Site preset
        <select value={s.site} autoFocus={focus === 'site'} onChange={(e) => load(sitePreset(e.target.value as SitePresetId), true, 'site')}>
          {SITE_PRESETS.map((id) => <option key={id} value={id}>{SITE_LABELS[id]} (xấp xỉ)</option>)}
        </select>
      </label>

      <label className="field">Số ghế mỗi bàn
        <select value={s.tableSize} onChange={(e) => edit((x) => withTableSize(x, Number(e.target.value) as TableSize))}>
          {TABLE_SIZES.map((t) => <option key={t} value={t}>{tableLabel(t)}</option>)}
        </select>
      </label>

      <label className="field">Loại giải
        <select value={s.eventType} onChange={(e) => {
          const ev = e.target.value as EventType;
          edit((x) => withEventType(x, ev));
          if (!hasBounty(ev)) setLists((l) => ({ ...l, bounties: '' }));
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
            <input type="text" value={lists.bounties} placeholder={`vd: 1, 1.5, 1, 2 (để trống: bounty TB ≈ ${fmtBb(defaultBountyUnits(s))}× theo giai đoạn)`} onChange={(e) => applyList('bounties', e.target.value)} />
          </label>
        </>
      )}
      </fieldset>

      <fieldset className="field-group">
        <legend>Blind và open</legend>
      <div className="field-row">
        <label className="field">Ante
          <select value={s.ante.type} onChange={(e) => {
            const type = e.target.value as AnteType;
            set({ ante: { type, amount: ANTE_DEFAULTS[type] } });
          }}>
            {(Object.keys(ANTE_LABELS) as AnteType[]).map((t) => <option key={t} value={t}>{ANTE_LABELS[t]}</option>)}
          </select>
        </label>
        {s.ante.type !== 'none' && (
          <label className="field">Mức ante (bb)
            <input type="number" min={0} max={ANTE_MAX[s.ante.type]} step={s.ante.type === 'bb' ? 0.1 : 0.025} value={num(s.ante.amount)}
              onChange={(e) => set({ ante: { ...s.ante, amount: e.target.valueAsNumber } })} />
          </label>
        )}
      </div>
      {s.ante.type === 'classic' && <p className="small muted">Ante cổ điển: mỗi người trả mức này (tổng = mức × số người ở bàn).</p>}

      <div className="field-row">
        <label className="field">Open size (bb)
          <input type="number" min={2} max={5} step={0.1} value={num(s.open.openBb)}
            onChange={(e) => set({ open: { ...s.open, openBb: e.target.valueAsNumber } })} />
        </label>
        <label className="field">SB
          <select value={s.open.sb} onChange={(e) => set({ open: { ...s.open, sb: e.target.value as TournamentSettings['open']['sb'] } })}>
            {(Object.keys(SB_LABELS) as TournamentSettings['open']['sb'][]).map((k) => <option key={k} value={k}>{SB_LABELS[k]}</option>)}
          </select>
        </label>
      </div>
      </fieldset>

      <fieldset className="field-group">
        <legend>Field và trả thưởng</legend>
      <div className="field-row">
        <label className="field">Số người chơi
          <select value={fieldCustom ? 'custom' : s.fieldSize} onChange={(e) => {
            if (e.target.value === 'custom') { setFieldCustom(true); return; }
            setFieldCustom(false);
            commitField(Number(e.target.value));
          }}>
            {FIELD_SIZES.map((n) => <option key={n} value={n}>{n.toLocaleString('en-US')}</option>)}
            <option value="custom">Tự nhập…</option>
          </select>
        </label>
        {fieldCustom && (
          <label className="field">Nhập số người
            <input type="number" min={2} max={MAX_FIELD_SIZE} step={1} value={num(fieldDraft ?? s.fieldSize)}
              onChange={(e) => typeField(e.target.valueAsNumber)} onBlur={() => { if (pendingField !== null) commitField(pendingField); }} />
          </label>
        )}
      </div>

      <label className="field">Trả thưởng
        <select value={s.payoutPreset} onChange={(e) => {
          const preset = e.target.value as PayoutPresetId;
          edit((x) => withPayoutPreset(x, preset));
          if (preset !== 'custom') return; // leaving custom: resetPaste (layout effect above)
          // Start a custom table from the current one (short tables only; long ones are pasted).
          const long = s.payouts.length > 1000;
          longStart.current = long ? s.payouts : null;
          setPaste(long ? '' : payoutsToText(s.payouts));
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
            onChange={(e) => { const k = e.target.valueAsNumber; edit((x) => withPayoutPreset(x, x.payoutPreset, k)); }} />
        </label>
      )}
      {s.payoutPreset === 'custom' && (
        <label className="field">Dán bảng trả thưởng (mỗi hạng một dòng: %, tỉ lệ hoặc số tiền; "4-5: 10%" = mỗi hạng 10%)
          <textarea rows={4} value={paste} maxLength={MAX_PASTE_CHARS} placeholder={'1. 25%\n2. 15%\n3. 10%\n4-5. 7%\n…'} onChange={(e) => applyPaste(e.target.value)} />
          {pasteMsg && <span className={`small ${pasteMsg.ok ? 'ok' : 'error'}`}>{pasteMsg.text}</span>}
          {pasteMsg?.warning && <span className="small warn">{pasteMsg.warning}</span>}
          {!pasteMsg && !paste.trim() && p.length > 0 && <span className="small muted">Đang dùng bảng hiện tại ({p.length} giải) — dán bảng mới để thay.</span>}
        </label>
      )}
      {p.length > 0 && (
        <p className="small muted payout-preview">
          {p.length} giải · 1st {pct(p[0])}{p[1] !== undefined && <> · 2nd {pct(p[1])}</>}{p[2] !== undefined && <> · 3rd {pct(p[2])}</>}
          {Number.isFinite(minCashMultiple) && p.length > 3 && <> · min-cash ≈ {minCashMultiple.toFixed(2)}× buy-in{hasBounty(s.eventType) ? ' (không tính bounty)' : ''}</>}
          {Number.isFinite(s.fieldSize) && s.fieldSize > 0 && <> · trả {pct(Math.min(1, p.length / s.fieldSize))} số người</>}
          {hasBounty(s.eventType) && <><br />Tỉ lệ trên là phần quỹ thưởng không tính bounty.</>}
          {s.payoutPreset !== 'custom' && s.payoutPreset !== 'satellite' && <><br />Bảng ước lượng theo công thức (không phải bảng chính thức của site) — dán bảng thật nếu có.</>}
        </p>
      )}
      </fieldset>

      <fieldset className="field-group">
        <legend>Giai đoạn và stack</legend>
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
      {seated && <p className="warn small">{seated}</p>}
      {itmNote(s) && <p className="warn small">{itmNote(s)}. Giảm số người còn lại nếu muốn tính sau khi vào tiền.</p>}
      <p className="small muted">Số người còn lại và stack trung bình tự đặt theo giai đoạn (ước lượng), có thể sửa.</p>
      <label className="field">Stack từng ghế (bb, tuỳ chọn — ví dụ bàn cuối)
        <input type="text" autoFocus={focus === 'stacks'} value={lists.stacks} placeholder="vd: 25, 40, 12.5, 60" onChange={(e) => applyList('stacks', e.target.value)} />
      </label>
      <div className="field-row">
        <label className="field">Ghế của bạn (hero)
          <input type="number" min={1} max={seatMax} step={1} value={num(s.heroSeat)} onChange={(e) => set({ heroSeat: e.target.valueAsNumber })} />
        </label>
        <label className="field">Ghế button
          <input type="number" min={1} max={seatMax} step={1} value={num(s.buttonSeat)} onChange={(e) => set({ buttonSeat: e.target.valueAsNumber })} />
        </label>
      </div>
      </fieldset>

      {errors.length > 0 && (
        <ul className="error small settings-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
      )}
      <div className="row drawer-footer">
        <button className="primary" disabled={errors.length > 0} onClick={save}>Lưu</button>
        <button onClick={onCancel}>Huỷ</button>
        <button className="link" autoFocus={focus === 'defaults'} onClick={() => load(defaultSettings(), true, 'defaults')}>Mặc định (GG · 8-max · Freezeout)</button>
      </div>
    </>
  );
}
