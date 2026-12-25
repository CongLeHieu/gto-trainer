# B-66e / B-81c: checks and decisions

**B-66e:** an expired or used sign-in link opens the sign-in popover with a Vietnamese message; the error leaves the URL.
- The text in the URL (`error_description`) is never shown: anyone could write a link with their own text.
- With a stored session the user stays signed in and sees no message.
- Found while checking on a 375 px screen: popover messages did not wrap, so "Đã gửi link đăng nhập tới email" was off-screen. Fixed in `src/styles.css`.

**B-81c:** stale script, no regression. The equity cells show "—" instead of an empty text since B-74, and the drill starts with "Bắt đầu drill". `verify-round1-extra.cjs` updated: all pass.

**Browser checks:** `b66a-tester.cjs` 29/29 (6 new checks for the expired link, Supabase faked), screenshots at 1280 and 375 px. Not tested: a real expired email link against the production Supabase.

**No separate QA agents** (small change, no `/qa-round`):
- tester: its checks were run directly.
- ux-critic: one message in an existing popover plus its line wrapping, checked on screenshots of the four states.
- poker-critic: no poker logic or content changed.
- reviewer / performance-engineer: covered by `/code-review --fix` (low, no findings); no solver or hot path touched.

`/simplify`: done by reading the diff directly, without its four agents (about 60 source lines); one duplicated list of URL params merged.

`/security-review` on the diff: no findings. The two messages are fixed strings rendered by React; no text from the URL is shown or stored.

Full test run: 1824 of 1825 passed; `b60-satellite` (not touched here) hit the default 5 s limit, and in CI `nashChart` did too. Both run full solves; `b60-satellite` took 3.6 to 8.7 s in earlier CI runs. The limit is now 30 s for all tests (`vite.config.ts`). Smoke 186/186.
