import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ANTE_LABELS, AnteType, defaultSettings, deserializeSettings, EVENT_LABELS, EVENT_TYPES, EventType, FIELD_SIZES, hasBounty,
  MAX_FIELD_SIZE, PAYOUT_LABELS, parsePayoutTable, PayoutPresetId, serializeSettings, SITE_LABELS, SITE_PRESETS, sitePreset,
  SitePresetId, Speed, SPEED_LABELS, SPEEDS, Stage, STAGE_LABELS, STAGES, summarize, TABLE_SIZES, TableSize, TournamentSettings,
  validateSettings, withEventType, withFieldSize, withPayoutPreset,
} from '../lib/tournament';
import { loadTournamentSettings, saveTournamentSettings } from '../lib/db';

export const STORAGE_KEY = 'gto.tournamentSettings';

function readLocal(): TournamentSettings {
  try {
    return deserializeSettings(localStorage.getItem(STORAGE_KEY)) ?? defaultSettings();
  } catch {
    return defaultSettings();
  }
}

function writeLocal(s: TournamentSettings) {
  try { localStorage.setItem(STORAGE_KEY, serializeSettings(s)); } catch { /* storage full / disabled: keep in memory */ }
}

interface Ctx {
  settings: TournamentSettings;
  /** Persists locally and (when signed in) to Supabase. Resolves to a status message. */
  save: (s: TournamentSettings) => Promise<string>;
}

const TournamentCtx = createContext<Ctx | null>(null);

/** Current tournament settings for any tool (ICM, solver, study, drills). */
export function useTournamentSettings(): TournamentSettings {
  const c = useContext(TournamentCtx);
  if (!c) throw new Error('useTournamentSettings outside TournamentSettingsProvider');
  return c.settings;
}

export function TournamentSettingsProvider({ user, children }: { user: User | null; children: React.ReactNode }) {
  const [settings, setSettings] = useState<TournamentSettings>(readLocal);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Bumped on every local save so a slow sign-in sync never overwrites a newer local choice.
  const saveSeq = useRef(0);

  // On sign-in: the remote copy wins if there is a valid one; otherwise upload the local settings.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const seq = saveSeq.current;
    (async () => {
      try {
        const remote = deserializeSettings(await loadTournamentSettings());
        if (cancelled || seq !== saveSeq.current) return;
        if (remote) {
          setSettings(remote);
          writeLocal(remote);
        } else {
          await saveTournamentSettings(JSON.parse(serializeSettings(settingsRef.current)));
        }
      } catch (e) {
        console.warn('tournament settings sync failed', e);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  const save = useCallback(async (s: TournamentSettings) => {
    saveSeq.current++;
    setSettings(s);
    writeLocal(s);
    try {
      const remote = await saveTournamentSettings(JSON.parse(serializeSettings(s)));
      return remote ? 'Đã lưu (máy này + tài khoản)' : 'Đã lưu trên máy này';
    } catch (e) {
      return `Đã lưu trên máy này; lỗi lưu lên tài khoản: ${(e as Error).message}`;
    }
  }, []);

  return <TournamentCtx.Provider value={{ settings, save }}>{children}</TournamentCtx.Provider>;
}

/** Header button + drawer. */
export function TournamentSettingsButton() {
  const c = useContext(TournamentCtx)!;
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
  return (
    <>
      <button className="settings-btn" onClick={() => { setStatus(''); setOpen(true); }} title="Thiết lập giải đấu">
        ⚙ {summarize(c.settings)}
      </button>
      {status && !open && <span className="small ok">{status}</span>}
      {open && (
        <SettingsDrawer
          initial={c.settings}
          onClose={() => setOpen(false)}
          onSave={async (s) => { setOpen(false); setStatus(await c.save(s)); }}
        />
      )}
    </>
  );
}

const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`;

function SettingsDrawer({ initial, onClose, onSave }: {
  initial: TournamentSettings;
  onClose: () => void;
  onSave: (s: TournamentSettings) => void;
}) {
  const [s, setS] = useState<TournamentSettings>(initial);
  const [paste, setPaste] = useState('');
  const [pasteMsg, setPasteMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [stacksText, setStacksText] = useState(initial.stacks?.join(', ') ?? '');
  const [stacksError, setStacksError] = useState('');
  const customField = !FIELD_SIZES.includes(s.fieldSize);
  const [fieldCustom, setFieldCustom] = useState(customField);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const errors = [...validateSettings(s), ...(stacksError ? [stacksError] : []), ...(pasteMsg && !pasteMsg.ok ? [pasteMsg.text] : [])];
  const set = (patch: Partial<TournamentSettings>) => setS((x) => ({ ...x, ...patch }));

  const applyPaste = (text: string) => {
    setPaste(text);
    if (!text.trim()) { setPasteMsg(null); return; }
    const r = parsePayoutTable(text);
    if ('error' in r) setPasteMsg({ ok: false, text: r.error });
    else {
      setPasteMsg({ ok: true, text: `${r.note} — ${r.payouts.length} giải` });
      set({ payouts: r.payouts });
    }
  };

  const applyStacks = (text: string) => {
    setStacksText(text);
    if (!text.trim()) { setStacksError(''); setS((x) => { const n = { ...x }; delete n.stacks; return n; }); return; }
    const parts = text.split(/[,;\s]+/).filter(Boolean);
    const nums = parts.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) { setStacksError('Stack phải là số (bb), cách nhau bởi dấu phẩy'); return; }
    setStacksError('');
    set({ stacks: nums });
  };

  const p = s.payouts;
  const minCashMultiple = p.length ? p[p.length - 1] * s.fieldSize : 0;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label="Thiết lập giải đấu" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2 className="grow" style={{ margin: 0 }}>Thiết lập giải đấu</h2>
          <button className="link" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <p className="muted small">Mọi công cụ (ICM, solver, study, drill) sẽ dùng thiết lập này. Preset là cấu trúc điển hình, có thể sửa từng mục.</p>

        <label className="field">Site preset
          <select value={s.site} onChange={(e) => { const id = e.target.value as SitePresetId; setS(sitePreset(id)); setFieldCustom(false); setPaste(''); setPasteMsg(null); setStacksText(''); setStacksError(''); }}>
            {SITE_PRESETS.map((id) => <option key={id} value={id}>{SITE_LABELS[id]}</option>)}
          </select>
        </label>

        <label className="field">Số ghế mỗi bàn
          <select value={s.tableSize} onChange={(e) => set({ tableSize: Number(e.target.value) as TableSize })}>
            {TABLE_SIZES.map((t) => <option key={t} value={t}>{t === 2 ? 'Heads-up' : `${t}-max`}</option>)}
          </select>
        </label>

        <label className="field">Loại giải
          <select value={s.eventType} onChange={(e) => setS((x) => withEventType(x, e.target.value as EventType))}>
            {EVENT_TYPES.map((t) => <option key={t} value={t}>{EVENT_LABELS[t]}</option>)}
          </select>
        </label>

        {hasBounty(s.eventType) && s.bounty && (
          <div className="field-row">
            <label className="field">Bounty (% buy-in)
              <input type="number" min={0} max={99} step={5} value={Math.round(s.bounty.share * 1000) / 10}
                onChange={(e) => set({ bounty: { ...s.bounty!, share: e.target.valueAsNumber / 100 } })} />
            </label>
            <label className="field">Cộng vào đầu mình (%)
              <input type="number" min={0} max={100} step={5} value={Math.round(s.bounty.progressive * 1000) / 10}
                onChange={(e) => set({ bounty: { ...s.bounty!, progressive: e.target.valueAsNumber / 100 } })} />
            </label>
          </div>
        )}

        <label className="field">Tốc độ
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
              <input type="number" min={0} max={2} step={s.ante.type === 'bb' ? 0.1 : 0.025} value={s.ante.amount}
                onChange={(e) => set({ ante: { ...s.ante, amount: e.target.valueAsNumber } })} />
            </label>
          )}
        </div>

        <div className="field-row">
          <label className="field">Số người chơi
            <select value={fieldCustom ? 'custom' : s.fieldSize} onChange={(e) => {
              if (e.target.value === 'custom') { setFieldCustom(true); return; }
              setFieldCustom(false);
              setS((x) => withFieldSize(x, Number(e.target.value)));
            }}>
              {FIELD_SIZES.map((n) => <option key={n} value={n}>{n.toLocaleString('en-US')}</option>)}
              <option value="custom">Tự nhập…</option>
            </select>
          </label>
          {fieldCustom && (
            <label className="field">Nhập số người
              <input type="number" min={2} max={MAX_FIELD_SIZE} step={1} value={Number.isFinite(s.fieldSize) ? s.fieldSize : ''}
                onChange={(e) => setS((x) => withFieldSize(x, e.target.valueAsNumber))} />
            </label>
          )}
        </div>

        <label className="field">Trả thưởng
          <select value={s.payoutPreset} onChange={(e) => { setS((x) => withPayoutPreset(x, e.target.value as PayoutPresetId)); setPaste(''); setPasteMsg(null); }}>
            {(Object.keys(PAYOUT_LABELS) as PayoutPresetId[])
              .filter((id) => (id === 'satellite') === (s.eventType === 'satellite') || id === 'custom')
              .map((id) => <option key={id} value={id}>{PAYOUT_LABELS[id]}</option>)}
          </select>
        </label>
        {s.payoutPreset === 'satellite' && (
          <label className="field">Số ghế (seat)
            <input type="number" min={1} step={1} value={Number.isFinite(s.seats) ? s.seats : ''}
              onChange={(e) => setS((x) => withPayoutPreset(x, 'satellite', e.target.valueAsNumber))} />
          </label>
        )}
        {s.payoutPreset === 'custom' && (
          <label className="field">Dán bảng trả thưởng (mỗi hạng một dòng: %, tỉ lệ hoặc số tiền)
            <textarea rows={4} value={paste} placeholder={'1. 25%\n2. 15%\n3. 10%\n…'} onChange={(e) => applyPaste(e.target.value)} />
            {pasteMsg && <span className={`small ${pasteMsg.ok ? 'ok' : 'error'}`}>{pasteMsg.text}</span>}
          </label>
        )}
        {p.length > 0 && (
          <p className="small muted payout-preview">
            {p.length} giải · 1st {pct(p[0])}{p[1] !== undefined && <> · 2nd {pct(p[1])}</>}{p[2] !== undefined && <> · 3rd {pct(p[2])}</>}
            {Number.isFinite(minCashMultiple) && p.length > 3 && <> · min-cash ≈ {minCashMultiple.toFixed(2)}× buy-in</>}
            {s.payoutPreset !== 'custom' && s.payoutPreset !== 'satellite' && <><br />Bảng ước lượng theo công thức (không phải bảng chính thức của site) — dán bảng thật nếu có.</>}
          </p>
        )}

        <label className="field">Giai đoạn
          <select value={s.stage} onChange={(e) => set({ stage: e.target.value as Stage })}>
            {STAGES.map((t) => <option key={t} value={t}>{STAGE_LABELS[t]}</option>)}
          </select>
        </label>
        <label className="field">Stack từng ghế (bb, tuỳ chọn — ví dụ bàn cuối)
          <input type="text" value={stacksText} placeholder="vd: 25, 40, 12.5, 60" onChange={(e) => applyStacks(e.target.value)} />
        </label>

        <div className="field-row">
          <label className="field">Open size (bb)
            <input type="number" min={2} max={5} step={0.1} value={s.open.openBb}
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
          <button className="link" onClick={() => { setS(defaultSettings()); setFieldCustom(false); setPaste(''); setPasteMsg(null); setStacksText(''); setStacksError(''); }}>Mặc định (GG · 8-max · PKO)</button>
        </div>
      </aside>
    </div>
  );
}
