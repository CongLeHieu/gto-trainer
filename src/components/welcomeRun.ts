// Who sees the start page of a new visitor (Welcome.tsx) and where they are in it. In the first-load bundle, so it imports no solver code.
import { browserStore } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

const KEY = 'gto.welcome';
type Action = 'play' | 'fold';
interface WelcomeState { answers: Action[]; /** Index of the hand on the table; one past the last: the result. */ next: number; done: boolean }

/** The stored state (untrusted JSON), null when there is none. */
export function parseWelcome(raw: string | null): WelcomeState | null {
  try {
    const x = JSON.parse(raw ?? 'null') as Partial<WelcomeState> | null;
    if (!x || !Array.isArray(x.answers)) return null;
    const answers = x.answers.filter((a) => a === 'play' || a === 'fold').slice(0, 5);
    const next = Number.isInteger(x.next) ? Math.min(Math.max(x.next!, 0), answers.length) : answers.length;
    // An answer without its hand done is the last one only.
    return { answers: answers.slice(0, next + 1), next, done: x.done === true };
  } catch { return null; }
}

/** A browser that has opened another view, or holds a history, belongs to somebody who knows the app (`gto.places`: places.ts). */
export function isNewcomer(get: (key: string) => string | null): boolean {
  return ['gto.places', 'gto.drillHistory:anon', 'gto.pfDrillHistory:anon'].every((k) => get(k) === null);
}

const stored = parseWelcome(browserStore.getItem(KEY));
export const welcomeStore = moduleStore<WelcomeState>(stored ?? { answers: [], next: 0, done: !isNewcomer(browserStore.getItem) });
if (!stored) browserStore.setItem(KEY, JSON.stringify(welcomeStore.get()));
welcomeStore.subscribe(() => browserStore.setItem(KEY, JSON.stringify(welcomeStore.get())));

export const closeWelcome = () => welcomeStore.set({ done: true });
