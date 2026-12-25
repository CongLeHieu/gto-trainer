// B-66e: the error of a sign-in link that failed (expired or already used), taken from the URL at startup and shown in the
// sign-in popover (Auth.tsx) until the next sign-in attempt.
import { signInLinkError } from '../lib/authBoot';
import { moduleStore } from './moduleStore';

export const signInLink = moduleStore({ error: '' });
export const clearSignInLinkError = () => { if (signInLink.get().error) signInLink.set({ error: '' }); };

/** Moves the error from the URL to the store, so a reload or a copied address does not show it again. */
export function takeSignInLinkError() {
  const e = signInLinkError(location.href);
  if (!e) return;
  signInLink.set({ error: e.message });
  history.replaceState(history.state, '', e.url);
}
