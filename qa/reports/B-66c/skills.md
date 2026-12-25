# B-66c / B-81a: checks and decisions

**B-66c:** a hand answered while the stored session is still being restored is kept on the device at once (nothing is lost if the page closes), then moved to the account when the session is known. If the save fails it stays on the device and the reason is shown. Also covers a failed load of the account module, until "Thử lại" works. Both drills.
- Not moved: level progress made in those seconds, and the preflop session panel still restarts when the account appears (as before).
- A page closed before the restore ends leaves the hands in the local history (as before).

**B-81a:** an import result is checked against the current settings when it arrives, not only while the Ranges tab is open.

**Browser check:** `qa/scripts/b66c-b81a.cjs` (Supabase faked, account module held back). All 10 checks pass; against the old code 8 of them fail. Not tested: a real account on production.

**Skills on the diff**
- `/code-review --fix` (medium): 3 findings, all fixed: a later save hid an earlier save error; a hand answered in the few ms before React rendered the user missed the account; two tabs could overwrite each other's local push/fold history (`tests/b66c-local.test.ts`). The first two have no test of their exact case.
- `/simplify`: done by reading the diff, without its four agents. The save code is alike in both drills; one shared persistence module is already planned (B-45c).
- `/security-review`: no findings. Rows are written with the id of the restored session, and RLS checks it on the server.

**No separate QA agents** (small change, no `/qa-round`): tester checks were run directly; no visual change (ux-critic), no poker logic or content (poker-critic), no solver or hot path (performance-engineer); reviewer covered by `/code-review`.
