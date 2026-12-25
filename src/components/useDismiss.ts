import { RefObject, useEffect, useRef } from 'react';

/**
 * Light dismiss of a header popup (sign-in popover, save status toast) while `active`: Esc, a pointerdown outside `ref`,
 * focus moving (Tab) to a control outside it, or `timeoutMs`. onClose gets the triggering event (none for the timeout)
 * and runs at most once per activation, so a click outside that also moves focus closes it once.
 */
export function useDismiss(
  ref: RefObject<HTMLElement | null>, onClose: (e?: Event) => void, { active, timeoutMs }: { active: boolean; timeoutMs?: number },
) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    let done = false;
    const close = (e?: Event) => { if (!done) { done = true; cb.current(e); } };
    const outside = (t: EventTarget | null) => !el.contains(t as Node);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(e); };
    const onDown = (e: PointerEvent) => { if (outside(e.target)) close(e); };
    // relatedTarget is null for a click on a non-focusable area (onDown) and for a window switch (kept open).
    const onFocusOut = (e: FocusEvent) => { if (e.relatedTarget && outside(e.relatedTarget)) close(e); };
    const t = timeoutMs ? setTimeout(close, timeoutMs) : undefined;
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    el.addEventListener('focusout', onFocusOut);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      el.removeEventListener('focusout', onFocusOut);
    };
  }, [ref, active, timeoutMs]);
}
