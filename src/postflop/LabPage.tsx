// Postflop solver prototype page, opened with /?lab=postflop (main.tsx, which wraps it in lazyRetry + ErrorBoundary): a lazy chunk outside the app's tabs while
// Phase 4 is in progress, so the prototype ships without touching the tab strip or the first-load bundle.
import { PostflopLab } from '../components/PostflopLab';

export default function LabPage() {
  return (
    <>
      <main id="main">
        <PostflopLab />
      </main>
      <p className="muted small pfl-back"><a href="./">← Về GTO Trainer</a></p>
    </>
  );
}
