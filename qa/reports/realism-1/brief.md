# Realism review 1: does the app follow real poker?

Owner's complaint (2026-12-25): in Đấu bot the flop was checked for the player automatically. "Lỡ như tôi muốn raise tại flop thì sao?"
Our own tests and audits had accepted it, because it was written down as a limit of the model. Simple gaps like that must be found by us.

**Method.** Start from the real game, not from docs/ or the code. For each screen write down first what a tournament player can do,
sees and expects at each moment; then check the app against that list. "It is documented" does not excuse a gap: report it anyway,
and say what the screen tells the player about it.

Check on every screen where hands are played or described:
1. Legal actions: at every decision, is every action a real player has there (fold, check, call, bet, raise, all-in, free choice of size)? Anything done
   automatically for the player or skipped? Is an offered action illegal or odd (fold facing no bet, a bet over the stack, a raise under the minimum)?
2. Order and rules: who posts, who acts first on each street (heads-up: button = SB, first preflop, last postflop), antes, short all-ins,
   uncalled bet returned, side pots, split pots, bust-out and places, blinds, button moves.
3. Numbers shown: pot, to call, stacks, bet sizes add up at every step; raise "to" versus "by"; bb and chips.
4. Cards: no duplicates, the board fits the street, the best five cards named rightly, who shows.
5. Behaviour of the bots: anything no person at a table would do or believe?
6. Words: Vietnamese poker players' own terms; statements that are wrong or stated too strongly.
7. Spots: would this situation (stacks, blinds, field, payouts, positions, previous actions) come up in a real tournament?

**Already being fixed, do not report:** donk bets (betting into the last aggressor) in Đấu bot; the small blind's limp for the bots.

Severity: critical = wrong rule or number; major = a real option missing, something automatic, or a false impression;
minor = wording or polish. For each: exact steps or seed, what the app does, what happens in real poker, the smallest honest fix, and whether it
needs the shipped flops solved again (`public/flops`). Only report what you reproduced; at most 15 findings, best first.

_Most screenshots named in the reports were not committed (15 MB); six telling ones are kept._
