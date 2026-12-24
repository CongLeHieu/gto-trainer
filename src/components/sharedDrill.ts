// A drill link that was opened (T-9): "#bai=…" is taken from the URL at startup, or when a link is opened in this tab, and
// removed from the address bar, so a reload or a copied address does not open it again. Only the raw hash is kept here:
// this module is in the first-load bundle, the reader (lib/customDrill.ts) is in the lazy CustomDrills chunk.
import { moduleStore } from './moduleStore';

/** Same as lib/customDrill.ts LINK_PREFIX (a test checks it). */
export const SHARED_PREFIX = '#bai=';
export const sharedDrill = moduleStore({ hash: null as string | null });

/** Runs `f` when a drill link is open: now, and each time one is opened. Returns the unsubscribe. */
export function onSharedDrill(f: () => void) {
  const run = () => { if (sharedDrill.get().hash) f(); };
  run();
  return sharedDrill.subscribe(run);
}

function take() {
  if (!location.hash.startsWith(SHARED_PREFIX)) return;
  sharedDrill.set({ hash: location.hash });
  history.replaceState(history.state, '', location.pathname + location.search);
}
if (typeof window !== 'undefined') {
  take();
  addEventListener('hashchange', take);
}
