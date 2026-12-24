# QA round T-7 — orchestration notes

Agents run: tester, poker-critic, reviewer, performance-engineer, ux-critic (all required ones; none skipped).

## Fixer step
Applied by the orchestrator in the same worktree instead of the `fixer` agent (it had the full design context; the
fixes include product decisions on the blind / bust models). Fixed:
- poker-critic P-1 (field bust rate calibrated to the hero table, BUST_K 4.2, ≤ 1 bust per table per hand), P-2 (blinds
  catch up so the average stays ≤ the start average: asked hands went from ~18% to 19 of 21 steps in a browser run),
  P-3 (call nodes skipped only when the effective stack > 20bb), P-4 (BB moves one occupied seat per hand), P-5 / tester
  T-1 / reviewer R-3 (the field never busts out completely: chips conserved), P-7 copy (mid label, PKO "không gồm
  bounty", mixed-unit EV note, open > 12bb reason, model notes).
- tester T-2 (start average), T-3 / reviewer R-2 (strict parseRun), reviewer R-1 / perf F-5 (AbortController per
  play-ahead, stop on unmount), R-4 (forced all-in hands shown), R-5 (dealing errors → "Bỏ giải"), R-6 (draft loaded once).
- perf F-1 (play-ahead to the next shown hand, also while the result is read), F-2 (`studyReport(..., { bf: false })` for
  run reports), F-4 (log capped at 200 lines).
- ux U-1 (header from the hand on screen, prompt only while asking), U-2 (dr-play classes, aria-pressed), U-3 (finish
  card on top, focused, "Chơi lại cùng thiết lập" / "Đổi thiết lập"), U-4 (old hand dimmed while loading), U-5 (plain
  counts), U-6 (form sizes), U-7 (mini cards for villains and board, spaced card text), U-8 (one "Bạn / tốt nhất"
  column), U-10 (aria-describedby on the prompt, no aria-live header), "Bỏ giải này" moved to the side panel, log
  numbering.
Deferred (T-7b / later): P-6 (classic-ante all-in on a fold), P-8 (hands per level by table size), F-3 (only reachable
reports), F-6 (don't cache run solves), U-9 option "stop only at my decisions", U-11 (folded-seat contrast, shared style).

## /code-review --fix
One finding fixed: "Chơi lại cùng thiết lập" now checks runConfigErrors against the current settings (disabled + errors).

## /simplify
Done inline (small diff): reuse drill.ts `normal` and cards.ts RANKS / SUIT_SYMBOLS instead of local copies. No other
duplication found.

## /security-review
No findings: client-only code; the stored run is JSON-parsed and shape-checked; React escapes all text; no new
network / auth / storage of personal data.

## Verify
Run by the orchestrator (in place of a second tester pass): npx tsc -p ., typecheck:tests, npm test (112 files, 1745
tests), npm run build, smoke 172/172 (one earlier run flagged the existing "no cash copy" /100bb/ check once, not
reproduced; the check now prints its context). Browser run near bubble hyper: 19 asked of 21 steps, waits 0–4.6 s.
