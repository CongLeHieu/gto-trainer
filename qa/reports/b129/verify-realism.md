# B-129: realism check after the fixes

Build of `a00e40a`, port 4177, 8-max PKO, 1000 entries. By hand: 20 decisions + 1 replayed mistake (mid stage chipEV on desktop, 165 left ICM on a phone).
By script on the same screen: 260 hands (`qa/scripts/b129-verify-scan.cjs`, 150 mid chipEV + 110 near-bubble ICM), no console error. Engine: `realism-pko-short.mts`, `realism-pko-scan.mts`, `b129-verify-deep.mts`.

**Verdict: the critical R-1 is fixed. R-2 is not closed: the first-in grades of a deep SB over a short BB are still wrong in practice, with nothing said on screen (V-1).** Rules, pots, prices, order and stacks were right everywhere I looked.

## First findings

| Finding | Status | Evidence |
| --- | --- | --- |
| R-1 covered 10–14bb stack never shoves | **closed** | BTN 10bb, others 22bb: all-in 36.7 % (was 0). The 7 cases, chipEV and ICM: 15.9 to 36.7 %. 22, 55, AJo, AKo shoves all best or correct. On screen: HJ 11bb all-in 20.9 %, CO 14.5bb 18.9 % |
| R-2 late seats over short blinds | **open** | The false "4 điểm %" claim is gone and the docs have the rows. Questions against a rare small open are skipped. The opener's own decision is still asked, graded and unmarked: V-1, V-4 |
| R-3 ICM price without the bounty | **closed** | "Chưa kể bounty của BB (khoảng 6.5bb nếu thắng): tính vào thì cần ít hơn." Shown exactly when the hero covers the all-in player (86 of 86 all-ins) |
| R-4 history label | **closed** | "chipEV + bounty" / "ICM + bounty" in the session table and report |
| R-5 SB too wide | **closed** | Note at all 29 SB decisions against an open. Missing on the SB's own open (V-1) |
| R-6 bounty note without Fold | **closed** | 0 of 5 limp decisions show it |
| R-7 missing sizes | **closed, one remainder** | SB 11 and 11.5bb first in: named. Small 4-bet: named from 22bb, not below (V-5) |

The bounty note was right in all 260 hands: shown only when the hero covers somebody still in, a Fold button exists and it is not an all-in call. No "small raise missing" note appeared where one was offered.

## Decisions, changed screens

| Decision | At a real table | In the app | Verdict |
| --- | --- | --- | --- |
| First in, 10–14bb, covered | fold, limp, raise, all-in | fold, 2bb, all-in; limp named | ok |
| First in, SB or BTN deep over short blinds | the same | the same | options ok, **grades misleading: V-1** |
| First in, SB about 11bb | fold, limp, raise, all-in | fold, limp, all-in; small raise named | ok; wording V-3 |
| Facing an open | fold, call, any 3-bet, all-in | one 3-bet size, or named as missing | ok |
| Facing an all-in, players behind | fold, call, over-shove | same, when the hero has chips behind | options ok, **explanation V-2** |
| Facing a 3-bet | fold, call, 4-bet, all-in | small 4-bet offered or named from 22bb | V-5 |
| BB facing a limp | check, raise, all-in | same | ok |

## New and remaining findings

### V-1 major (rest of R-2): a normal small raise from a deep SB is graded "Sai"
- Scan, chipEV: SB 30.5bb, BB 13bb, 88. **"Sai. Bạn chọn Raise 3bb; tốt nhất là All-in 30.5bb — EV mất 0.86bb."** Whole range: "All-in 85.5% · Fold 14.5%", no raise and no limp.
- Engine, that table: where the shove is best, the 3bb raise is "Sai" for 25 % of the combos, AKo (−0.51), AQo (−0.50) and AKs (−0.44) among them. At SB 53 / BB 10.5 it is 17 %.
- Other tables on screen: SB 53 / BB 10.5 all-in 92.7 %; SB 52.5 / BB 19 (ICM) 65o fold is "Sai", best all-in, folding 4.1 %. Published for 19 into 12bb: 61 % (PREFLOP §12).
- BTN: 80bb over 9 / 21.5bb, "All-in 80bb" best, 31.1 % of hands; 56.5bb over 21.5 / 9.5bb all-in 40 %. Raise grades are fine there (97 % correct), only the strategy table misleads. CO 37.5bb over 13 / 14 / 18bb: all-in 57.5 % (played by hand).
- Nothing beside the buttons says it. `SHOVES_FOR_SHORT_TEXT` cannot appear: `shortBehind` tests `stackBb`, which is the effective depth (21.5 for that 80bb BTN), against 25.
- PREFLOP §12 says "small open and all-in are within 0.2bb there": not true for the SB.
- Smallest fix: first in and covering everybody behind, when the range shoves much more than it raises, do not grade between limp, raise and all-in (or cap at "Ổn"), and say that published solutions raise small more and shove less. Correct the 0.2bb sentence.

### V-2 major (not in the first report): the screen's own numbers say call, the grade says fold
- By hand: SB 12bb, CO shoves 12bb, K9o. "Tính cả bounty của CO: cần 38%", then "Equity all-in của K9o vs range của CO ở đây: 40%" and **"Bạn chọn Call; tốt nhất là Fold"**.
- Scan: CO 34bb against a 10.5bb UTG+1 shove, 22: need 38 %, equity 40 %, **"Sai", −0.32bb**. In all 7 of the 23 chipEV all-in decisions with players behind had equity at least 1 point over the price and Fold as best.
- The fold can be right, since players behind may still call or shove. No sentence says so, so the player learns that the price rule is broken.
- Smallest fix: with players behind, add to the price line "còn người phía sau chưa hành động nên cần cao hơn mức này".

### V-3 minor: a note talks about a raise that is not offered
- SB 11 and 11.5bb, buttons Fold / Limp / All-in. "Bàn thật bạn còn raise nhỏ được; ở stack này lời giải không có cỡ đó." is followed by "Limp và **raise** của nhiều tay gần bằng EV: …". Show the second only when Raise is offered.

### V-4 minor: the opener's own rare raise is still played on
- `rareOpen` skips only the players who answer the open. By hand: CO 37.5bb raises 18.4 % and shoves 57.5 %, then is asked about the BB's 3-bet and his shove. Scan: "BTN đến đây với 9.3% số tay", 98o against a 3-bet.
- The 3-bettor's range answers that odd raising range. Fix: apply the same test when the hero is the opener.

### V-5 minor: small 4-bet below 22bb not named
- CO 37.5bb (BB 18bb) against a 3-bet to 6bb; BTN 56.5bb (SB 21.5bb) against 7bb: Fold / Call / All-in, no note. It is legal at a real table, though seldom used. Fix: show the note whenever a minimum 4-bet is less than all-in.

### V-6 minor: BB never folds against an open and a call, without a note
- BB 36.5bb, BTN open, SB call: "Defend 100.0%". The sentence that the model folds too little (`FOLDS_LITTLE_TEXT`) is only in Study. Add it to the drill.

## Replay and history
Replay of the J2o mistake (SB 23bb, ICM): same stacks, bounties, options and EVs, other suits. The second replay (BTN 61bb, 32o) came up with the same table; I did not answer it.

## Not checked
KO thường, satellites, other table sizes, final table, signed-in history, mistakes saved before this change, Soi hand (its code changed in this round), keyboard play. In ICM the equity / price comparison of V-2 was not counted, because the screen gives no single number there. The GTO Wizard figures are the ones quoted in PREFLOP.md; I did not open the article.
