// B-66 jargon term (docs/specs/B-66.md §3): plain text when beginner mode is off; when on, a text-styled button that
// opens a definition popover (click / tap / Enter / Space, never hover). One popover at a time, rendered once by App
// (TermPopover). The popover itself and the definitions are in the lazy Glossary chunk; until it is loaded (it is
// prefetched on idle) a small shell shows "Đang tải…" or a retry.
import { ReactNode, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GlossaryId } from '../lib/glossary';
import { loadGlossary, useBeginner } from './beginner';
import { moduleStore } from './moduleStore';

export interface OpenTerm { key: string; id: GlossaryId; trigger: HTMLElement; label: string }
const current = moduleStore<{ open: OpenTerm | null }>({ open: null });
export const POP_ID = 'term-pop';

/** Closes the popover; `focusBack` returns focus to its trigger (Esc / Đóng). */
export function closeTerm(focusBack = false) {
  const o = current.get().open;
  if (!o) return;
  current.set({ open: null });
  if (focusBack && o.trigger.isConnected) o.trigger.focus();
}

export function Term({ id, children }: { id: GlossaryId; children: ReactNode }) {
  const { on } = useBeginner();
  const key = useId();
  const open = current.use().open?.key === key;
  // Unmounted (tab switch) or beginner mode turned off while open: the popover goes too.
  useEffect(() => () => { if (current.get().open?.key === key) closeTerm(); }, [key, on]);
  if (!on) return <>{children}</>;
  return (
    <button type="button" className="term" aria-expanded={open} aria-controls={open ? POP_ID : undefined}
      onClick={(e) => {
        if (open) return closeTerm();
        const t = e.currentTarget;
        current.set({ open: { key, id, trigger: t, label: t.textContent ?? '' } });
      }}>
      {children}
    </button>
  );
}

type Chunk = Awaited<ReturnType<typeof loadGlossary>>;

/** The open term's popover (from the Glossary chunk), or the loading / retry shell below the trigger. */
export function TermPopover() {
  const o = current.use().open;
  const [chunk, setChunk] = useState<Chunk | 'error' | null>(null);
  useEffect(() => {
    if (!o || (chunk && chunk !== 'error')) return;
    let live = true;
    loadGlossary().then((m) => { if (live) setChunk(m); }, () => { if (live) setChunk('error'); });
    return () => { live = false; };
  }, [o, chunk]);
  if (!o) return null;
  if (chunk && chunk !== 'error') return <chunk.Popover o={o} />;
  const r = o.trigger.getBoundingClientRect();
  return createPortal(
    <div id={POP_ID} className="term-pop panel" role="dialog" aria-modal="false" aria-label={o.label}
      style={{ left: Math.max(12, Math.min(r.left, document.documentElement.clientWidth - 332)), top: r.bottom + 6 }}>
      {chunk ? <><button type="button" className="link" onClick={() => setChunk(null)}>Không tải được — thử lại</button>{' '}
        <button type="button" onClick={() => closeTerm(true)}>Đóng</button></> : <span className="muted">Đang tải…</span>}
    </div>,
    document.body,
  );
}
