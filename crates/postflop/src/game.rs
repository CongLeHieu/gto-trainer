//! Heads-up turn + river game: config, betting tree and the two players' hand lists.
//!
//! Player 0 = OOP (acts first on every street), player 1 = IP. Chip amounts are in bb. `pot` is the pot at the start
//! of the first street solved (the turn for a 4-card board, the river for a 5-card board) and `stack` the effective
//! stack behind at that point; `x[p]` is what player p has put in since then, over both streets.
//!
//! A 4-card board ends the turn betting in a chance node that deals each of the 48 unseen river cards, each followed
//! by its own river betting tree (or a showdown when the players are all-in). Hand lists stay the turn's for the whole
//! tree; hands holding the river card are simply absent (reach 0) below that card's chance branch.

use crate::eval::evaluate;

pub const NUM_COMBOS: usize = 1326;

/// Index of the two-card combo {a, b} (a != b) in the canonical 1326 order:
/// for a in 0..52, for b in a+1..52. `src/lib/postflop/postflop.ts` uses the same order.
pub fn combo_index(a: u8, b: u8) -> usize {
    let (a, b) = if a < b { (a as usize, b as usize) } else { (b as usize, a as usize) };
    // combos before row a: sum_{i<a} (51 - i)
    a * (103 - a) / 2 + (b - a - 1)
}

pub fn combo_cards(idx: usize) -> (u8, u8) {
    let mut i = idx;
    for a in 0..52u8 {
        let row = 51 - a as usize;
        if i < row {
            return (a, a + 1 + i as u8);
        }
        i -= row;
    }
    panic!("combo index out of range");
}

#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    pub pot: f64,
    pub stack: f64,
    /// 4 cards (turn + river) or 5 cards (river only).
    pub board: Vec<u8>,
    /// Bet sizes (same on both streets) as fractions of the pot, per player (index 0 = OOP, 1 = IP).
    pub bet_sizes: [Vec<f64>; 2],
    /// Raise sizes as fractions of the pot after calling, per player.
    pub raise_sizes: [Vec<f64>; 2],
    /// A bet or raise that would leave less than this fraction of the pot behind becomes all-in.
    pub allin_threshold: f64,
    /// Maximum number of raises after the first bet of a street (0 = bet/call/fold only).
    pub max_raises: u32,
    /// Add an all-in to every bet / raise decision (sizes that reach the stack are all-in anyway).
    pub add_allin: bool,
    /// Range weights in [0, 1] over the 1326 combos, per player.
    pub ranges: [Vec<f64>; 2],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ActionKind {
    Fold = 0,
    Check = 1,
    Call = 2,
    Bet = 3,
    Raise = 4,
    AllIn = 5,
}

#[derive(Clone, Copy, Debug)]
pub struct Action {
    pub kind: ActionKind,
    /// Total contribution of the actor since the start of the solve after this action (bb).
    pub to: f64,
}

#[derive(Clone, Debug)]
pub enum Node {
    Decision {
        player: usize,
        x: [f64; 2],
        actions: Vec<Action>,
        children: Vec<usize>,
        /// Offset of this node's [action][hand] block in the regret / strategy buffers.
        offset: usize,
    },
    Fold { folder: usize, x: [f64; 2] },
    /// `slot`: which river the hands are compared on (`Hands::strength`).
    Showdown { x: [f64; 2], slot: usize },
    /// Deals the river: `children[k]` follows river card `cards[k]` (every card not on the board).
    Chance { x: [f64; 2], cards: Vec<u8>, children: Vec<usize> },
}

/// Strength slot of a 5-card board (no river dealt by the solver); a turn game uses the river card (0..52) as slot.
pub const FULL_BOARD: usize = 52;

pub struct Hands {
    pub cards: Vec<(u8, u8)>,
    pub weight: Vec<f64>,
    /// `strength[slot][hand]`: 7-card score on the river of `slot` (0 for a hand holding that river card). Empty for
    /// a slot the game never shows down on.
    ///
    /// Invariant (QA P4-1 R-6): a hand holding river card c cannot exist below c's chance branch. Its reach there is 0,
    /// but `Solver::terminal` still gives it values (it is missing from `order[c]` yet counted in `compat_totals`), so
    /// its regrets at river nodes are meaningless. Nothing reads them: chance nodes zero those values before summing,
    /// its strategy sum stays 0 (exported as uniform), and the UI's reach removes it. A per-hand river view must
    /// filter such hands out too.
    pub strength: Vec<Vec<u32>>,
    /// `order[slot]`: indices of the hands that exist on that river, by ascending strength.
    pub order: Vec<Vec<usize>>,
    /// `with_card[c]`: indices of the hands holding card c.
    pub with_card: Vec<Vec<usize>>,
}

pub struct Game {
    pub cfg: Config,
    pub nodes: Vec<Node>,
    pub hands: [Hands; 2],
    /// For each hand of player p, the index of the same combo in the opponent's list.
    pub same: [Vec<Option<usize>>; 2],
    /// Total size of the regret / strategy buffers.
    pub buffer_len: usize,
    /// Sum over compatible (OOP hand, IP hand) pairs of w0 * w1: normaliser for root EVs.
    pub compatible_pairs: f64,
    /// Showdown slots: `[FULL_BOARD]` on a 5-card board, else the river cards a chance node deals (every card not on
    /// the board).
    pub slots: Vec<usize>,
}

const EPS: f64 = 1e-9;

/// Largest regret / strategy buffer (entries) a game may need: the solver keeps 2 x f32 per entry (128 MiB at the cap).
/// Checked while the tree is built, before the solver allocates anything.
pub const MAX_BUFFER_LEN: usize = 16 * 1024 * 1024;

/// Largest tree (nodes of every kind). The buffer cap alone does not bound the tree: with narrow ranges a decision node
/// costs few entries, and folds, showdowns and chance nodes cost none, so a deep-stacked spot could build over a million
/// nodes, whose export (`5 x nodes + 3 x edges` f64, about 70 MiB at 1.1M nodes) is then copied into JS and decoded on
/// the main thread (QA P4-1 R-2). At this cap the node table is about 25 MiB and the export about 7 MiB. Together the
/// two caps keep a worker's wasm memory under about 200 MiB (wasm memory never shrinks).
pub const MAX_NODES: usize = 200_000;

/// Why a game cannot be built. The discriminant is the code `pf_last_error` reports to JS
/// (`src/lib/postflop/postflop.ts` maps it to a Vietnamese message).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum GameError {
    /// Malformed input buffer (length, version, non-integer counts).
    Input = 1,
    /// Pot, stack, threshold, sizes or raise cap out of range.
    Settings = 2,
    /// Board not 4 or 5 distinct cards.
    Board = 3,
    /// A range is empty once board-blocked combos are removed, or the two ranges never coexist.
    Ranges = 4,
    /// Betting tree over MAX_BUFFER_LEN entries or MAX_NODES nodes.
    TreeTooLarge = 5,
}

impl Config {
    pub fn validate(&self) -> Result<(), GameError> {
        use GameError::*;
        if !(self.pot > 0.0 && self.pot.is_finite() && self.stack >= 0.0 && self.stack.is_finite()) {
            return Err(Settings);
        }
        if !(4..=5).contains(&self.board.len()) || self.board.iter().enumerate().any(|(i, &c)| c >= 52 || self.board[..i].contains(&c)) {
            return Err(Board);
        }
        for p in 0..2 {
            if self.ranges[p].len() != NUM_COMBOS || self.ranges[p].iter().any(|w| !(w.is_finite() && *w >= 0.0)) {
                return Err(Ranges);
            }
            let sizes = &self.bet_sizes[p];
            if sizes.len() > 8 || self.raise_sizes[p].len() > 8 || sizes.iter().chain(&self.raise_sizes[p]).any(|s| !(s.is_finite() && *s > 0.0)) {
                return Err(Settings);
            }
        }
        if !(self.allin_threshold.is_finite() && self.allin_threshold >= 0.0) || self.max_raises > 8 {
            return Err(Settings);
        }
        Ok(())
    }
}

impl Game {
    pub fn new(cfg: Config) -> Result<Game, GameError> {
        cfg.validate()?;
        let slots: Vec<usize> = if cfg.board.len() == 5 { vec![FULL_BOARD] } else { (0..52).filter(|&c| !cfg.board.contains(&(c as u8))).collect() };
        let hands = [build_hands(&cfg, 0, &slots), build_hands(&cfg, 1, &slots)];
        if hands[0].cards.is_empty() || hands[1].cards.is_empty() {
            return Err(GameError::Ranges);
        }
        let same = [same_index(&hands[0], &hands[1]), same_index(&hands[1], &hands[0])];
        let mut g = Game { cfg, nodes: Vec::new(), hands, same, buffer_len: 0, compatible_pairs: 0.0, slots };
        let slot = (g.cfg.board.len() == 5).then_some(FULL_BOARD);
        g.build(0, [0.0, 0.0], 0, slot)?;
        let w0 = &g.hands[0].weight;
        g.compatible_pairs = g.compat_totals(0, &g.hands[1].weight).iter().zip(w0).map(|(t, w)| t * w).sum();
        if g.compatible_pairs <= 0.0 {
            return Err(GameError::Ranges);
        }
        Ok(g)
    }

    /// For each hand of `t`: total of `opp` (indexed by the opponent's hands) over opponent combos that share no card
    /// with it. O(hands) with per-card sums; the identical combo is subtracted twice, so it is added back once.
    pub fn compat_totals(&self, t: usize, opp: &[f64]) -> Vec<f64> {
        let mut sums = CardSums::default();
        for (i, &c) in self.hands[1 - t].cards.iter().enumerate() {
            sums.add(c, opp[i]);
        }
        self.hands[t]
            .cards
            .iter()
            .enumerate()
            .map(|(h, &c)| sums.compatible(c) + self.same[t][h].map_or(0.0, |j| opp[j]))
            .collect()
    }

    fn push(&mut self, n: Node) -> Result<usize, GameError> {
        if self.nodes.len() >= MAX_NODES {
            return Err(GameError::TreeTooLarge);
        }
        self.nodes.push(n);
        Ok(self.nodes.len() - 1)
    }

    /// Actions of `player` with contributions `x`. Bet / raise amounts are snapped to all-in when they would
    /// leave less than `allin_threshold` x (pot after a call) behind, then de-duplicated; the kind follows the amount.
    fn actions(&self, player: usize, x: [f64; 2], raises: u32) -> Vec<Action> {
        let cfg = &self.cfg;
        let opp = 1 - player;
        let max_to = cfg.stack; // both players start with the effective stack
        let facing = x[opp] - x[player] > EPS;
        let mut actions = Vec::new();
        let (amounts, aggressive): (Vec<f64>, ActionKind) = if facing {
            actions.push(Action { kind: ActionKind::Fold, to: x[player] });
            actions.push(Action { kind: ActionKind::Call, to: x[opp] });
            if x[opp] >= max_to - EPS || raises >= cfg.max_raises {
                return actions;
            }
            let call_pot = cfg.pot + 2.0 * x[opp];
            // a raise must at least match the size of the bet or raise it answers (no-limit min-raise)
            let min_to = x[opp] + (x[opp] - x[player]);
            (cfg.raise_sizes[player].iter().map(|s| (x[opp] + s * call_pot).max(min_to)).collect(), ActionKind::Raise)
        } else {
            actions.push(Action { kind: ActionKind::Check, to: x[player] });
            if max_to <= x[player] + EPS {
                return actions;
            }
            let pot = cfg.pot + x[0] + x[1];
            (cfg.bet_sizes[player].iter().map(|s| x[player] + s * pot).collect(), ActionKind::Bet)
        };
        let mut tos: Vec<f64> = amounts
            .into_iter()
            .map(|to| if max_to - to < cfg.allin_threshold * (cfg.pot + 2.0 * to) + EPS { max_to } else { to })
            .chain(cfg.add_allin.then_some(max_to))
            .collect();
        tos.sort_by(f64::total_cmp);
        tos.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
        actions.extend(tos.into_iter().map(|to| Action { kind: if to >= max_to - EPS { ActionKind::AllIn } else { aggressive }, to }));
        actions
    }

    /// Builds the subtree where `player` acts with contributions `x`; `raises` counts raises after the street's first
    /// bet; `slot` is the river being played (None while on the turn).
    fn build(&mut self, player: usize, x: [f64; 2], raises: u32, slot: Option<usize>) -> Result<usize, GameError> {
        let actions = self.actions(player, x, raises);
        let id = self.push(Node::Decision { player, x, actions: actions.clone(), children: Vec::new(), offset: self.buffer_len })?;
        self.buffer_len += actions.len() * self.hands[player].cards.len();
        if self.buffer_len > MAX_BUFFER_LEN {
            return Err(GameError::TreeTooLarge);
        }
        let mut children = Vec::with_capacity(actions.len());
        for a in &actions {
            let mut nx = x;
            nx[player] = a.to;
            children.push(match a.kind {
                ActionKind::Fold => self.push(Node::Fold { folder: player, x })?,
                ActionKind::Call => self.end_street(nx, slot)?,
                // only OOP's first action of a street can be a check that passes the action to IP
                ActionKind::Check if player == 0 => self.build(1, x, raises, slot)?,
                ActionKind::Check => self.end_street(x, slot)?,
                ActionKind::Bet => self.build(1 - player, nx, raises, slot)?,
                ActionKind::Raise | ActionKind::AllIn => {
                    let facing = x[1 - player] > x[player] + EPS;
                    self.build(1 - player, nx, raises + facing as u32, slot)?
                }
            });
        }
        if let Node::Decision { children: c, .. } = &mut self.nodes[id] {
            *c = children;
        }
        Ok(id)
    }

    /// The betting of a street closed with equal contributions `x`: showdown on the river, else deal the river.
    fn end_street(&mut self, x: [f64; 2], slot: Option<usize>) -> Result<usize, GameError> {
        if let Some(slot) = slot {
            return self.push(Node::Showdown { x, slot });
        }
        let cards: Vec<u8> = self.slots.iter().map(|&c| c as u8).collect();
        let id = self.push(Node::Chance { x, cards: cards.clone(), children: Vec::new() })?;
        let all_in = x[0] >= self.cfg.stack - EPS;
        let mut children = Vec::with_capacity(cards.len());
        for &c in &cards {
            let slot = c as usize;
            children.push(if all_in { self.push(Node::Showdown { x, slot })? } else { self.build(0, x, 0, Some(slot))? });
        }
        if let Node::Chance { children: ch, .. } = &mut self.nodes[id] {
            *ch = children;
        }
        Ok(id)
    }

    /// Chance probability of each river card given both players' hands: 1 / (52 - 4 board - 4 hole cards).
    pub fn river_prob(&self) -> f64 {
        1.0 / (52 - self.cfg.board.len() - 4) as f64
    }
}

/// Reach summed overall and per card, for card-removal-exact sums over compatible opponent combos.
pub struct CardSums {
    card: [f64; 52],
    sum: f64,
}

impl Default for CardSums {
    fn default() -> Self {
        CardSums { card: [0.0; 52], sum: 0.0 }
    }
}

impl CardSums {
    pub fn add(&mut self, (a, b): (u8, u8), r: f64) {
        self.card[a as usize] += r;
        self.card[b as usize] += r;
        self.sum += r;
    }
    /// Sum over added combos sharing no card with (a, b), except that an identical combo is counted −1 times.
    pub fn compatible(&self, (a, b): (u8, u8)) -> f64 {
        self.sum - self.card[a as usize] - self.card[b as usize]
    }
}

fn build_hands(cfg: &Config, p: usize, slots: &[usize]) -> Hands {
    let mut cards = Vec::new();
    let mut weight = Vec::new();
    for idx in 0..NUM_COMBOS {
        let w = cfg.ranges[p][idx].min(1.0);
        if w <= 0.0 {
            continue;
        }
        let (a, b) = combo_cards(idx);
        if cfg.board.contains(&a) || cfg.board.contains(&b) {
            continue;
        }
        cards.push((a, b));
        weight.push(w);
    }
    let mut with_card = vec![Vec::new(); 52];
    for (h, &(a, b)) in cards.iter().enumerate() {
        with_card[a as usize].push(h);
        with_card[b as usize].push(h);
    }
    let mut strength = vec![Vec::new(); FULL_BOARD + 1];
    let mut order = vec![Vec::new(); FULL_BOARD + 1];
    let mut seven = [0u8; 7];
    seven[..cfg.board.len()].copy_from_slice(&cfg.board);
    for &slot in slots {
        if slot != FULL_BOARD {
            seven[4] = slot as u8;
        }
        let s: Vec<u32> = cards
            .iter()
            .map(|&(a, b)| {
                if a as usize == slot || b as usize == slot {
                    return 0;
                }
                seven[5] = a;
                seven[6] = b;
                evaluate(&seven)
            })
            .collect();
        // no card is FULL_BOARD, so on a 5-card board every hand is kept
        let mut o: Vec<usize> = (0..cards.len()).filter(|&h| cards[h].0 as usize != slot && cards[h].1 as usize != slot).collect();
        o.sort_by_key(|&h| s[h]);
        strength[slot] = s;
        order[slot] = o;
    }
    Hands { cards, weight, strength, order, with_card }
}

fn same_index(mine: &Hands, opp: &Hands) -> Vec<Option<usize>> {
    let mut at = vec![None; NUM_COMBOS];
    for (j, &(a, b)) in opp.cards.iter().enumerate() {
        at[combo_index(a, b)] = Some(j);
    }
    mine.cards.iter().map(|&(a, b)| at[combo_index(a, b)]).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combo_index_roundtrip() {
        let mut i = 0;
        for a in 0..52u8 {
            for b in a + 1..52 {
                assert_eq!(combo_index(a, b), i);
                assert_eq!(combo_index(b, a), i);
                assert_eq!(combo_cards(i), (a, b));
                i += 1;
            }
        }
        assert_eq!(i, NUM_COMBOS);
    }
}
