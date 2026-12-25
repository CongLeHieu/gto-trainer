// Where the player is in the app (UX-3): five sections in the main navigation, each with its views. In the first-load
// bundle: no views are imported here. The place is kept in the history entry (never in the URL, whose hash belongs to the
// sign-in and drill links), so the browser's Back button works and a reload stays where it was; a new visit starts at "Hôm nay".
import type { IntroTab } from '../lib/beginner';
import { authLoadState } from '../lib/db';
import { isObject } from '../lib/num';
import { browserStore } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

export const SECTIONS = [
  { id: 'today', label: 'Hôm nay', views: [['plan', 'Kế hoạch luyện']] },
  { id: 'drill', label: 'Luyện tập', views: [['pushfold', 'Push/fold ≤ 20bb'], ['preflop', 'Preflop 15–60bb']] },
  { id: 'play', label: 'Chơi', views: [['bot', 'Đấu bot'], ['mini', 'Giải tay đôi'], ['run', 'Chơi cả giải']] },
  { id: 'lookup', label: 'Tra cứu', views: [['study', 'Lời giải'], ['nash', 'Bảng push/fold'], ['ranges', 'Range'], ['equity', 'Equity'], ['icm', 'ICM']] },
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
const placeIn = (state: unknown): Place | null => (isObject(state) && isPlace(state.place) ? state.place : null);
const withPlace = (place: Place) => ({ ...(isObject(history.state) ? history.state : {}), place });

export const placeStore = moduleStore({ place: ((inBrowser && placeIn(history.state)) || 'plan') as Place });

function show(place: Place) {
  last = { ...last, [sectionOf(place).id]: place };
  browserStore.setItem(LAST_KEY, JSON.stringify(last));
  placeStore.set({ place });
}

/** Opens a view, from its top. `replace`: in the history entry of the page's current view (the address already made a new one). */
export function go(place: Place, replace = false) {
  if (place === placeStore.get().place) { scrollTo(0, 0); return; }
  history[replace ? 'replaceState' : 'pushState'](withPlace(place), '');
  show(place);
  scrollTo(0, 0);
}

if (inBrowser) {
  history.replaceState(withPlace(placeStore.get().place), '');
  addEventListener('popstate', (e: PopStateEvent) => {
    const p = placeIn(e.state);
    // An entry without a place is a hash change (sign-in or drill link): the view stays, and the entry is now its own.
    if (p) show(p); else history.replaceState(withPlace(placeStore.get().place), '');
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
