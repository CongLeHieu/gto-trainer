// Where the player is in the app (UX-3): five sections in the main navigation, each with its views. In the first-load
// bundle: no views are imported here. The place is kept in the history entry (never in the URL, whose hash belongs to the
// sign-in and drill links), so the browser's Back button works and a reload stays where it was; a new visit starts at "Hôm nay".
import { useEffect, useRef } from 'react';
import type { IntroTab } from '../lib/beginner';
import { authLoadState } from '../lib/db';
import { isObject } from '../lib/num';
import { browserStore } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

export const SECTIONS = [
  { id: 'today', label: 'Hôm nay', views: [['plan', 'Kế hoạch luyện']] },
  { id: 'drill', label: 'Luyện tập', views: [['pushfold', 'Push/fold ≤ 20bb'], ['preflop', 'Preflop 15–60bb'], ['overcall', 'Gặp shove và call']] },
  { id: 'play', label: 'Chơi', views: [['bot', 'Đấu bot'], ['mini', 'Giải tay đôi'], ['run', 'Chơi cả giải']] },
  { id: 'lookup', label: 'Tra cứu', views: [['study', 'Lời giải'], ['postflop', 'Sau flop'], ['nash', 'Bảng push/fold'], ['ranges', 'Range'], ['equity', 'Equity'], ['icm', 'ICM']] },
  { id: 'hands', label: 'Soi hand', views: [['hands', 'Hand đã chơi']] },
] as const;
export type Section = (typeof SECTIONS)[number];
export type SectionId = Section['id'];
export type Place = Section['views'][number][0];

/** Beginner intro shown above a view (the views of "Chơi" and the preflop drill bring their own). */
export const INTRO_OF: Partial<Record<Place, IntroTab>> = { pushfold: 'trainer', study: 'study', nash: 'pushfold', ranges: 'ranges', equity: 'equity', icm: 'icm' };

const has = (s: Section, p: unknown) => s.views.some(([v]) => v === p);
export const sectionOf = (p: Place): Section => SECTIONS.find((s) => has(s, p))!;
const isPlace = (p: unknown): p is Place => SECTIONS.some((s) => has(s, p));

type Last = Partial<Record<SectionId, Place>>;
/** The stored last view of each section (untrusted JSON): entries that are not a view of their section are dropped. */
export function parseLast(raw: string | null): Last {
  let x: unknown;
  try { x = JSON.parse(raw ?? 'null'); } catch { return {}; }
  return isObject(x) ? Object.fromEntries(SECTIONS.filter((s) => has(s, x[s.id])).map((s) => [s.id, x[s.id] as Place])) : {};
}

const LAST_KEY = 'gto.places';
let last: Last = parseLast(browserStore.getItem(LAST_KEY));
/** The view a section opens on: the one used last, else its first. */
export const entryOf = (s: Section): Place => last[s.id] ?? s.views[0][0];

const inBrowser = typeof window !== 'undefined';
/**
 * What the app keeps in a history entry. `i`: its place in the line of entries, so a step is known to be Back or Forward.
 * `overlay`: the entry was made for a panel over the view (settings, glossary); closed with its own button, the panel
 * leaves the entry behind, and Back passes over it.
 */
interface Entry { place: Place; i: number; overlay?: true }
const placeIn = (state: unknown): Place | null => (isObject(state) && isPlace(state.place) ? state.place : null);
/** An entry read back from the browser (untrusted), null when it is not one of ours. */
export function entryIn(state: unknown): Entry | null {
  const place = placeIn(state);
  if (!place || !isObject(state)) return null;
  return { place, i: Number.isInteger(state.i) ? (state.i as number) : 0, ...(state.overlay === true ? { overlay: true } : {}) };
}

/** What a step from entry `from` to `to` does: close the open panel, pass over the entry a closed panel left, or show the view. */
export function stepOf(from: Entry, to: Entry, open: boolean): 'close' | 'pass' | 'show' {
  if (open) return 'close';
  return from.overlay && to.i === from.i - 1 ? 'pass' : 'show'; // a jump of several entries (the browser's history menu) lands where it was sent
}

let at: Entry = (inBrowser && entryIn(history.state)) || { place: 'plan', i: 0 };
export const placeStore = moduleStore({ place: at.place });

function write(how: 'pushState' | 'replaceState', e: Entry) {
  at = e;
  history[how](e, '');
}

function show(place: Place) {
  last = { ...last, [sectionOf(place).id]: place };
  browserStore.setItem(LAST_KEY, JSON.stringify(last));
  placeStore.set({ place });
}

// Where each entry was scrolled to, for Back, Forward and a reload. Not left to the browser: it restores before the view
// has its full height.
const SCROLL_KEY = 'gto.scroll';
let scrolls: Record<number, number> = {};
let stopScroll = () => {};
/** Scrolls to `y` as soon as the page is long enough (views load and compute late); the player's own input ends the wait. */
function scrollBack(y: number) {
  stopScroll();
  if (!y) { scrollTo(0, 0); return; }
  const grown = new ResizeObserver(() => { scrollTo(0, y); if (scrollY >= y - 1) stopScroll(); });
  const timer = setTimeout(() => stopScroll(), 3000);
  const input = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  stopScroll = () => {
    stopScroll = () => {};
    grown.disconnect();
    clearTimeout(timer);
    for (const t of input) removeEventListener(t, stopScroll, true);
  };
  const stop = stopScroll;
  for (const t of input) addEventListener(t, stop, { capture: true, passive: true, once: true });
  grown.observe(document.body);
}

/** Opens a view, from its top. `replace`: in the history entry of the page's current view (the address already made a new one). */
export function go(place: Place, replace = false) {
  stopScroll();
  if (place === placeStore.get().place) { scrollTo(0, 0); return; }
  // The entry a closed panel left is used up instead of adding another one: Back goes to the one under it.
  scrolls[at.overlay ? at.i - 1 : at.i] = scrollY;
  if (replace || at.overlay) write('replaceState', { place, i: at.i });
  else write('pushState', { place, i: at.i + 1 });
  show(place);
  scrollTo(0, 0);
}

/** The panels open over the view, the last one on top (the glossary can be opened from the settings). */
const panels: (() => void)[] = [];
function overlayEntry() {
  if (at.overlay) return;
  scrolls[at.i] = scrollY;
  write('pushState', { place: at.place, i: at.i + 1, overlay: true });
}
/** For a panel over the whole view (settings, glossary): while it is mounted, Back closes it instead of leaving the view. */
export function useBackCloses(close: () => void) {
  const f = useRef(close);
  f.current = close;
  useEffect(() => {
    overlayEntry();
    const mine = () => f.current();
    panels.push(mine);
    return () => {
      panels.splice(panels.indexOf(mine), 1);
      if (panels.length) overlayEntry(); // the panel under it takes the next Back
    };
  }, []);
}

if (inBrowser) {
  const known = !!placeIn(history.state);
  write('replaceState', at);
  history.scrollRestoration = 'manual';
  if (known) {
    try {
      const x: unknown = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? 'null');
      if (isObject(x)) scrolls = Object.fromEntries(Object.entries(x).filter(([, y]) => typeof y === 'number' && y > 0)) as Record<number, number>;
    } catch { /* storage off or not ours: from the top */ }
    scrollBack(scrolls[at.i] ?? 0);
  }
  addEventListener('pagehide', () => {
    scrolls[at.i] = scrollY;
    try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify(scrolls)); } catch { /* a reload starts from the top */ }
  });
  addEventListener('popstate', (e: PopStateEvent) => {
    const to = entryIn(e.state);
    if (to) {
      const from = at, step = stepOf(from, to, panels.length > 0);
      if (step !== 'close') scrolls[from.i] = scrollY;
      at = to;
      if (step === 'pass') { history.back(); return; }
      if (step === 'close') panels[panels.length - 1]();
      if (to.place !== placeStore.get().place) show(to.place);
      if (step === 'show') scrollBack(scrolls[to.i] ?? 0);
    // An entry without a place is a hash change (sign-in or drill link): the view stays, and the entry is now its own.
    } else write('replaceState', { place: placeStore.get().place, i: at.i + 1 });
    // Back to the entry of a used sign-in link: its token does not stay in the address bar. Not before
    // the account module has read it (still loading, or failed and waiting for "Thử lại").
    if (authLoadState.get().startup === 'idle' && location.hash.includes('access_token=')) history.replaceState(history.state, '', location.pathname + location.search);
  });
}

/** The lowest visible line of the page: the top of the navigation bar on a phone, else the bottom of the window. */
export function visibleBottom(): number {
  const nav = document.querySelector('.main-nav');
  return nav && getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : innerHeight;
}
