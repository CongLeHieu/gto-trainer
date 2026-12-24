import { Suspense, useEffect, useRef, useState } from 'react';
import { AuthBox, useUser } from './components/Auth';
import { RangesTab } from './components/RangesTab';
import { EquityTab } from './components/EquityTab';
import { TrainerTab } from './components/TrainerTab';
import { TournamentSettingsButton, TournamentSettingsProvider } from './components/TournamentSettings';
import { ErrorBoundary } from './components/ErrorBoundary';
import { lazyRetry } from './components/lazyRetry';
import { useBeginnerSync } from './components/beginner';
import { GlossaryButton, TabIntro } from './components/TabIntro';
import { TermPopover } from './components/Term';
import type { IntroTab } from './lib/beginner';
import { onSharedDrill } from './components/sharedDrill';
import { onStudySpot } from './components/studyLink';
import { BrandLogo } from './components/BrandLogo';

// Tabs that are not needed on first load are separate chunks (a failed load is retried by "Thử lại").
const IcmTab = lazyRetry(() => import('./components/IcmTab').then((m) => ({ default: m.IcmTab })));
const StudyTab = lazyRetry(() => import('./components/StudyTab').then((m) => ({ default: m.StudyTab })));
const SolverTab = lazyRetry(() => import('./components/SolverTab').then((m) => ({ default: m.SolverTab })));
const HandsTab = lazyRetry(() => import('./components/HandsTab').then((m) => ({ default: m.HandsTab })));

const TABS = ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM', 'Hands'] as const;
type Tab = (typeof TABS)[number];

/**
 * The tab strip (B-70; one scrollable line on narrow screens): keeps the active tab inside it, clear of the right-edge
 * fade (CSS --nav-fade), by scrolling the strip only, never the page.
 */
function useTabStrip(tab: Tab) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const b = nav?.querySelector('[aria-current="page"]');
    if (!nav || !b) return;
    const fade = parseFloat(getComputedStyle(nav).getPropertyValue('--nav-fade')) || 0;
    const n = nav.getBoundingClientRect(), r = b.getBoundingClientRect();
    if (r.left < n.left) nav.scrollLeft += r.left - n.left;
    else if (r.right > n.right - fade) nav.scrollLeft += r.right - n.right + fade;
  }, [tab]);
  return ref;
}

export default function App() {
  const [tab, setTab] = useState<Tab>('Trainer');
  const user = useUser();
  const navRef = useTabStrip(tab);
  useBeginnerSync(user);
  // A drill link opened in this tab (T-9) shows in the Trainer.
  useEffect(() => onSharedDrill(() => setTab('Trainer')), []);
  // "Xem trong Study" of a drill hand (B-45b).
  useEffect(() => onStudySpot(() => setTab('Study')), []);
  return (
    <ErrorBoundary>
      <TournamentSettingsProvider user={user}>
        <div className="app">
          {/* Skip link (UX-1 B-54): first focusable element; focuses <main id="main" tabIndex={-1}> without touching the URL hash (auth tokens). */}
          <a className="skip-link sr-only" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Bỏ qua tới nội dung</a>
          <header>
            <h1 className="brand"><BrandLogo />Nước Chuẩn</h1>
            <nav aria-label="Mục chính" ref={navRef}>
              {TABS.map((t) => (
                <button key={t} className={t === tab ? 'active' : ''} aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}>{t}</button>
              ))}
            </nav>
            <div className="hdr-tools">
              <GlossaryButton />
              <TournamentSettingsButton />
              <AuthBox user={user} />
            </div>
          </header>
          <main id="main" tabIndex={-1}>
            {tab !== 'Hands' && tab !== 'Trainer' && <TabIntro tab={tab.toLowerCase().replace('/', '') as IntroTab} />}
            <ErrorBoundary key={tab}>
              {tab === 'Trainer' && <TrainerTab user={user} />}
              {tab === 'Study' && <Suspense fallback={<p className="muted">Đang tải…</p>}><StudyTab /></Suspense>}
              {tab === 'Ranges' && <RangesTab user={user} />}
              {tab === 'Equity' && <EquityTab />}
              {tab === 'Push/Fold' && <Suspense fallback={<p className="muted">Đang tải…</p>}><SolverTab /></Suspense>}
              {tab === 'ICM' && <Suspense fallback={<p className="muted">Đang tải…</p>}><IcmTab /></Suspense>}
              {tab === 'Hands' && <Suspense fallback={<p className="muted">Đang tải…</p>}><HandsTab /></Suspense>}
            </ErrorBoundary>
          </main>
          <TermPopover />
        </div>
      </TournamentSettingsProvider>
    </ErrorBoundary>
  );
}
