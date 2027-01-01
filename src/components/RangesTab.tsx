import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { RangeGrid } from './RangeGrid';
import { emptyRange, parseRange, rangePercent, compactRange } from '../lib/hands';
import { deleteRange, listRanges, saveRange, SavedRange } from '../lib/db';
import { moduleStore } from './moduleStore';
import { LazySlot } from './ErrorBoundary';
import { lazyRetry } from './lazyRetry';

/** The form of "Nạp range giải đấu" (B-81): its own chunk (it loads the preflop / Nash chart code). */
const RangeImport = lazyRetry(() => import('./RangeImport').then((m) => ({ default: m.RangeImport })));

export type ImportSource = 'preflop' | 'nash';
const IMPORT_SOURCES: [ImportSource, string][] = [['preflop', 'Nạp từ Preflop 15–60bb'], ['nash', 'Nạp từ Nash chart']];
/** Which import form is open (null = none); kept across tab switches. */
export const importSource = moduleStore({ source: null as ImportSource | null });

export const emptyWork = () => ({ range: emptyRange(), brush: 1, text: '', name: '' });

/**
 * The range being edited, kept outside the component: switching tabs unmounts RangesTab, and a signed-out user has no
 * other way to keep a painted range (B-82). `owner` is the account the work belongs to (null = signed out): signing in
 * keeps it (so it can be saved), signing out or switching to another account clears it.
 */
export const rangesWork = moduleStore({ ...emptyWork(), owner: null as string | null });

/** Hand the work in progress to account `uid` (null = signed out): kept when signed out before, cleared otherwise. */
export function claimRangesWork(uid: string | null) {
  const { owner } = rangesWork.get();
  if (owner !== uid) rangesWork.set(owner === null ? { owner: uid } : { ...emptyWork(), owner: uid });
}

export function RangesTab({ user }: { user: User | null }) {
  const uid = user?.id ?? null;
  const stored = rangesWork.use();
  // Another account's work is never shown, not even for the frame before the effect below clears it.
  const { range, brush, text, name } = stored.owner === null || stored.owner === uid ? stored : emptyWork();
  const setRange = (range: number[]) => rangesWork.set({ range });
  const { source } = importSource.use();
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<SavedRange[] | null>(null); // null until the list has loaded

  const refresh = () => user && listRanges().then(setSaved).catch((e) => setErr(e.message));
  // (Re)load the account's list; another account (or none) never shows the previous account's list meanwhile.
  useEffect(() => {
    claimRangesWork(uid);
    setSaved(null);
    refresh();
  }, [uid]);

  return (
    <div className="two-col">
      <div>
        <h2 className="view-title">Vẽ và lưu range</h2>
        <RangeGrid range={range} label="Range đang sửa" onPaint={(i) => { const cur = rangesWork.get().range; if (cur[i] === brush) return; const n = [...cur]; n[i] = brush; setRange(n); }} />
        <p className="muted small">{rangePercent(range).toFixed(1)}% combos · <span className="hint-touch">chạm vào ô để tô với tần suất của cọ.</span><span className="hint-fine">kéo chuột để tô với tần suất của cọ. Bàn phím: mũi tên để di chuyển, Enter hoặc Space để tô, giữ Shift + mũi tên để tô liền.</span></p>
        <p className="muted small">Muốn có sẵn range giải đấu: dùng “Nạp range giải đấu”.</p>
      </div>
      <div className="panel">
        <h3>Nạp range giải đấu</h3>
        <div className="row" role="group" aria-label="Nạp range giải đấu">
          {IMPORT_SOURCES.map(([s, l]) => (
            <button key={s} className={source === s ? 'active' : ''} aria-pressed={source === s} aria-controls="ri-form"
              onMouseEnter={RangeImport.preload} onFocus={RangeImport.preload} onClick={() => importSource.set({ source: source === s ? null : s })}>{l}</button>
          ))}
        </div>
        <div id="ri-form">
          {source && <LazySlot fallback={<p className="muted small" role="status">Đang tải…</p>}><RangeImport source={source} /></LazySlot>}
        </div>
        <h3>Cọ tô</h3>
        <div className="row" role="group" aria-label="Tần suất của cọ">
          {[1, 0.75, 0.5, 0.25, 0].map((b) => (
            <button key={b} className={b === brush ? 'active' : ''} aria-pressed={b === brush} onClick={() => rangesWork.set({ brush: b })}>{b * 100}%</button>
          ))}
        </div>
        <h3>Range dạng text</h3>
        <textarea rows={5} value={text} placeholder="22+, A2s+, KTs+, AJo+, A5o:0.5" onChange={(e) => rangesWork.set({ text: e.target.value })} />
        <div className="row">
          <button onClick={() => { try { setRange(parseRange(text)); setErr(''); } catch (e) { setErr((e as Error).message); } }}>Text → lưới</button>
          <button onClick={() => rangesWork.set({ text: compactRange(range) })}>Lưới → text</button>
          <button onClick={() => setRange(emptyRange())}>Xoá lưới</button>
        </div>
        {err && <p className="error">{err}</p>}
        <h3>Range đã lưu</h3>
        {!user ? <p className="muted small">Đăng nhập để lưu range vào tài khoản.</p> : (
          <>
            <div className="row">
              <input placeholder="Tên range" maxLength={100} value={name} onChange={(e) => rangesWork.set({ name: e.target.value })} />
              <button disabled={!name} title={name ? undefined : 'Nhập tên range để lưu'} onClick={() => saveRange(name, range).then(() => { rangesWork.set({ name: '' }); refresh(); }).catch((e) => setErr(e.message))}>Lưu</button>
            </div>
            {saved?.length === 0 && <p className="muted small">Chưa có range đã lưu</p>}
            <ul className="list">
              {saved?.map((s) => (
                <li key={s.id}>
                  <button className="link" onClick={() => setRange(s.data)}>{s.name}</button>
                  <span className="muted small"> {rangePercent(s.data).toFixed(1)}%</span>
                  <button className="link danger" onClick={() => deleteRange(s.id).then(refresh).catch((e) => setErr(e.message))}>xoá</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
