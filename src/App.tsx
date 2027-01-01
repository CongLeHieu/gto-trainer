import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { User } from '@supabase/supabase-js';
import { AuthBox, useUser } from './components/Auth';
import { TournamentSettingsButton, TournamentSettingsProvider } from './components/TournamentSettings';
import { ErrorBoundary } from './components/ErrorBoundary';
import { lazyRetry, Loading } from './components/lazyRetry';
import { useBeginnerSync } from './components/beginner';
import { GlossaryButton, TabIntro } from './components/TabIntro';
import { TermPopover } from './components/Term';
import { onSharedDrill } from './components/sharedDrill';
import { onStudySpot } from './components/studyLink';
import { BrandLogo } from './components/BrandLogo';
import { MainNav, SectionNav } from './components/MainNav';
import { PlanBar } from './components/PlanBar';
import { closeWelcome, welcomeStore } from './components/welcomeRun';
import { authLoadState } from './lib/db';
import { go, INTRO_OF, Place, placeStore, sectionOf } from './components/places';

// Every view is its own chunk (a failed load is retried by "Thử lại").
const VIEWS = {
  plan: lazyRetry(() => import('./components/TrainingPlan').then((m) => ({ default: m.TrainingPlan }))),
  pushfold: lazyRetry(() => import('./components/DrillTab').then((m) => ({ default: m.DrillTab }))),
  preflop: lazyRetry(() => import('./components/PreflopDrill').then((m) => ({ default: m.PreflopDrill }))),
  overcall: lazyRetry(() => import('./components/OvercallDrill').then((m) => ({ default: m.OvercallDrill }))),
  bot: lazyRetry(() => import('./components/PlayBot').then((m) => ({ default: m.PlayBot }))),
  mini: lazyRetry(() => import('./components/PlayMini').then((m) => ({ default: m.PlayMini }))),
  run: lazyRetry(() => import('./components/TourneyRun').then((m) => ({ default: m.TourneyRun }))),
  study: lazyRetry(() => import('./components/StudyTab').then((m) => ({ default: m.StudyTab }))),
  postflop: lazyRetry(() => import('./components/PostflopTab').then((m) => ({ default: m.PostflopTab }))),
  nash: lazyRetry(() => import('./components/SolverTab').then((m) => ({ default: m.SolverTab }))),
  ranges: lazyRetry(() => import('./components/RangesTab').then((m) => ({ default: m.RangesTab }))),
  equity: lazyRetry(() => import('./components/EquityTab').then((m) => ({ default: m.EquityTab }))),
  icm: lazyRetry(() => import('./components/IcmTab').then((m) => ({ default: m.IcmTab }))),
  hands: lazyRetry(() => import('./components/HandsTab').then((m) => ({ default: m.HandsTab }))),
};
/** The first hands of a new visitor (RD-3), in place of "Hôm nay" until they are played or skipped. */
const Welcome = lazyRetry(() => import('./components/Welcome').then((m) => ({ default: m.Welcome })));
const preload = (p: Place) => { void VIEWS[p].preload(); };

function Today({ uid }: { uid: string | undefined }) {
  const { done } = welcomeStore.use();
  const restoring = useSyncExternalStore(authLoadState.subscribe, authLoadState.get, authLoadState.get).startup === 'restoring';
  // Somebody with an account knows the app: signing out does not bring the start page back.
  useEffect(() => { if (uid && !done) closeWelcome(); }, [uid, done]);
  return done || uid || restoring ? <VIEWS.plan uid={uid} /> : <Welcome />;
}

function View({ place, user }: { place: Place; user: User | null }) {
  switch (place) {
    case 'hands': return <VIEWS.hands uid={user?.id} />;
    case 'plan': return <Today uid={user?.id} />;
    case 'pushfold': return <VIEWS.pushfold user={user} />;
    case 'preflop': return <VIEWS.preflop uid={user?.id} />;
    case 'overcall': return <VIEWS.overcall uid={user?.id} />;
    case 'bot': return <VIEWS.bot uid={user?.id} />;
    case 'mini': return <VIEWS.mini uid={user?.id} />;
    case 'ranges': return <VIEWS.ranges user={user} />;
    default: { const V = VIEWS[place]; return <V />; }
  }
}

export default function App() {
  const { place } = placeStore.use();
  const user = useUser();
  const intro = INTRO_OF[place];
  const navigated = useRef(false);
  useBeginnerSync(user);
  // A drill link opened in this tab (T-9) is a push/fold drill.
  useEffect(() => onSharedDrill(() => go('pushfold', true)), []);
  // "Xem lời giải" of a drill hand (B-45b).
  useEffect(() => onStudySpot(() => go('study')), []);
  useEffect(() => {
    const label = sectionOf(place).views.find(([v]) => v === place)![1];
    document.title = place === 'plan' ? 'Inlay · Luyện poker giải đấu' : `${label} · Inlay`;
    // The control that had the focus is gone (a button of the last view, or Back): the keyboard goes on in the new view.
    if (document.activeElement === document.body && navigated.current) document.getElementById('main')?.focus({ preventScroll: true });
    navigated.current = true;
  }, [place]);
  return (
    <ErrorBoundary>
      <TournamentSettingsProvider user={user}>
        <div className="app">
          {/* Skip link (UX-1 B-54): first focusable element; focuses <main id="main" tabIndex={-1}> without touching the URL hash (auth tokens). */}
          <a className="skip-link sr-only" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Bỏ qua tới nội dung</a>
          <header>
            <h1 className="brand"><BrandLogo /><span className="brand-name">Inlay</span></h1>
            <MainNav />
            <div className="hdr-tools">
              <GlossaryButton />
              <TournamentSettingsButton />
              <AuthBox user={user} />
            </div>
          </header>
          <SectionNav preload={preload} />
          <main id="main" tabIndex={-1}>
            {sectionOf(place).id === 'drill' && <PlanBar uid={user?.id ?? ''} />}
            {intro && <TabIntro tab={intro} />}
            <ErrorBoundary key={place}>
              <Loading fallback={<p className="muted">Đang tải…</p>}>
                <View place={place} user={user} />
              </Loading>
            </ErrorBoundary>
          </main>
          {/* Google asks for both links on the start page (docs/SIGN-IN.md) */}
          {place === 'plan' && <footer className="app-footer small muted"><a href="/quyen-rieng-tu.html">Quyền riêng tư</a> · <a href="/dieu-khoan.html">Điều khoản</a></footer>}
          <TermPopover />
        </div>
      </TournamentSettingsProvider>
    </ErrorBoundary>
  );
}
