// B-66 term definition popover (Glossary chunk; docs/specs/B-66.md §3): portalled to <body>, fixed below the trigger
// (flipped above without room, clamped 12px from the viewport edges); focus moves into it. Esc / Đóng close it and
// return focus to the trigger; a pointerdown outside, Tab out of it, a resize or a page scroll close it.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { glossaryEntry } from '../lib/glossary';
import { openGlossary } from './beginner';
import { closeTerm, OpenTerm, POP_ID } from './Term';

const GAP = 6, EDGE = 12;

export function Popover({ o }: { o: OpenTerm }) {
  const ref = useRef<HTMLDivElement>(null);
  const entry = glossaryEntry(o.id);
  useLayoutEffect(() => {
    const el = ref.current!;
    const r = o.trigger.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight, vw = document.documentElement.clientWidth, vh = innerHeight;
    let top = r.bottom + GAP;
    if (top + h > vh - EDGE) top = r.top - GAP - h >= EDGE ? r.top - GAP - h : Math.max(EDGE, vh - EDGE - h);
    el.style.left = `${Math.max(EDGE, Math.min(r.left, vw - EDGE - w))}px`;
    el.style.top = `${top}px`;
  }, [o]);
  useEffect(() => {
    const el = ref.current!;
    el.focus({ preventScroll: true });
    // Native listener: Esc closes, and no key reaches the window (drill shortcuts S / C / F / Space).
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); closeTerm(true); }
    };
    const onDown = (e: PointerEvent) => { const t = e.target as Node; if (!el.contains(t) && !o.trigger.contains(t)) closeTerm(); };
    // Focus going back to the trigger (a click on it toggles the popover) is not a Tab out.
    const onFocusOut = (e: FocusEvent) => { const t = e.relatedTarget as Node | null; if (t && !el.contains(t) && !o.trigger.contains(t)) closeTerm(); };
    const onMove = () => closeTerm();
    el.addEventListener('keydown', onKey);
    el.addEventListener('focusout', onFocusOut);
    document.addEventListener('pointerdown', onDown);
    addEventListener('resize', onMove);
    addEventListener('scroll', onMove);
    return () => {
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerdown', onDown);
      removeEventListener('resize', onMove);
      removeEventListener('scroll', onMove);
    };
  }, [o]);
  return createPortal(
    <div ref={ref} id={POP_ID} className="term-pop panel" role="dialog" aria-modal="false" aria-labelledby="term-pop-t" tabIndex={-1}>
      <b id="term-pop-t">{entry.term}</b>
      <p>{entry.def}</p>
      <div className="row">
        <button type="button" className="link" onClick={() => { closeTerm(); openGlossary(o.id, o.trigger); }}>Xem trong Thuật ngữ</button>
        <button type="button" onClick={() => closeTerm(true)}>Đóng</button>
      </div>
    </div>,
    document.body,
  );
}
