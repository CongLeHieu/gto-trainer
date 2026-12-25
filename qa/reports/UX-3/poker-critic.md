# UX-3 poker-critic

Scope: poker content of the diff vs origin/main (chip chop, ICM tab money display, Starter copy, renames). Code read plus
numeric checks with `npx vite-node qa/scripts/ux3/poker-critic.mts` (1 s); the UI was not opened in a browser.

## Verified correct
- `chipChop` is the standard final-table chip chop: everyone gets the lowest remaining prize, the rest is split by chips.
  50/30/20 chips on 50/30/20% prizes gives 40/32/28% (ICM 38.4/32.8/28.9%). It uses places 1..n only, so prizes already
  paid after ITM are excluded; its sum equals the ICM sum in every case tried.
- "Usually gives the big stack more than ICM": 4,000 random tables of 3-9 players (one payout table, top15 at 1,000 entries):
  the leader never got less than ICM, the shortest stack never got more.
- "Sometimes more than first prize": 90/5/5 gives the leader 56% against a 50% first prize (ICM 48.0%); 297 of the 4,000 tables.

## Findings

### P-1 (major) Satellite bubble: the chop column shows impossible payouts
`IcmTab.tsx` shows the column for every event type. 4 left, 3 equal seats, stacks 60/20/15/5, in seats:
chip chop 1.80 / 0.60 / 0.45 / 0.15; ICM 0.99 / 0.88 / 0.81 / 0.33. Nobody can win more than 1 seat, and the note's
"more than first prize" reads as normal here. With 3 left for 3 seats every row is 1.00 and the note says nothing useful.
Fix: no chop column or note when `settings.eventType === 'satellite'` or all prizes still to be won are equal or are
equal seats plus zeros (this also covers a custom satellite table).

### P-2 (minor) PKO / KO: the deal note does not say bounties are left out
Both columns cover only the non-bounty pool. PKO, 100 entries at 10 (half bounty), 2 left with 70/30 chips: chop 107.45 / 91.38,
of 198.83 in total. At the app's own estimate of the average bounty at that point ((100/2)^0.5 = about 7 starting bounties per head)
the two heads hold about another 70, a third of the amount being split.
The top line says payouts exclude bounties, but the deal note is where it matters.
Fix: with bounties, add "Chưa gồm bounty: bounty trên đầu mỗi người phải thoả thuận riêng."

### P-3 (minor) "Giá buy-in" does not say to leave out the fee
The pool is entries x typed price. For a 10 ticket with an 8% fee, 100 entries show a pool worth 1,000 instead of 920, so every amount
is 8.7% too high. The fee rule is only in the glossary and in the assumptions block, which this diff collapses.
Fix: label "Giá buy-in (không gồm phí)"; for PKO / KO also "gồm phần bounty", since the code removes the bounty share itself.

### P-4 (minor) Heads-up the note contradicts the table
With 2 left, chip chop equals ICM exactly (70/30 on 50/30: 44/36% in both columns), but the note still says the big stack
usually gets more. Fix: with 2 left, "Còn 2 người: chia theo chip và ICM cho cùng kết quả."

### P-5 (minor) Starter promises more than two views do
- "Soi hand đã chơi ... tìm chỗ mất EV": only preflop decisions are graded, in chipEV (HandsTab says so itself).
  Fix: "... để tìm chỗ mất EV ở preflop."
- "Tra lời giải: shove, call hay fold": the 15-60bb solutions also raise. Fix: "shove, raise, call hay fold".

### P-6 (minor) "Nash" beside "Lời giải" does not tell the two apart
The push/fold half of "Lời giải" is a Nash solution too, and the new paths read "Tra cứu → Nash → Nash chart".
Fix: name the view "Bảng push/fold" (or "Nash push/fold") and update the texts that point to it.

## Ideas
- When others are still outside the table, say that the chop column appears once "Số người còn lại" equals the seats listed.
