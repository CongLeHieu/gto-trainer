//! Heads-up river game: config, betting tree and the two players' hand lists.
//!
//! Player 0 = OOP (acts first), player 1 = IP. Chip amounts are in bb. `pot` is the pot at the
//! start of the river and `stack` the effective stack behind; `x[p]` is what player p has put in
//! on the river so far.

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
    pub board: Vec<u8>,
    /// Bet sizes as fractions of the pot, per player (index 0 = OOP, 1 = IP).
    pub bet_sizes: [Vec<f64>; 2],
    /// Raise sizes as fractions of the pot after calling, per player.
    pub raise_sizes: [Vec<f64>; 2],
    /// A bet or raise that would leave less than this fraction of the pot behind becomes all-in.
    pub allin_threshold: f64,
    /// Maximum number of raises after the first bet (0 = bet/call/fold only).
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
    /// Total river contribution of the actor after this action (bb).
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
    Showdown { x: [f64; 2] },
}

pub struct Hands {
    pub cards: Vec<(u8, u8)>,
    pub weight: Vec<f64>,
    pub strength: Vec<u32>,
    /// Hand indices sorted by ascending strength.
    pub order: Vec<usize>,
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
}

const EPS: f64 = 1e-9;

/// Largest regret / strategy buffer (entries) a game may need. The solver keeps 2 x f64 per entry (64 MiB) and the
/// export about as much again, and wasm memory never shrinks, so this keeps a browser worker under ~200 MiB. Checked
/// while the tree is built, before the solver allocates anything.
pub const MAX_BUFFER_LEN: usize = 4 * 1024 * 1024;

/// Why a game cannot be built. The discriminant is the code `pf_last_error` reports to JS
/// (`src/lib/postflop/postflop.ts` maps it to a Vietnamese message).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum GameError {
    /// Malformed input buffer (length, version, non-integer counts).
    Input = 1,
    /// Pot, stack, threshold, sizes or raise cap out of range.
    Settings = 2,
    /// Board not 5 distinct cards.
    Board = 3,
    /// A range is empty once board-blocked combos are removed, or the two ranges never coexist.
    Ranges = 4,
    /// Betting tree over MAX_BUFFER_LEN.
    TreeTooLarge = 5,
}

impl Config {
    pub fn validate(&self) -> Result<(), GameError> {
        use GameError::*;
        if !(self.pot > 0.0 && self.pot.is_finite() && self.stack >= 0.0 && self.stack.is_finite()) {
            return Err(Settings);
        }
        if self.board.len() != 5 || self.board.iter().enumerate().any(|(i, &c)| c >= 52 || self.board[..i].contains(&c)) {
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
        let hands = [build_hands(&cfg, 0), build_hands(&cfg, 1)];
        if hands[0].cards.is_empty() || hands[1].cards.is_empty() {
            return Err(GameError::Ranges);
        }
        let same = [same_index(&hands[0], &hands[1]), same_index(&hands[1], &hands[0])];
        let mut g = Game { cfg, nodes: Vec::new(), hands, same, buffer_len: 0, compatible_pairs: 0.0 };
        g.build(0, [0.0, 0.0], 0)?;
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

    fn push(&mut self, n: Node) -> usize {
        self.nodes.push(n);
        self.nodes.len() - 1
    }

    /// Actions of `player` with river contributions `x`. Bet / raise amounts are snapped to all-in when they would
    /// leave less than `allin_threshold` x (pot after a call) behind, then de-duplicated; the kind follows the amount.
    fn actions(&self, player: usize, x: [f64; 2], raises: u32) -> Vec<Action> {
        let cfg = &self.cfg;
        let opp = 1 - player;
        let max_to = cfg.stack; // both players start the river with the effective stack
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

    /// Builds the subtree where `player` acts with contributions `x`; `raises` counts raises after the first bet.
    fn build(&mut self, player: usize, x: [f64; 2], raises: u32) -> Result<usize, GameError> {
        let actions = self.actions(player, x, raises);
        let id = self.push(Node::Decision { player, x, actions: actions.clone(), children: Vec::new(), offset: self.buffer_len });
        self.buffer_len += actions.len() * self.hands[player].cards.len();
        if self.buffer_len > MAX_BUFFER_LEN {
            return Err(GameError::TreeTooLarge);
        }
        let mut children = Vec::with_capacity(actions.len());
        for a in &actions {
            let mut nx = x;
            nx[player] = a.to;
            children.push(match a.kind {
                ActionKind::Fold => self.push(Node::Fold { folder: player, x }),
                ActionKind::Call => self.push(Node::Showdown { x: nx }),
                // only OOP's first action can be a check that passes the turn to IP
                ActionKind::Check if player == 0 => self.build(1, x, raises)?,
                ActionKind::Check => self.push(Node::Showdown { x }),
                ActionKind::Bet => self.build(1 - player, nx, raises)?,
                ActionKind::Raise | ActionKind::AllIn => {
                    let facing = x[1 - player] > x[player] + EPS;
                    self.build(1 - player, nx, raises + facing as u32)?
                }
            });
        }
        if let Node::Decision { children: c, .. } = &mut self.nodes[id] {
            *c = children;
        }
        Ok(id)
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

fn build_hands(cfg: &Config, p: usize) -> Hands {
    let mut cards = Vec::new();
    let mut weight = Vec::new();
    let mut strength = Vec::new();
    let mut seven = [0u8; 7];
    seven[..5].copy_from_slice(&cfg.board);
    for idx in 0..NUM_COMBOS {
        let w = cfg.ranges[p][idx].min(1.0);
        if w <= 0.0 {
            continue;
        }
        let (a, b) = combo_cards(idx);
        if cfg.board.contains(&a) || cfg.board.contains(&b) {
            continue;
        }
        seven[5] = a;
        seven[6] = b;
        cards.push((a, b));
        weight.push(w);
        strength.push(evaluate(&seven));
    }
    let mut order: Vec<usize> = (0..cards.len()).collect();
    order.sort_by_key(|&h| strength[h]);
    Hands { cards, weight, strength, order }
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
