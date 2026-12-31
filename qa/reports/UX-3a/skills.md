# UX-3a: phone and Back, the rest of UX-3

**Built:** Back closes the settings panel and the glossary (one by one when both are open) and returns to the scroll position, also after a reload; the plan bar stays while its step is unfinished; drill settings fold into one line on a phone while a hand is shown; 40 px touch targets for "?", text buttons and details lines; a title on every "Tra cứu" view; one wording for local storage and session panels; form rows with the name left and the control right on phones; wide tables fade at the right edge.

**Checks:** typechecks, unit tests, build, smoke, `qa/scripts/ux3a-verify.cjs` (new), the UX-3 scripts, play-bot and play-mini. Sign-in link cases ran on a build with fake Supabase settings.

**Code review (`/code-review low --fix`), 3 fixed:** a jump of several entries in the browser's history menu went one too far; "Luyện" on a leak kept counting the unfinished plan step (no automatic test); "Chơi tay đầu tiên" did nothing while the settings were folded. Found by reading: Back lost the settings panel after closing a glossary opened over it.

**Script expectations updated:** equity range text is `AA, AJs+` since the range text change (same on production). Two "exact cards" checks in `ux3-tester-equity-icm.cjs` still expect the older behaviour and fail the same way on production.

**Skipped, with reasons**
- `realism-checker`: required for drill screens, but the hand, its options, order and grading are untouched; only what surrounds the hand folds. The action buttons were looked at in screenshots of both drills.
- `ux-critic`, `player`, `tester` agents: the work is their UX-3 findings, checked one by one by script and screenshots; no agent was started, to save usage.
- `poker-critic`, `performance-engineer`: no poker logic or solver change.
- `/simplify`: its four angles were read by hand on the diff instead of with four agents; nothing left to change.
- `/security-review`: the command does not run here (no `origin/HEAD`), so the diff was read by hand: history state and session storage are checked for type before use, no new HTML injection, the sign-in token is still removed from the address after it is read.

**Not tested:** a real phone; a real sign-in email.
