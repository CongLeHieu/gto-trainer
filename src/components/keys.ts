// Keyboard shortcut helpers shared by the trainer modes.

/** Text-entry targets get every key: no shortcuts there. */
export const TEXT_ENTRY = 'textarea,select,[contenteditable]:not([contenteditable=false]),'
  + 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=range])';
/** Focused controls (checkbox, button, link…) and disclosures keep native Space/Enter activation; letter shortcuts still work there. */
export const CONTROL = 'input,button,a,[role=button],summary';

/** The key event target is a control or disclosure with its own Space / Enter (no scroll block, no shortcut). */
export const isNative = (target: EventTarget | null): boolean => !!(target as Element | null)?.closest?.(CONTROL);

/** A trainer may move focus (new hand, answer) unless the user is typing in a field or inside a modal dialog. */
export const mayTakeFocus = (active: Element | null): boolean => !active?.closest(`${TEXT_ENTRY},[aria-modal="true"]`);
