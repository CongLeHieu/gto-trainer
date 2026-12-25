# T-11c poker critic: the unnamed opponent

Method: read hidden.ts, playHand.ts (`odds`), bots.ts, skew.ts, PlayHidden.tsx; played every type on the same seeds in Node with
`qa/scripts/play-hidden-evidence.mts` (live solves capped at 40 iterations), then drew sessions from those hands with
`qa/scripts/play-hidden-stats.mts`. Pools are small (hands per type: btn40 active 89, btn40 passive 48, sb25 active 65, btn40 opener 26)
and sessions resample them, so percentages are good to about +-10 points. "Active" 3-bets, bets and raises about 60 % of the
time it can; "passive" opens, but never 3-bets, bets or raises after that. btn20 and co30 were not simulated.

## Answers
- **Likelihoods per decision: right.** Every type is given the same solver base (line guard included) with its own skew, and hole cards, board and
  the open do not depend on the type, so the product over decisions is the right likelihood. Calibration (btn40 active, 20 hands),
  stated -> observed: 0.29 -> 0.29, 0.50 -> 0.49, 0.70 -> 0.69, 0.97 -> 0.96.
- **Leaks before the guess: none that a player can use.** On identical lines the hidden page showed the same numbers as against the GTO bot up
  to solve noise (5 grade differences in about 940 such hands). The preflop exploit takes 90-210 ms in Node, for the
  folder and light 3-bet caller only, once per page and seat: masked by loading. The type is in localStorage (devtools only).
- **Notes: right weaknesses, mostly fair baseline** (P-3, P-4). GTO bot, btn40 active, done / expected: 16/16.5, 8/9.4, 17/17.8, 4/5.1, 2/2.6, 4/3.4, 8/8.7.
  Each weakness shows in its own row: light caller 17 calls against 9.4; floater 8 against 2.6 on the flop and 22 against 11.7 later; bluffer 20 against 9.9;
  station 10 folds against 19.8; folder 22 folds to the open against 16.5.
- **Advice: not always honest**: P-1 and P-2.

## Findings

### P-1 (major) A wrong guess can get a false verdict
`Answer` in PlayHidden.tsx compares only the guessed and the true type.
- **Exact tie** goes to the else branch: "Những ván đã chơi nghiêng về đáp án hơn là về kiểu bạn đoán", though the hands say nothing.
  GTO, bluffer, floater and station play the same before the flop, so this is common. Share of (type, wrong guess) pairs that tie: 59 % after 1 hand,
  23 % after 3 (btn40 active); 24 % still after 20 hands with the passive player.
- **"Có lý" for an unlikely type**: a guess at 2 % is called reasonable if the true type is at 1 % and a third at 90 %. After 20 hands
  on btn40 active, 26 % of the guesses called reasonable had under half the probability of the top type (27 % on sb25).
- "bot chưa để lộ kiểu thật" can stand right above a list of moments that gave it away.

Fix: put the verdict in hidden.ts with tests, three cases: (a) guess within a small margin of the true type: "Các ván đã chơi chưa phân biệt được
hai kiểu này"; (b) guess at least about half as likely as the top type and more likely than the true one: "Đoán như vậy là có lý: những ván đã chơi
giống kiểu bạn đoán hơn"; (c) otherwise: the hands pointed elsewhere, name the top type. Drop "bot chưa để lộ kiểu thật".

### P-2 (major) "Đã đủ ván để đoán có cơ sở" depends on how the player plays, and the page does not say so
Most likely type is the right one after 20 hands, for an observer who knows every frequency:

| Table, player | 10 hands | 20 | 40 |
|---|---|---|---|
| btn40 active | 66 % | 84 % | 95 % |
| btn40 active, opener seat | 74 % | 87 % | 94 % |
| sb25 active | 47 % | 64 % | 80 % |
| btn40 passive | 29 % | 37 % | 44 % |

The first row confirms the claim in BOTS.md; it does not carry over to other tables or a passive player. A player who never bets or 3-bets cannot
see the station or the light caller at all: there GTO, station and light caller had identical notes. The named light caller tells the player to
3-bet; the hidden mode lists that type without the hint.

Fix: count evidence, not hands. Say "đủ" only when the decisive situations have come up (for example at least 8 bot answers to a bet and, if the light
caller is possible, 3 answers to a 3-bet); else name what is missing: "Bạn chưa 3-bet lần nào: chưa thể biết bot có call 3-bet nhẹ không". At the least, replace
the sentence by "Muốn đọc được đối thủ, hãy bet, raise và 3-bet đủ nhiều; có lúc check để xem bot có bluff không", and suggest about 40 hands at sb25.
This hint names no type, so it leaks nothing.

### P-3 (minor) The baseline is the raw solver frequency, not what the GTO bot plays
On thin lines or rough solves the bot keeps to its good actions; `odds` follows that, `solver` (so `expected`) does not. The two differ by more than 0.05 in
56 of 868 postflop choices on btn40 active (6 %), 19 of 402 on sb25, e.g. solver 0.47 / GTO bot 1.00. My 40-iteration cap may inflate this.
In those spots even the GTO bot drifts from its own baseline, and the notes can disagree with the evidence.
Fix: record the GTO bot's frequencies for the decision (from the same `base` as `odds`) and sum those; or leave guarded decisions out of the notes.

### P-4 (minor) Notes miss the answer to a 3-bet shove
Folder and light caller are both skewed at `vsResponderJam`, but `stepsOf` marks it 'other' (it needs kind 'raise'), so it is in no row, though the evidence counts it.
Fix: add a row "Open, bị 3-bet all-in thì call". Keep it apart from the 3-bet row: the light caller moves 15 % there, not 60 %.

### P-5 (minor) "Tay yếu" is not the same as the review's "bluff", nor defined
Notes use 40 % on every street; the review tags a river bet as "bluff" under 50 %. A river bet at 45 % is tagged bluff but missing from the bluff row.
The text also omits what the equity is against. The 40 % is right for the notes, as the flaw applies there.
Fix: "Tay yếu: dưới 40% equity so với cả range của bạn ở đầu vòng cược (nhãn bluff ở river dùng mốc 50%)".

### P-6 (minor) "Lệch một hai lần có thể chỉ là ngẫu nhiên" is a fixed rule for rows of any size
With the GTO bot at 20 hands, some row was 2 or more off in 5 % of sessions (btn40 active), 14 % (sb25) and 30 % (btn40 passive).
Fix: show the spread from sum p(1-p), or mark a row only beyond about 2 standard deviations.

### P-7 (minor) Tells and the exploit loss need context
- "Kiểu này làm vậy X% số lần" is for that exact hand and spot. Say "Với đúng tay này trong tình huống đó, ...".
- "so với cách khai thác tốt nhất" charges the player with not exploiting a type they did not know. Add "(nếu biết trước kiểu của bot)".
- A right guess gets "Đúng rồi" whatever the evidence. When its probability is low, say that luck helped.

## Ideas
- After the answer, one line on how to exploit the type (from the T-11b table), before "Luyện tiếp với bot này".
- Let the player give a confidence with the guess and score it against the computed probability: trains reading, not luck.
- For a wrong guess, list the hands that separate the guessed type from the true one, not only the true one from GTO.
