# UX-3: checks and decisions

Request of the owner: check the UI/UX, make it consistent and easier to get into. The look ("Sơn mài khảm vỏ trứng") stays.

**QA round:** ux-critic, reviewer, poker-critic, tester. Reports describe the first commit, before the fixes.
- performance-engineer skipped: no solver, worker or data change; first-load JS went from 276.79 to 268.25 kB (every view is its own chunk now).
- realism-checker skipped: it did not exist when the round ran, and the diff changes no option, rule or grading at a decision. The poker-critic read the poker content that is new (chip chop, buy-in price, starter copy).

**Fixed after the round:** all critical and major findings of the four reports except P-3 (`TourneyRun.tsx`, belongs to the realism work), and most minor ones. Checks: `qa/scripts/ux3-verify.cjs`, `ux3-tester-*.cjs`, `ux3-reviewer.cjs` (takes a dist folder built with a dummy Supabase URL), smoke.

**Skills on the diff**
- `/code-review --fix` (medium): the first run over the whole diff reported nothing, but its second pass was cut off. A second run over the fixes found 4 important bugs, all fixed: the plan bar kept after leaving a free step, a double press on "Bắt đầu", the sign-in token removed on Back before it was read, held Enter flipping a hand in the Equity grid.
- `/simplify`: done by reading the diff for the four angles, without its sub-agents. Nothing to change.
- `/security-review`: the skill could not start (no `origin/HEAD` in this clone); the diff was read directly. No HTML sink, network call, secret, schema or auth change. The sign-in token now leaves the address bar on Back too.

**Smoke:** the mini-tournament check failed at random when the bot folded the small blind at once; it now accepts that state.

**Not tested:** a real sign-in link, a real phone.

**Deferred:** UX-3a, UX-3b in docs/BACKLOG.md.
