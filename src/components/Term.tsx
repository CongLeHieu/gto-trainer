// B-66 jargon term (docs/specs/B-66.md §3): plain text when beginner mode is off; when on, a text-styled button that
// opens a definition popover (click / tap / Enter / Space, never hover). One popover at a time, rendered once by App
// (TermPopover). The popover frame (placement, focus, closing) is here; its content and the definitions are in the lazy
// Glossary chunk, and until it is loaded (it is prefetched on idle) the frame shows "Đang tải…" or a retry.
import { ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GlossaryId } from '../lib/glossary';
import { loadGlossary, OpenTerm, termStore, useBeginner } from './beginner';

export const POP_ID = 'term-pop';
const GAP = 6, EDGE = 12;

/** Closes the popover; `focusBack` returns focus to its trigger (Esc / Đóng / focus lost). */
export function closeTerm(focusBack = false) {
  const o = termStore.get().open;
  if (!o) return;
  termStore.set({ open: null });
  if (focusBack && o.trigger.isConnected) o.trigger.focus();
}

export function Term({ id, children }: { id: GlossaryId; children: ReactNode }) {
  const { on } = useBeginner();
  const key = useId();
  const open = termStore.use().open?.key === key;
  // Unmounted (tab switch) or beginner mode turned off while open: the popover goes too.
  useEffect(() => () => { if (termStore.get().open?.key === key) closeTerm(); }, [key, on]);
  if (!on) return <>{children}</>;
  return (
    <button type="button" className="term" aria-expanded={open} aria-controls={open ? POP_ID : undefined}
      onClick={(e) => {
        if (open) return closeTerm();
        const t = e.currentTarget;
        termStore.set({ open: { key, id, trigger: t, label: t.textContent ?? '' } });
      }}>
      {children}
    </button>
  );
}

type Chunk = Awaited<ReturnType<typeof loadGlossary>>;

/** The open term's popover: the content from the Glossary chunk, or "Đang tải…" / a retry until it is loaded. */
export function TermPopover() {
  const o = termStore.use().open;
  const [chunk, setChunk] = useState<Chunk | 'error' | null>(null);
  useEffect(() => {
    if (!o || (chunk && chunk !== 'error')) return;
    let live = true;
    loadGlossary().then((m) => { if (live) setChunk(m); }, () => { if (live) setChunk('error'); });
    return () => { live = false; };
  }, [o, chunk]);
  return o && <Frame o={o} chunk={chunk} retry={() => setChunk(null)} />;
}

/**
 * Portalled to <body>, fixed below the trigger (flipped above without room, clamped 12px from the viewport edges); focus
 * moves into it. Esc / Đóng close it and return focus to the trigger; Tab past its last control closes it and moves on
 * after the trigger (Shift+Tab: back to the trigger); focus lost to nowhere returns to the trigger; a pointerdown
 * outside, focus moving elsewhere, a resize or any scroll (also of a table) close it.
 */
function Frame({ o, chunk, retry }: { o: OpenTerm; chunk: Chunk | 'error' | null; retry: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const ready = chunk && chunk !== 'error' ? chunk : null;
  useLayoutEffect(() => {
    const el = ref.current!;
    const r = o.trigger.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight, vw = document.documentElement.clientWidth, vh = innerHeight;
    let top = r.bottom + GAP;
    if (top + h > vh - EDGE) top = r.top - GAP - h >= EDGE ? r.top - GAP - h : Math.max(EDGE, vh - EDGE - h);
    el.style.left = `${Math.max(EDGE, Math.min(r.left, vw - EDGE - w))}px`;
    el.style.top = `${top}px`;
    // Opened, or its content replaced (a retry button that had focus is gone): focus stays in the popover.
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [o, chunk]);
  useEffect(() => {
    const el = ref.current!;
    let ptr = false;
    // Native listeners: Esc closes, and no key reaches the window from the popover (drill shortcuts S / C / F / Space).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeTerm(true); }
      if (!el.contains(e.target as Node)) return;
      e.stopPropagation();
      if (e.key === ' ' && e.target === el) e.preventDefault(); // no page scroll (which would close it)
      if (e.key !== 'Tab') return;
      const b = el.querySelectorAll('button');
      if (e.shiftKey ? e.target !== el && e.target !== b[0] : b.length > 0 && e.target !== b[b.length - 1]) return;
      // Focus goes to the trigger first: the browser's own Tab then moves on from there (the popover is portalled to
      // the end of <body>); Shift+Tab stays on the trigger.
      if (e.shiftKey) e.preventDefault();
      closeTerm(true);
    };
    const onDown = (e: PointerEvent) => {
      ptr = true;
      setTimeout(() => { ptr = false; });
      const t = e.target as Node;
      if (!el.contains(t) && !o.trigger.contains(t)) closeTerm();
    };
    // Focus going back to the trigger (a click on it toggles the popover) is not a Tab out. Focus to nowhere (not by a
    // pointer, and not the window losing focus: the active element stays) goes back to the trigger.
    const onFocusOut = (e: FocusEvent) => {
      const t = e.relatedTarget as Node | null;
      if (t) { if (!el.contains(t) && !o.trigger.contains(t)) closeTerm(); return; }
      const byPtr = ptr;
      setTimeout(() => { if (!byPtr && termStore.get().open === o && !el.contains(document.activeElement)) closeTerm(true); });
    };
    const onMove = () => closeTerm();
    const scroll = { capture: true, passive: true };
    el.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onKey);
    el.addEventListener('focusout', onFocusOut);
    document.addEventListener('pointerdown', onDown);
    addEventListener('resize', onMove);
    document.addEventListener('scroll', onMove, scroll);
    return () => {
      el.removeEventListener('keydown', onKey);
      document.removeEventListener('keydown', onKey);
      el.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerdown', onDown);
      removeEventListener('resize', onMove);
      document.removeEventListener('scroll', onMove, scroll);
    };
  }, [o]);
  return createPortal(
    <div ref={ref} id={POP_ID} className="term-pop panel" role="dialog" aria-modal="false" tabIndex={-1}
      {...(ready ? { 'aria-labelledby': 'term-pop-t' } : { 'aria-label': o.label })}>
      {ready ? <ready.PopoverBody o={o} />
        : chunk ? <><button type="button" className="link" onClick={retry}>Không tải được — thử lại</button>{' '}
          <button type="button" onClick={() => closeTerm(true)}>Đóng</button></>
        : <span className="muted">Đang tải…</span>}
    </div>,
    document.body,
  );
}
