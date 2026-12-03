// Keyboard shortcut helpers shared by the trainer modes.

/** Text-entry targets get every key: no shortcuts there. */
export const TEXT_ENTRY = 'textarea,select,[contenteditable]:not([contenteditable=false]),'
  + 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=range])';
/** Focused controls (checkbox, button, link…) keep native Space/Enter activation; letter shortcuts still work there. */
export const CONTROL = 'input,button,a,[role=button]';
