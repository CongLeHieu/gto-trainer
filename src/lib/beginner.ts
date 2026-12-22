// B-66 beginner mode preferences (docs/specs/B-66.md §2): one copy per device (localStorage) and, when signed in, one in
// the Supabase auth user metadata. Pure helpers; the runtime store is components/beginner.ts.

export const INTRO_TABS = ['trainer', 'study', 'ranges', 'equity', 'pushfold', 'icm'] as const;
export type IntroTab = (typeof INTRO_TABS)[number];
/**
 * `seen` = tabs whose intro was dismissed. Device copy only: `chosen` = `on` was set by the user (a device default is
 * never written to the account), `pending` = a user change the account has not confirmed yet (the device wins at sign-in).
 */
export interface BeginnerPrefs { on: boolean; seen: IntroTab[]; chosen?: boolean; pending?: boolean }

/** Device copy (one per device, not per owner: the prefs are not private). */
export const BEGINNER_KEY = 'gto.beginner';
/** Supabase auth user_metadata key. */
export const META_KEY = 'gto_beginner';
/** The metadata travels in the JWT: the serialized prefs stay under this size. */
export const MAX_PREFS_BYTES = 120;

/**
 * Validates stored / account prefs (a JSON string or an object; the metadata is user-writable, so it is read only
 * through here and never rendered). `on` must be a boolean and `seen` an array of known, unique tabs when present;
 * other keys are ignored. Junk (or neither field) → null; never throws.
 */
export function readPrefs(raw: unknown): Partial<BeginnerPrefs> | null {
  if (typeof raw === 'string') {
    if (raw.length > 4 * MAX_PREFS_BYTES) return null;
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { on, seen, chosen, pending } = raw as Record<string, unknown>;
  const out: Partial<BeginnerPrefs> = {};
  if (on !== undefined) {
    if (typeof on !== 'boolean') return null;
    out.on = on;
  }
  if (chosen === true) out.chosen = true;
  if (pending === true) out.pending = true;
  if (seen !== undefined) {
    if (!Array.isArray(seen) || seen.length > INTRO_TABS.length || new Set(seen).size !== seen.length
      || !seen.every((t) => (INTRO_TABS as readonly unknown[]).includes(t))) return null;
    out.seen = seen as IntroTab[];
  }
  return out.on === undefined && out.seen === undefined ? null : out;
}

/** Default for a device without a prefs copy: ON unless it already has app data (a `gto.*` key) from earlier builds. */
export const defaultOn = (keys: string[]): boolean => !keys.some((k) => k.startsWith('gto.') && k !== BEGINNER_KEY);

/** Tabs of `lists` in INTRO_TABS order, each once. */
const union = (...lists: (IntroTab[] | undefined)[]): IntroTab[] => INTRO_TABS.filter((t) => lists.some((l) => l?.includes(t)));

/**
 * `on`: the device's own choice when it has unsynced changes (`pending`), else the account value, else the device's
 * choice, else the device value / `fresh` (a default, not chosen); `seen`: the union of both copies. The account copy
 * only holds chosen values (accountPrefs), so an account `on` counts as chosen.
 */
export function mergePrefs(device: Partial<BeginnerPrefs> | null, account: Partial<BeginnerPrefs> | null, fresh: boolean): BeginnerPrefs {
  const mine = device?.chosen ? device.on : undefined;
  const on = device?.pending ? mine ?? account?.on : account?.on ?? mine;
  const p: BeginnerPrefs = { on: on ?? device?.on ?? fresh, seen: union(device?.seen, account?.seen) };
  if (on !== undefined) p.chosen = true;
  if (device?.pending) p.pending = true;
  return p;
}

/** Canonical JSON (fixed key and tab order), so equal prefs compare equal as strings. */
export const serializePrefs = (p: Partial<BeginnerPrefs>): string =>
  JSON.stringify({ on: !!p.on, seen: union(p.seen), ...(p.chosen && { chosen: true }), ...(p.pending && { pending: true }) });

