# Poker critic: the newly solved bot flops (btn40, co30, sb25, btn20)

**Verdict: the flops can ship; no new solves are needed before that. Fix three help sentences and cap one grade first.** The flop solves are
sound (all at most 0.3% pot exploitability) and a standard c-bet is almost never called a mistake. What is still wrong comes from the preflop
ranges: the BB never calls an open with a pocket pair and shoves too much, so its flop range has no sets and, at 20-25bb, almost no aces.

How: 280 files (30 per pot, 20 for limp and iso), old set `a55e78b85fe4ebc4` for comparison. Frequencies are weighted by combos with card
removal, averaged over flops; losses are % of the pot at the decision, as stored. Scripts: `qa/scripts/bf-{pre,pregrade,flops,types,grade,hand}.mts`.
"Published" = the GTO Wizard 40bb numbers fetched for `qa/reports/donk/poker-critic.md`; nothing was fetched now. *(judgement)* = my own knowledge.
Not covered: hu* files, the exploit grades of the flawed bots, live turn and river, the browser.

## The two old faults
| | Before | Now |
|---|---|---|
| BB donk, btn20 | 19% | **10%**: better; 20% on 763/863, 39% on 877, at most 7% on A/K-high. Plausible *(judgement)* |
| BB donk, btn40 / co30 | 3% / 7% | 3% / 4% (published at 40bb about 2%) |
| BB c-bet in 3-bet pots, btn40, A-high / K-high | 32% / 47% | **98% / 54%**: A-high cured |
| Same, co30, A-high / K-high / Q-J-high | 59% / 29% / 85% | **95%** / 43% / **38%**: Q-J-high is now too low |
| Same, btn20 (no old files) | - | A-high 63%, **K-high 16%**, Q-J-high 79%: K-high not cured |

"A/K-high" = unpaired flops, any size, all-in included. Only 4-8 flops per group.

## Findings

### P-1 (major) The BB's calling range has no pocket pairs, and at 20-25bb almost no aces
| BB in the raised pot | Pairs | Hands with an ace | BB all-in over the open | Common flats missing from the flop files* |
|---|---|---|---|---|
| btn40 | **0%** | 10% | 10.5% | 124 of 200 combos |
| co30 | **0%** | 13% | 14.2% | 108 of 200 |
| sb25 | 0.9% (AA) | 0.9% (AA) | 23.6% | 164 of 200 |
| btn20 | **0%** | **0%** | 25.5% | 176 of 200 |

*My list of 31 classes players often flat: 99-22, suited aces and broadways, T9s-65s, some offsuit aces and KQo / KJo.
- 77 at 40bb against a BTN 2.2x: all-in 100%, call 1.45bb behind. Real play: 22-77 mostly call at 40bb, and the BB shoves far less *(judgement)*.
- The preflop grade is already softened (call = Inaccuracy, or right). But a player who calls with 55 gets **no flop grade at all**, also when he
  flops a set. A BTN player never meets a set in the BB on an unpaired flop.
- Side effects: at btn20 the BTN c-bets 97% of A-high flops and the BB folds 56% there to 33%.
- Fix now (text): "Trong mô hình, BB không call open bằng đôi (all-in hoặc 3-bet), và ở 20-25bb gần như không call bằng Ax. Vì vậy bot BB không có set
  trên board không đôi, và flop không được chấm khi bạn call bằng các tay này."
- Later, **needs new solves**: put these flats into the flop solves with `EXTRA_WEIGHT` at the next rebuild (gives grades only); the real cure is B-49b.

### P-2 (major) Calling a small c-bet with top pair is a Mistake on some flops (new with these files)
- btn40, KcTd6c, BTN bets 33%: **KhJd call loses 13.0% = Mistake**, raise 100%. Every KJ combo there is graded so.
- btn40, share of top pairs with a good kicker whose call is Mistake or worse: 17% over all flops; 100% on K-T-6 and Q-9-4, 84% on J-T-5, 67% on K-Q-9. In the old
  files the check found no K-high or Q-high flop. co30: 10% of good-kicker top pairs.
- Real play: calling is a normal choice with KJ here; raising it every time is not *(judgement)*. Likely cause: P-1. With no sets, top pair is near the top of the BB's range.
- Fix (grading, no solves): in raised pots, BB facing the first flop c-bet, holding top pair or better: cap `call` at Inaccuracy, with a note "Mô hình raise nhiều hơn
  vì BB không có set; call là cách chơi bình thường".

### P-3 (major, text) "pot limp 50%" is false
`PlayBot.tsx`: the limped-pot files have 33% and 75% for both players. Fix: "pot limp 33% hoặc 75% (cả hai người)". Same error in `docs/BOTS.md`, B-46b ("both sides bet one size,
50 % pot") and the donk section ("both 50 % in a limped pot").

### P-4 (major, text) After limp, raise, call the SB leads 44% of the time; the help says nothing
- By board: QJ4 98%, Q96 99%, KQT 87%, A-high 10%, paired 5%. I would expect rare leads *(judgement)*.
- Cause: the SB calls the raise only with hands like Q5o, J9o, 98o (no ace, no pair; those go all-in or were raised first); the BB raises every offsuit hand from
  72o down to 32o plus strong hands. 38% raise + 10% all-in over a limp is too much *(judgement)*.
- Grading is safe: checking to the raiser is never a Mistake there (0.5% Inaccuracy).
- Fix: add "Ở pot SB limp rồi call raise, solver donk rất nhiều (khoảng 44%) vì range của mô hình; đừng học tần suất này."

### P-5 (major, text) "Hai cỡ c-bet 33% và 75% thường lời gần ngang nhau" is not true at every table
Share of hands whose 75% bet is graded Inaccuracy or worse: btn40 2.8%, co30 5.6%, sb25 6.3%, **btn20 22.9%, limp-raise pot 37.4%** (8.1% Mistake). At btn20 the solver uses 75% only 2% of the
time. Fix: add "ở 30-40bb"; then "Ở 20bb và ở pot SB limp rồi call raise, cỡ 33% tốt hơn rõ".

### P-6 (minor, text) Other sentences that no longer match
- "nó thích 3-bet hơn call với đôi tầm trung ở BB": now mostly **all-in** (77, 55, 22 at 98-100% at 40bb). Write "thích all-in hoặc 3-bet hơn call với mọi đôi ở BB".
- "Ở 20bb nó donk nhiều hơn, có lẽ nhiều hơn thực tế": now 10%. Write "Ở 20bb nó donk khoảng 10%".
- "Trong pot 3-bet, tần suất bet ... có thể khác thực tế": still needed. Add that at 20-30bb it bets K-high flops too little (and Q-J-high at 30bb).
- `docs/BOTS.md`: donk shares "co30 7 %, btn20 19 %" are now 4% and 10%; add iso 44%. Recheck its heads-up numbers and the `PlayMini.tsx` text when the hu files are done.

### P-7 (minor) SB first in at 25bb
Fold 31.5%, limp 26.1%, raise 22.9%, **all-in 19.6%** (AJo, A5s, 87s, 22). Real play limps much more and shoves less *(judgement)*. `deepJamBest` already warns when all-in is best. No action here (B-49b).

## What is right
| | btn40 | co30 | btn20 | sb25 |
|---|---|---|---|---|
| C-bet of the raiser, any size | 72% (published about 75%, was 62%) | 74% | 77% | 82% |
| Other player vs 33%: fold / call / raise | 45 / 36 / 19 | 49 / 30 / 21 | 52 / 31 / 17 | 29 / 64 / 7 |
| 33% c-bet graded Inaccuracy+ / Mistake+ | 1.1 / 0.0% | 0.5 / 0.1% | 0.6 / 0.0% | 0.8 / 0.0% |

- 3-bet pots, 33% c-bet of the 3-bettor: Mistake or worse 0.0 / 2.4 / 0.7 / 0.3% (btn40, co30, btn20, sb25). So the odd frequencies of the table above hardly touch the grades.
- BB checking to the raiser: 0.0% wrong at btn40, co30, btn20.
- By hand, btn40: sets and two pair always bet; overpairs bet 87%; good top pairs 90%; second pairs and underpairs check about half; flush draws bet 88%, air 81%. On A-8-2 AA bets (check loses 22%).
  Against 33%: flush draws and open-enders raise about half, second and bottom pairs call 88%, air folds 91%. Normal.
- Limped pot: SB leads 31%, BB bets 46% after a check. Plausible *(judgement)*.
- Boards read by hand: KcTd6c, Ac8d2h (btn40), JcTd7d (co30 3-bet), QcJd4h (sb25 limp-raise), Ac9d3h (btn20).
