# Poker-critic — round B-1 (tournament settings)
(Saved by the orchestrator from the agent's hand-back. Measurement scripts: qa/scripts/pc-tournament-B1.ts, qa/scripts/pc-tournament-B1-icm.ts — run with `npx vite-node`.)

Verdict: settings shape and PKO split are right; payouts, satellites, paste parsing and missing ICM inputs must be fixed before B-2/B-3.

- **P-1 (major) payouts too top-heavy for big fields.** top15: 1st 25.4% @100, 17.0% @1k, 16.2% @10k; FT(9) total 86% / 56% / 52.8%. Reference WSOP 2023 Main (10,043 entries): 1st 12.96%, 9th 0.96%, FT 35.7%, 15% paid, min-cash ≈1.5×. Cause: w_i=(i+3)^-2 has a fixed sum. Overstates FT bubble factors (1.71 vs 1.58 leader vs 2nd). Fix: exponent/shape depends on paid places (e.g. a = 1 + 0.25·log10(P)) or fit to targets: 1st ≈22–25% @100, 14–16% @1k, 11–13% @10k; FT ≈36–40% @10k. Add tests; fix "GGPoker-style" comment.
- **P-2 (major) small fields / SNG wrong.** 6 entries pays 3 (standard 2: 65/35); 9 → 53.7/29.7/16.7 (standard 50/30/20); 18 → 3 paid 61.8/28.2/10 (≈40/30/20/10, 4 paid); 45 → 1st 35.9% (≈30%, verify). eventType 'sng' changes nothing; SNG with 1000 entries validates. Fix: standard tables for N ≤ 45 (2–3: WTA; 6: 65/35; 9: 50/30/20; 18: 40/30/20/10; 45: 7 paid); for sng enforce fieldSize ≤ tableSize (or 2 tables).
- **P-3 (major) satellite seats stale on field change.** withFieldSize(withEventType(default,'satellite'),50) keeps 100 seats → invalid. Fix: recompute defaultSeats(n) if default, else cap at n−1; regression test.
- **P-4 (major) one-line paste with thousands separators.** parsePayoutTable('$1,200 $800 $500') → 4 places [0.07,13.3,53.3,33.3]%; should be 48/32/20. Fix: strip thousands separators/currency before splitting; test.
- **P-5 (major) partial tables and place ranges misread silently.** '1. 20%\n2. 12.5%\n3. 9%' scaled to 48/30/22 without warning; '1-2: 500\n3-5: 200' → 2 places (should be 5). Fix: expand ranges a-b / a–b into equal entries; warn when % input sums < 100 ("Bảng chưa đủ 100% — có thể thiếu các hạng dưới"); show paid places / field %.
- **P-6 (major, blocks B-2/B-3) missing ICM inputs.** Add playersLeft, avgStackBb (or startingStackBb), heroSeat, buttonSeat; stage defaults for playersLeft (nearBubble ≈ paid+10%, bubble paid+1, ftBubble tableSize+1, finalTable tableSize); validate playersLeft ≥ stacks.length; ICM uses payouts.slice(0, playersLeft).
- **P-7 (major for PKO) per-seat bounties.** Add bounties?: number[] (starting-bounty units, default 1) and startingStackBb; document payouts are shares of the non-bounty pool.
- **P-8 (verify) GG/Stars ante type.** Online GG/Stars mostly per-player ante ≈12.5–15% BB; live uses BB ante. Keep BB ante default (decided) but label site presets "xấp xỉ" in UI.
- **P-9 (minor)** classic ante up to 2bb/player validates; cap ≈0.5bb or validate total; note total = amount × players.
- **P-10 (minor)** satellite: decide PKO+satellite combo; optional leftover cash for first non-seat place.
- **P-11 (minor)** speed unused (label as note or use for stage stack defaults); split "Rebuy / Re-entry"; clarify ITM depth; ftBubble label (9 left at 8-max, 10 at 9-max).
- **P-12 OK:** table sizes, open sizes (GG 2bb, Stars/ACR 2.2bb, live 2.5bb), SB limp-or-raise online, min-cash multiples, 1st/2nd ≈1.55.

## Ideas
Calibrate payout shapes with real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; show bubble factor next to chipEV result; tie open size to stack depth later; keep EventType extensible for Spin/Mystery.
