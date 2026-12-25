# Realism 3 (Đấu bot, Giải tay đôi): checks

- realism-checker played 16 hands and a whole mini-tournament by hand (realism-checker.md). R-1 to R-4 and R-6 to R-11 are fixed; R-5 (preflop jams of the model) has a note beside the grade, its cure is the next preflop model (B-47 / B-49).
- R-1 measured again (`qa/scripts/realism-ownsize.mts`): the GTO bot folds 35 % to 0.75 pot, 61 % to 2 pots, 78 % to 4 and 85 % to 6.2 on the flop, each a little under the break-even share. R-2 again: 0 of 12 typed sizes and 0 of 7 small re-raises on turn and river without a grade for their size.
- `/code-review --fix`: 3 findings on typed sizes, fixed. `/simplify` and `/security-review`: done inline on the diff, not with their agents (no network, storage or HTML sinks, no schema change).
- Full test suite, both typechecks, build, smoke 208/208, `play-own-size.cjs` and `play-mini.cjs` on desktop and phone.
- Skipped agents: poker-critic (the only new strategy is `facingMore`, measured above), performance-engineer (a typed size costs one more live solve), ux-critic (the UI has its own thread).
