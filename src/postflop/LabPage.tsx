// Postflop solver prototype page, opened with /?lab=postflop (main.tsx): a lazy chunk outside the app's tabs while
// Phase 4 is in progress, so the prototype ships without touching the tab strip or the first-load bundle.
import { ErrorBoundary } from '../components/ErrorBoundary';
import { PostflopLab } from '../components/PostflopLab';

export default function LabPage() {
  return (
    <ErrorBoundary>
      <main id="main">
        <PostflopLab />
      </main>
      <p className="muted small pf-back"><a href="./">← Về GTO Trainer</a></p>
    </ErrorBoundary>
  );
}
