# T-11a reviewer

Scope: `git diff origin/main...HEAD` (bot game). No critical and no major-by-crash finding; 1 major, 5 minor.
Checks: `qa/scripts/t11a-review.mts [flopDir]` (preflop filters, solved-flop losses) and `qa/scripts/t11a-review-live.mts <cap>` (8 whole hands with live solves; `cap` divides the time limits). The full test suite, build and browser were not run (shared CPU, flop set incomplete).

## R-1 (major, CONFIRMED): a hand outside the solver's range is not graded on the flop, but is graded on the turn and river
- Where: `src/lib/play/playHand.ts:149-150` (own hand put in at `LIVE_FLOOR`), `:341`, `:363-364`.
- What: `offRange` is set only when `h < 0`. After the flop, `liveRange` always adds the real hand, so `h >= 0` and the decision gets a grade although `inRange` is false and `freq` is null.
- Evidence (btn40, player in the BB, always check/call): seeds 1 and 4 show flop `offRange` with no grade, then river `freq null, grade best` / `correct`. Seed 3 (flop call the solver plays 0%) shows river `freq null, grade blunder, loss 7.72`.
- Effect: contradicts the page ("Không chấm khi solver không mang tay của bạn tới đó", `PlayBot.tsx:103`); these grades and losses go into the stored totals. In the review the frequencies are missing with no explanation.
- Fix: use `!inRange ? 'offRange'` in the noGrade chain. If grading these is intended (the EV loss against the bot's range is well defined), keep it, correct the page text and show a note when `freq` is null. Add a test either way.

## R-2 (minor, CONFIRMED in Node by shortening the limits): a solve stopped by its time limit is graded as if it had converged
- Where: `src/lib/play/playHand.ts:311-322`, `src/lib/play/spots.ts:65-68`.
- What: `next.sol.exploitability` is never read. `POT_LIMITS.noise` relies on solutions near the 0.3% target.
- Evidence: with limits / 6 (2 s turn), the four larger turn trees (2.1M entries) stopped at 50-51 iterations and 0.93-1.24% pot, against 0.24-0.29% uncut. Seed 6's river check went from `inaccuracy` (0.22bb) to `mistake` (0.58bb). Uncut, these turns took 2.6-4.1 s here under load, so a device about 3-5x slower reaches the 12 s limit.
- Fix: above a set exploitability (for example 3x the target), record `unstable`, or widen the noise limit by it.

## R-3 (minor, PLAUSIBLE, not reachable from today's buttons): an aborted hand can take over the next hand's question
- Where: `src/components/playBotRun.ts:70`, `:72-75`, `:90-93`.
- What: `actionEv` is not wrapped in `live()`, and `choose` does not check `signal.aborted`. If a hand is aborted while the bot waits for `actionEv`, it continues, calls `choose`, and overwrites the module-level `answer`; the abort listener never fires on an already aborted signal. The new hand's click then answers the old hand and the new one waits forever. A dropped hand that ends without another question is also added to the totals.
- Today `dealHand` is only offered with no view, after an error or when the hand is done, so no user path was found. Adding a "bỏ ván" button would expose it.
- Fix: `signal.throwIfAborted()` at the start of `choose` and before `addHand`; wrap `actionEv` in `live()`.

## R-4 (minor, by reading): a damaged flop file stays cached, and some damage gives a raw English error
- Where: `src/components/playBotRun.ts:53-61`; `src/lib/play/flopSet.ts` `decodeFlop`.
- What: `files` drops only failed fetches. A file that parses as JSON but fails to decode stays for the page's life, so every hand that draws it dies. Missing `a` / `f`, a bad child id or invalid base64 throw TypeError / DOMException, shown as is, not the "Dữ liệu flop bị lỗi" text.
- Fix: wrap the decode so that any exception becomes `damaged()`, check `hands.length === 2` and child ids, and drop the cache entry on failure.

## R-5 (minor, by reading): one failed flop download loses the hand, and the advice can be wrong
- Where: `src/components/playBotRun.ts:67`; `scripts/build-flops.ts:75`.
- What: the flop is fetched after the preflop action, with an 8 s timeout and no retry; a failure ends the hand. A rebuild deletes the old set folder, so a tab opened before a deploy gets 404 on flops it has not loaded, and "kiểm tra mạng" cannot help.
- Fix: retry once; on `PreflopGridFileError` say to reload the page.

## R-6 (minor, by reading): "Chia bài" shows no loading state
- Where: `src/components/PlayBot.tsx:60`, `:75`; `playBotRun.ts:88`.
- What: `view` is null until the preflop solution arrives, so the intro and an active "Chia bài" stay on screen (also briefly between hands). On a slow first load the click looks ignored. Repeat clicks are safe: the earlier hand rejects in `live()`.
- Fix: a `dealing` flag that disables the button and shows "Đang chia…".

## Release gate (known, temporary)
`FLOP_SET_ID` is `dev` and `public/flops/` is untracked. `tests/play-flops.test.ts` requires all 180 files under their content hash, so CI stays red until the real set and `flopSetId.ts` are committed.

## Checked, no finding
- Shared worker: tokens are counted in the client and unique across restarts; aborting a solve ends it; the other user is the postflop lab page. A failed `actionEv` costs only the grade.
- StrictMode: the run lives in the module and the effects are repeatable. A double key press cannot answer twice.
- Accounting (by reading `finish`): uncalled chips, ante, SB and BB cases, ties.
- Preflop filter: removes at most 0.05% of the bot's frequency at any node, and no hand loses over 2%. sb25 and btn20 have no 3-bet to size, so no pot without flops is reached.
- Flop data in `bench/results/flops` at the time: 73,210 hand rows, each with a zero-loss action and frequencies summing to 1.
- Memory: about 20 KB per flop file, so under 4 MB for all 180; each solve replaces the last in the worker.
