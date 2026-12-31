# Cold calls, squeezes, measured called pots (B-47, B-49, R-2): checks

- Round 1 (grid 72c0d168d8): `poker-critic.md`, `realism-checker.md`, `ux-critic.md`. Fixed before release:
  - P-1, P-2, R-1: AA–QQ, AK raised small over an open, or an open and a call, always "ổn"; facing a 3-bet, 4-bet, call and (to 40bb) all-in equal; 3-bettors under 4 % of hands not dealt. `tests/b47-grades.test.ts` runs over every dealt node of the shipped grid.
  - P-3, R-2: three-way pots valued halfway between the heads-up value and the equity. P-4, P-6, P-8: five more deep scenarios measured (120 solves), the luck of the flop sample taken out, neighbouring hands tied together. P-5: a called pot under ICM keeps some risk of going broke at every depth. P-7: from 40bb an all-in is not named best while a smaller play that beats folding is within 0.5bb.
  - R-3 / D-1 (note), R-4 (own raise size in the import), R-5, R-6; D-2 to D-6, D-7 (text), D-8 (group name), D-9 to D-15.
- Left: D-6 second part (a compact situation picker on phones), D-16.
- `/code-review --fix`, `/simplify` (4 agents) and `/security-review` (no findings) on the branch before round 1; the changes after it are reviewed in round 2.

- Between the rounds: SB raises measured at 40 and 60bb and a last grid (9c409b3253: a raise-only SB shoves 11 / 5 / 2% at 40 / 50 / 60bb, was rising with the stack); `/code-review --fix` on the diff since round 1 (8 findings, 5 fixed at once, the 4% limit of 3-bet ranges lowered to 1.5% to 25bb, tests of pinned values checked one by one); early seats wait less for ICM and odd stacks (`PREFLOP_WAITING_TARGET`), budgets re-based with a reason.
- Round 2, drill / Study / import (`poker-critic-2.md`, `realism-checker-2.md`): the grid stays. Fixed: P2-1 to P2-9, R2-1 to R2-5 (rags not dealt, softer folds in the BB against a raise-only SB, A5s bluffs, AK flats that trail by over 1bb are "Hơi lệch", two notes for free answers, limp-reraise note, 4-bet size check in the import).
- Not run in round 2: tester (the author ran the full suite, both type checks, the build and smoke), performance-engineer (benches run by the author with the flop build paused), ux-critic (only notes changed since round 1).

## B-48 (a stack per seat, bounties, imports graded again at real stacks), 2026-12-26

- `poker-critic-b48.md`, `realism-checker-3.md`: not to be shipped as it was. Fixed: PB-1 / R3-1 and PB-2 / R3-2 in the tree (seats behind a short all-in still act, may re-shove; a call matches the all-in), PB-3 / R3-3 (72o opened with a 2bb SB behind is a mistake again; push/fold spots with a tiny stack in between are not graded), PB-4 (looser plays that may win a bounty are not graded), PB-5 / R3-5 texts, PB-7 / R3-4, R3-6; from the round-2 leftovers P2-5 (QQ from the LJ) and P2-2 (rags from 25bb).
- Left: PB-6 (two busts share their places under ICM; in PREFLOP.md §12); the push/fold drill and the tournament run have the same one-caller rule (BACKLOG R-4).
- Not run: ux-critic (one radio row, one line of stacks and one checkbox on an existing panel; the realism-checker used them on a phone).
- Round 4 (`realism-checker-4.md`), 2026-12-31: R4-1 repaired in the tree, not hidden: two deep players play on beside a short all-in and a side pot goes by their own equity (at 40–60bb small 3-bets 3–18%, shoves under 1%; the import calls the 60bb shoves with KJs, ATo, A5s errors again); R4-3 gone with it (the min-raise is back). R4-2: the answers beside an all-in blind are shown with a note (`besideShort`), `rc4-missing.mts`: 57 dead links to 0. R4-4, R4-5 texts.
- Round 5 (`realism-checker-5.md`), same day: R5-2 fixed in the tree (a seat all-in for no more than the call answers last, so the deep BB acts: BTN calls 30% with a 2bb SB, was 44%; K2o loses). R5-1: own SPR per deep pair; the shoves left at 4–10bb behind are ties with the raise: Study says to raise small, an import keeps the equal-stack grade. R5-3 (note below 4% with own stacks, §12 figures), R5-4, R5-5 texts.
- Left: with a short BTN shove over an open and a short SB call, the BB does not act (rare, one line of the SB's answer).

## The bots on the new flops, 2026-12-31

- `/code-review --fix` on the tree changes of rounds 4 and 5: 4 findings, all fixed with tests (a folded bet stays in the pot, NaN in an SB limp against a posted-out BB under ICM, "covered" after the ante, an ICM comparison of two different spots).
- Đấu bot, four 9-max spots, on a preview with the flops solved so far: `realism-bots.md`, `poker-critic-bots.md`, `player-bots.md`. Rules, pots, prices, stacks and options right in all 22 hands played.
- Fixed in grading (`src/lib/play/fairGrade.ts`, `tests/play-fair-grade.test.ts`), no flop solved again: a BB call of an open is right where the model only raises or shoves (JJ+ and AK stay "Hơi lệch"); a limp or small raise is right where the model shoves from 20bb; SB limp / raise within 0.3bb are equal; a raise over a limp is not graded, a free check with a middling hand is right (R-1, R-2); calling a flop bet with top pair or better in the BB costs an Inaccuracy at most (P-2).
- Fixed in texts: R-3 to R-5, critic P-1, P-3 to P-6; player P-1 (the softened loss now says why it is smaller than in the lookup), P-2 (why a turn is graded after an ungraded flop), P-3 (BTN / CO: "Ở bàn thật bạn còn limp được"), P-4 (ungraded choices in the headline), P-9 ("ổn" instead of a second "tốt nhất").
- Left, in the backlog: player P-5 (A3o cold call in the SB), P-7 (own size below the fold at 1280x800), P-8 (a link from a decision to the lookup), critic P-7.
- The flop builder stopped at limped rainbow flops heads-up (two bet sizes: 330M entries, cap 240M). The builder alone may now build up to 384M (`pf_allow_large`); a solved file came out byte for byte the same with the new wasm.
- Not run: ux-critic (only notes changed), performance-engineer (no solver loop changed).
