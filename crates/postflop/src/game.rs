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
}

const EPS: f64 = 1e-9;

/// Largest regret / strategy buffer (entries) a game may need: 2 x f64 each, so 256 MiB. Checked while the tree is
/// built, before the solver allocates anything, so an oversized tree is rejected instead of exhausting wasm memory.
pub const MAX_BUFFER_LEN: usize = 16 * 1024 * 1024;
pub const ERR_TREE_TOO_LARGE: &str = "betting tree too large";

impl Config {
    pub fn validate(&self) -> Result<(), &'static str> {
        if !(self.pot > 0.0 && self.pot.is_finite()) {
            return Err("pot must be > 0");
        }
        if !(self.stack >= 0.0 && self.stack.is_finite()) {
            return Err("stack must be >= 0");
        }
        if self.board.len() != 5 {
            return Err("river solver needs 5 board cards");
        }
        for (i, &c) in self.board.iter().enumerate() {
            if c >= 52 || self.board[..i].contains(&c) {
                return Err("invalid or duplicate board card");
            }
        }
        for p in 0..2 {
            if self.ranges[p].len() != NUM_COMBOS {
                return Err("range must have 1326 weights");
            }
            if self.ranges[p].iter().any(|w| !(w.is_finite() && *w >= 0.0)) {
                return Err("range weights must be >= 0");
            }
            if self.bet_sizes[p].iter().chain(&self.raise_sizes[p]).any(|s| !(s.is_finite() && *s > 0.0)) {
                return Err("bet sizes must be > 0");
            }
        }
        if !(self.allin_threshold.is_finite() && self.allin_threshold >= 0.0) {
            return Err("allin threshold must be >= 0");
        }
        if self.max_raises > 8 {
            return Err("max raises must be <= 8");
        }
        Ok(())
    }
}

impl Game {
    pub fn new(cfg: Config) -> Result<Game, &'static str> {
        cfg.validate()?;
        let hands = [build_hands(&cfg, 0), build_hands(&cfg, 1)];
        if hands[0].cards.is_empty() || hands[1].cards.is_empty() {
            return Err("both ranges need at least one combo that does not touch the board");
        }
        let same = [same_index(&hands[0], &hands[1]), same_index(&hands[1], &hands[0])];
        let mut g = Game { cfg, nodes: Vec::new(), hands, same, buffer_len: 0 };
        g.build(0, [0.0, 0.0], 0, false);
        if g.buffer_len > MAX_BUFFER_LEN {
            return Err(ERR_TREE_TOO_LARGE);
        }
        if g.compatible_pairs() <= 0.0 {
            return Err("the two ranges have no compatible combos");
        }
        Ok(g)
    }

    /// Sum over compatible (hand0, hand1) pairs of w0 * w1: normaliser for root EVs.
    pub fn compatible_pairs(&self) -> f64 {
        let opp = &self.hands[1].weight;
        (0..self.hands[0].cards.len())
            .map(|h| self.hands[0].weight[h] * self.compat_sum(0, h, opp))
            .sum()
    }

    /// Sum of `reach` (indexed by the opponent's hands) over opponent combos that share no card
    /// with hand `h` of player `p`. O(opp hands); used outside the hot loop only.
    pub fn compat_sum(&self, p: usize, h: usize, reach: &[f64]) -> f64 {
        let (a, b) = self.hands[p].cards[h];
        let opp = &self.hands[1 - p].cards;
        (0..opp.len()).filter(|&o| {
            let (c, d) = opp[o];
            c != a && c != b && d != a && d != b
        }).map(|o| reach[o]).sum()
    }

    fn push(&mut self, n: Node) -> usize {
        self.nodes.push(n);
        self.nodes.len() - 1
    }

    /// Builds the subtree where `player` acts with contributions `x`. `raises` counts bets and
    /// raises so far; `checked` is true after OOP checked.
    fn build(&mut self, player: usize, x: [f64; 2], raises: u32, checked: bool) -> usize {
        if self.buffer_len > MAX_BUFFER_LEN {
            // already over the limit: stop expanding (Game::new rejects the game)
            return self.push(Node::Showdown { x });
        }
        let cfg = &self.cfg;
        let opp = 1 - player;
        let pot = cfg.pot + x[0] + x[1];
        let facing = x[opp] - x[player] > EPS;
        let max_to = cfg.stack; // both players start the river with the effective stack
        let mut actions: Vec<Action> = Vec::new();
        // A bet or raise that leaves less than `allin_threshold` x (pot after a call) behind is
        // turned into an all-in; sizes that land on the same amount are merged.
        let add = |kind: ActionKind, to: f64, actions: &mut Vec<Action>| {
            let (kind, to) = if max_to - to < cfg.allin_threshold * (cfg.pot + 2.0 * to) + EPS { (ActionKind::AllIn, max_to) } else { (kind, to) };
            if !actions.iter().any(|a| a.kind != ActionKind::Fold && (a.to - to).abs() < 1e-6) {
                actions.push(Action { kind, to });
            }
        };
        if facing {
            actions.push(Action { kind: ActionKind::Fold, to: x[player] });
            actions.push(Action { kind: ActionKind::Call, to: x[opp] });
            if x[opp] < max_to - EPS && raises < cfg.max_raises {
                let call_pot = cfg.pot + 2.0 * x[opp];
                for &s in &cfg.raise_sizes[player] {
                    add(ActionKind::Raise, (x[opp] + s * call_pot).min(max_to), &mut actions);
                }
                add(ActionKind::AllIn, max_to, &mut actions);
            }
        } else {
            actions.push(Action { kind: ActionKind::Check, to: x[player] });
            if max_to > x[player] + EPS {
                for &s in &cfg.bet_sizes[player] {
                    add(ActionKind::Bet, (x[player] + s * pot).min(max_to), &mut actions);
                }
                add(ActionKind::AllIn, max_to, &mut actions);
            }
        }
        let id = self.push(Node::Decision { player, x, actions: actions.clone(), children: Vec::new(), offset: self.buffer_len });
        self.buffer_len += actions.len() * self.hands[player].cards.len();
        let mut children = Vec::with_capacity(actions.len());
        for a in &actions {
            let child = match a.kind {
                ActionKind::Fold => self.push(Node::Fold { folder: player, x }),
                ActionKind::Call => {
                    let mut nx = x;
                    nx[player] = a.to;
                    self.push(Node::Showdown { x: nx })
                }
                ActionKind::Check => {
                    if player == 0 && !checked {
                        self.build(1, x, raises, true)
                    } else {
                        self.push(Node::Showdown { x })
                    }
                }
                ActionKind::Bet | ActionKind::Raise | ActionKind::AllIn => {
                    let mut nx = x;
                    nx[player] = a.to;
                    let r = if facing { raises + 1 } else { raises };
                    self.build(opp, nx, r, checked)
                }
            };
            children.push(child);
        }
        if let Node::Decision { children: c, .. } = &mut self.nodes[id] {
            *c = children;
        }
        id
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
    mine.cards.iter().map(|c| opp.cards.iter().position(|o| o == c)).collect()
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
