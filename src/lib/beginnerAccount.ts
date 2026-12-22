// B-66 account copy of the beginner prefs (docs/specs/B-66.md §2), used only by the sign-in chunk (beginnerSync), so it
// stays out of the index bundle (QA B-66 perf R1).
import { BeginnerPrefs, INTRO_TABS } from './beginner';

/** The account copy of device prefs: `seen`, plus `on` only when the user chose it (canonical key and tab order). */
export function accountPrefs(p: Partial<BeginnerPrefs>): Partial<BeginnerPrefs> {
  const seen = INTRO_TABS.filter((t) => p.seen?.includes(t));
  return p.chosen ? { on: !!p.on, seen } : { seen };
}

/**
 * Account copy writer: `push(prefs)` writes their account copy (debounced `delayMs`, fire-and-forget) unless it equals
 * the copy known to be in the account (`known`); `flush()` writes a pending change now (page hidden, sign-out) and returns
 * a promise that settles (never rejects) once that write and every write still in flight have settled: auth-js runs
 * `updateUser` and `signOut` concurrently, and an `updateUser` answered after the sign-out saves the session back (QA
 * B-66a R-1), so a sign-out must wait for it. `ok(p)` runs once the account holds the copy of `p` (written, or already
 * there), so the device can drop its `pending` mark. A failed write is ignored (the device copy stays pending) and
 * retried by the next change.
 */
export function accountSync(
  write: (p: Partial<BeginnerPrefs>) => PromiseLike<{ error?: unknown } | void>,
  ok: (p: BeginnerPrefs) => void = () => {},
  delayMs = 1000,
) {
  let acked: string | null = null; // in the account
  let sent: string | null = null; // written or being written
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next: (() => void) | undefined;
  const inFlight = new Set<Promise<void>>();
  const cancel = () => { clearTimeout(timer); timer = undefined; next = undefined; };
  const flush = (): Promise<void> => {
    const f = next;
    cancel();
    f?.();
    return Promise.all(inFlight).then(() => {});
  };
  return {
    /** The account copy as read at sign-in (null: none); an account `on` was chosen by the user. */
    known(a: Partial<BeginnerPrefs> | null) {
      cancel();
      acked = sent = a ? JSON.stringify(accountPrefs({ ...a, chosen: a.on !== undefined })) : null;
    },
    push(p: BeginnerPrefs) {
      const s = JSON.stringify(accountPrefs(p));
      cancel();
      if (s === acked) return ok(p);
      if (s === sent) return; // being written
      next = () => {
        sent = s;
        const fail = () => { if (sent === s) sent = acked; };
        const done = (r: { error?: unknown } | void) => { if (r && r.error) return fail(); acked = s; ok(p); };
        let w: Promise<void>;
        try {
          w = Promise.resolve(write(JSON.parse(s))).then(done, fail);
        } catch { fail(); return; }
        const t = w.then(() => { inFlight.delete(t); }, () => { inFlight.delete(t); }); // done / ok may throw: still settles
        inFlight.add(t);
      };
      timer = setTimeout(flush, delayMs);
    },
    flush,
    cancel,
  };
}
