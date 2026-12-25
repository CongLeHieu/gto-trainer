# Realism check: hidden opponent, ICM, Equity, Range text, push/fold and preflop charts, Giải tay đôi

Build at http://localhost:4181/, 25/12/2026, desktop 1280x800 (three tabs also at 390x844). Shots: `lookup/`.
**By hand** (`table.cjs`, port 9343): one hidden-opponent session of 20 hands with the guess; one Giải tay đôi of 6 hands (lost in the first match).
ICM, Equity and Range: typed on the real screens, long lists of inputs by a small script. ICM checked with my own Malmuth–Harville script.
Known gaps in `realism-1/crosscheck-critics.md` are not repeated. Two findings extend known items and say so.

## Decision types

| Decision | Real table | App | Verdict |
|---|---|---|---|
| BTN / SB first in (bot, 40bb) | fold, limp, any raise, all-in | fold, 2.2bb, all-in | missing: limp, sizes (known; the match says so, the bot page only in the fold-out) |
| BB against an open, 40bb | fold, call, any 3-bet, all-in | fold, call, 9bb, all-in | sizes missing (known) |
| SB facing a 3-bet of 9bb, 37bb | fold, call, 4-bet, all-in | fold, call, all-in | small 4-bet missing; rarely matters at this depth |
| BB first to act, flop, and turn after calling | check or bet | "Bạn Check (tự động)" | **automatic** (known; planned with the flop rebuild). Hidden session: 4 flops and 2 turns |
| BB first to act, river after a checked turn | check, any bet, all-in | check, 33 / 75 / 150 % | ok, sizes known |
| Facing a bet or raise | fold, call, raise, all-in | all there; one raise size | ok, sizes known |
| Guessing the opponent | – | type, chance of each type, telling hands | right, see below |
| Equity: board | 0, 3, 4 or 5 cards | also 1 or 2 | **impossible** (R-5) |
| Push/fold lookup 15–20bb, first in | fold, min-raise, all-in | shove or fold, called "hợp lý" | **misleading** (R-2) |
| Preflop lookup, first in | fold, raise, all-in, SB limp | same | options ok; advice wrong for some hands (R-1, R-3) |
| ICM: final table, deal, satellite | – | all there | numbers right; one wrong in the settings (R-4) |

## Findings

### R-1 (major, misleading, graded) Suited hands are ranked below weak offsuit hands, and the bot games grade by it
Extends realism-1 U-3 / backlog R-2: also at 30–40bb, from every seat, and in the hidden-opponent grades.
- Tra cứu → Lời giải → Preflop, 8-max, BB ante 1bb, 40bb, Open (RFI):

| Seat | Raises | Folds |
|---|---|---|
| HJ | A2o 96 %, K9o 97 %, K8o 59 % | T9s 94 %, 98s–54s 100 %, 22 100 % |
| CO | A2o 100 %, K8o 99 %, K6o 73 % | 98s, 87s, 76s, 65s, 54s 100 % |
| BTN | K6o, Q8o, Q5s, A2o 100 % | 87s, 76s, 65s, 54s 100 %, T7s 73 % |

- UTG 40bb raises A8o 98 % and folds T9s and 98s 100 %.
- Hidden session, BTN–BB 40bb: BTN 98s raise is worth only +0.02bb, K6o +0.22bb. BTN 74s raise: "Hơi lệch, mất 0.25bb". BB T2s call of 2.2bb: "Hơi lệch, mất 0.09bb".
- Real game: 98s–65s are normal CO and BTN opens at 40bb, ahead of K6o. K8o from HJ and A8o from UTG are folds or close to it. This is my table knowledge; the sourced part is in `realism-1/crosscheck-player.md` (U-3).
- The app admits it, but only in the closed "Vì sao xấp xỉ?" fold-out: "87s–54s bị fold trong khi Kx / Qx khác chất yếu được open — ngược với các bảng tham khảo". The bot page's fold-out mentions only "đôi tầm trung".
- Fix now: put that sentence next to the chart from 25bb up, and do not grade opens or BB calls with suited connectors and low suited hands. Real fix: B-49.

### R-2 (major, misleading) Push/fold lookup calls shove-or-fold "hợp lý" up to 20bb; the app's own preflop solution disagrees
- Bảng push/fold: "Push/fold chỉ hợp lý khi stack ngắn (≤ 20bb)". Heads-up page of the same tab: "hợp lý khi stack hiệu dụng ≤ 15bb". Lời giải push/fold fold-out: "Hợp lý khi stack ≤ 20bb".
- UTG 15bb, chipEV. Push/fold: "12.6% tay shove", AA "shove 100%", +5.41bb. Preflop at the same stack: "Raise 14.4% · All-in 0.1%", AA "Raise 2bb +7.10bb ★ tốt nhất", all-in +6.42bb.
- UTG 20bb: push/fold shoves 9.3 %; the preflop solution shoves 0 %.
- Sources (`realism-1/research.md`): at 15bb early position raises 2bb with 13.9 % and never shoves; at 20bb EP to CO only raise.
- The drill has the right line ("Bàn thật còn raise nhỏ (min-raise). Drill này chỉ so shove với fold."). The lookup does not.
- Fix: above 10–12bb, show under the chart title: "Ở stack này bàn thật chủ yếu raise nhỏ; bảng này chỉ so shove với fold", with a link to the same spot in Preflop. Use one limit on all three pages.

### R-3 (major, misleading) SB 30bb: "AA · All-in 30bb ★ tốt nhất"
Same family as crosscheck X-2 (BB jams); this is the SB first in and a new spot.
- Lời giải → Preflop, 30bb, SB, Open, click AA: Limp 36 % +5.92bb, Raise 3bb 1 % +5.89bb, **All-in 63 % +5.93bb ★ tốt nhất**. AKo is all-in 54 %. BB against a BTN open at 30bb: AA all-in 91 %, AKo 97 %. `lookup/sb30-AA-jam-star.png`
- Real game: aces do not open-shove 30bb; you limp or raise to get action. The gap here is 0.01bb, which is noise, yet the star sends the player to the jam.
- The fold-out names only suited connectors and small pairs.
- Fix: no star when options are within 0.05bb (the push/fold chart already marks these "≈ hoà EV"). Name AA and AK in the note.

### R-4 (major, wrong number) PKO min-cash is shown at twice its value, in the default settings
- Open ⚙ with the default (GG, 8-max, PKO, 1.000 người): "min-cash ≈ 1.80× buy-in". Switch to Freezeout: still 1.80×. `lookup/pko-min-cash.png`
- In this PKO half the buy-in goes to bounties, so the pool is 500 buy-ins, as the ICM tab says ("Prize pool 500 buy-in"). The last prize is 0.18 % of it = **0.90 buy-in**.
- A player concludes that a PKO min-cash almost doubles his money; he gets slightly less than he paid.
- Cause: `TournamentSettingsDrawer.tsx` line 175 multiplies by the field size, not by `poolBuyIns(fieldSize, bounty share)`. Fix there, for KO too.

### R-5 (minor, impossible) Equity accepts a board of 1 or 2 cards
- P1 `QQ`, P2 `random`, Board `Ah2c`: 76.8 % / 23.2 %, no warning. `lookup/equity-2-card-board.png`. Six cards are refused ("Board tối đa 5 lá").
- Fix: "Board phải có 3, 4 hoặc 5 lá".

### R-6 (minor) A lost hand reads like a split pot
- Hidden session, hand 10: "Bot thắng (−40.0bb). Bạn: Two pair Q và T. Bot: Two pair Q và T." I had 5♥3♦, the bot K♦J♥, board Q♠ Q♥ 7♠ T♦ T♠: the king plays.
- Pairs and trips do name the kicker. Fix: add it for two pair (`src/lib/play/review.ts` line 79).

### R-7 (minor) Preflop decision explained with flop words
- Giải tay đôi, hand 2: I raised 75o and folded to a 3-bet. Review: "Không chấm: preflop solver không chơi tay này như vậy, nên không có số liệu **flop** cho nó". There was no flop.
- Fix: say "nên không có số liệu cho quyết định này" before the flop.

### R-8 (minor) Equity and Range text
- "20% tay mạnh nhất" ranks by equity against two random cards: it has A7o, A3s, KTo but not JTs, T9s or 55. It is easily read as "a 20 % opening range". Add: "xếp theo equity với tay bất kỳ, không phải range open".
- With exact cards typed (`QhQd`) the grid says "Range của P2: 0.0% số tay" and is empty; the first click then replaces the cards without a word.
- Rejected with a clear message: `A♠K♠` (the way the app itself draws cards), `10s9s`, `Ax`, `AhAd` as part of a range, `[50]AA,KK[/50]`.
- "Lưới → text" lists every hand ("AA, AKs, AKo, AQs …") instead of "22+, A2s+". It reads back correctly but is long to share.

### R-9 (minor) Small things
- Đấu bot: "Bet 3bb" into 5.9bb, then the pot reads 11.8bb and the stack drops 2.9bb: the bet is 2.95bb. Same root as the known odd chip totals.
- Hidden answer writes "9d Ac", the table shows 9♦ A♣.
- ICM satellite: $EV only as "32.802% pool". For seats, "0.98 vé" is what a player thinks in.

## Looked right
- **Hidden opponent.** I noticed A9o without a pair calling a flop bet, KJ calling on Q Q 7, and Q7 stabbing the turn after my check; I guessed "Call air (float)" and was right. The answer gave 95 % and named those same three hands. Pots, stacks and the running total were right in every hand I added up. My EV against GTO was 6.8bb, against the best exploit 25.7bb; the difference is explained per decision. The best mode I tested.
- **ICM.** 9-handed final table (60 / 45 / 38 / 30 / 25 / 20 / 15 / 10 / 7bb, $10,000 to $1,000): every $EV, the chip chop and the 24 bubble factors I calculated match my script. 3-handed 50 / 30 / 20: 8.311 / 7.455 / 6.834, exact. Bubble, four equal stacks, 50/30/20: 1.87 (theory 1.875). Satellite, 3 seats, stacks 20 / 10 / 9 / 1: 21.21 for the second stack against the leader, exact. Paid-out prizes are explained; pasted $ amounts are read.
- **Equity.** AA–random 85.1, 72o–random 34.5, 22–random 50.3, AKs–random 67.2, AhAd–KsKc 81.3, 88–AKo 55.6: all as known. `20%`, `random`, `ATC`, `any two`, `AT+`, `T9s-65s` (both directions) work. Conflicts name player and card: "P1 và P2 cùng có As", "Board và P1 cùng có As".
- **Range text.** `22+,A2s+,K5s+…` gives 37.3 % (494 combos, correct); weights, lines, spaces, gapped runs (`J9s-75s`) and lower case work. Bad text leaves an error, not a wrong range.
- **Push/fold.** Heads-up 10bb without ante: SB 58.3 %, BB 37.3 %, the published Nash values. 8-max 10bb with BB ante: UTG 16.5, CO 33.6, BTN 43.6, SB 73.9 %, in line with what I know.
- **Preflop.** BTN 15bb raise 18.3 % / all-in 22.0 % (reference 18.3 / 19.7). SB 20bb limps 57 %. BB against BTN at 15bb folds 30.6 % (reference 23.9 %), the known over-fold.
- **Giải tay đôi.** Button and blinds alternate, stacks in bb follow the level (870 chips at 60 = 14.5bb), the call of a short all-in is capped, the ending is correct.
- 390px: no sideways scroll in ICM, Equity, Lời giải.

## Not checked
PKO bounty by seat, FGS, ICM preflop charts, saved ranges (needs sign-in), a second match and the final of Giải tay đôi, hidden sessions at the other three tables, dragging on the grid, ICM with chips as unit. On the bubble at 10bb BTN shoves 89.3 % under ICM against 43.6 % chipEV: plausible when nobody can call, but I had no reference for it.
Bubble factors: 24 of the 72 final-table cells were compared.
