// Main navigation (UX-3): the five sections (header on a wide screen, bar at the bottom on a phone) and the views of the
// open section under the header.
import type { ReactNode } from 'react';
import { entryOf, go, Place, placeStore, SectionId, SECTIONS, sectionOf } from './places';

const ICONS: Record<SectionId, ReactNode> = {
  today: <><path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" /><path d="m9 15 2 2 4-4" /></>,
  drill: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4" /><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" /></>,
  play: <><path d="M9 3.5h10.5v15H9z" /><path d="M9 6 4.5 7.5 8 20.5l5-1.5" /><path d="M14.2 8.5 17 12l-2.8 3.5L11.5 12z" /></>,
  lookup: <path d="M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16" />,
  hands: <><path d="M11 20H5V3.5h12V9" /><path d="M8 7.5h6M8 11h3" /><circle cx="15.5" cy="15" r="3.8" /><path d="m18.3 17.8 3.2 3.2" /></>,
};

export function MainNav() {
  const { place } = placeStore.use();
  const current = sectionOf(place);
  return (
    <nav className="main-nav" aria-label="Mục chính">
      {SECTIONS.map((s) => (
        <button key={s.id} className={s === current ? 'active' : ''} aria-current={s === current ? 'page' : undefined} onClick={() => go(s === current ? place : entryOf(s))}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{ICONS[s.id]}</svg>
          {s.label}
        </button>
      ))}
    </nav>
  );
}

/** The views of the open section; nothing for a section with one view. `preload` starts loading a view's code. */
export function SectionNav({ preload }: { preload: (p: Place) => void }) {
  const { place } = placeStore.use();
  const { label, views } = sectionOf(place);
  if (views.length < 2) return null;
  return (
    <nav className="section-nav" aria-label={`Trong mục ${label}`}>
      {views.map(([v, l]) => (
        <button key={v} className={v === place ? 'active' : ''} aria-current={v === place ? 'page' : undefined}
          onMouseEnter={() => preload(v)} onFocus={() => preload(v)} onClick={() => go(v)}>{l}</button>
      ))}
    </nav>
  );
}
