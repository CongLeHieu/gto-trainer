// Number / date formats and colours shared by the UI tabs. Only imports the dependency-free lib/format: every tab can load it for free.

export { BF_LOCKED, fmtBb, fmtBf, fmtSecs, pct } from '../lib/format';

/** Diverging colour scale: UP = green (more / better), DOWN = red (less / worse), as "r,g,b" for rgba(). */
export const UP = '63,182,139';
export const DOWN = '229,72,77';
/** rgba() colour of the diverging scale: green when `up`, else red, with this alpha (number or preformatted string). */
export const diverging = (up: boolean, alpha: number | string): string => `rgba(${up ? UP : DOWN},${alpha})`;

/** Local date and time of an ISO timestamp (the raw string when it does not parse). */
export const dateText = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
};
