//! Heads-up flop + turn + river game: config, betting tree and the two players' hand lists.
//!
//! Player 0 = OOP (acts first on every street), player 1 = IP. Chip amounts are in bb. `pot` is the pot at the start
//! of the first street solved (flop, turn or river for a board of 3, 4 or 5 cards) and `stack` the effective stack
//! behind at that point; `x[p]` is what player p has put in since then, over all streets.
//!
//! The betting of a street that is not the river ends in a chance node that deals every unseen card, each followed by
//! its own betting tree. A called all-in ends in a runout node: the remaining cards are dealt without more play. Hand
//! lists stay the first street's for the whole tree; hands holding a dealt card are simply absent (reach 0) below it.
//!
//! Suit isomorphism: when a suit permutation maps the board (first street's cards as a set, later cards one by one) and
//! both ranges onto themselves, the cards it maps onto each other have the same subtree up to that permutation. Only
//! the first of them is built; the others point to it and carry the permutation (`Edge::perm`).

use std::sync::atomic::{AtomicBool, Ordering};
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

/// Betting options of one street.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct StreetSizes {
    /// Bet sizes as fractions of the pot, per player (index 0 = OOP, 1 = IP).
    pub bets: [Vec<f64>; 2],
    /// Raise sizes as fractions of the pot after calling, per player.
    pub raises: [Vec<f64>; 2],
    /// Maximum number of raises after the first bet of the street (0 = bet / call / fold only).
    pub max_raises: u32,
    /// Whether the last raise allowed can still be answered with an all-in.
    pub last_allin: bool,
}

pub const FLOP: usize = 0;
pub const RIVER: usize = 2;

/// What a player's result is worth when chips are not money (ICM, bounties). A result is counted like the payoffs: chips won since the
/// start of the solve, the pot belonging to nobody, from -stack to pot + stack.
#[derive(Clone, Debug, PartialEq)]
pub struct Utility {
    /// Worth of evenly spaced results from -stack to pot + stack, read by interpolation (at least 2).
    pub table: Vec<f64>,
    /// Worth of losing the whole stack and of winning the opponent's: a bounty is won only there.
    pub ends: [f64; 2],
}

#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    pub pot: f64,
    pub stack: f64,
    /// 3 cards (flop + turn + river), 4 (turn + river) or 5 (river only).
    pub board: Vec<u8>,
    /// Flop, turn, river. Streets before the first one solved are ignored.
    pub streets: [StreetSizes; 3],
    /// A bet or raise that would leave less than this fraction of the pot behind becomes all-in.
    pub allin_threshold: f64,
    /// Add an all-in to every bet / raise decision (sizes that reach the stack are all-in anyway).
    pub add_allin: bool,
    /// Whether OOP may lead into the previous street's aggressor. When false OOP only checks there; it still bets after
    /// its own aggression or a street checked through.
    pub donk: bool,
    /// Whether OOP made the last bet or raise before the first street solved (else IP counts as that aggressor).
    pub oop_raised: bool,
    /// Range weights in [0, 1] over the 1326 combos, per player.
    pub ranges: [Vec<f64>; 2],
    /// None: chips (every result is worth itself).
    pub utility: Option<[Utility; 2]>,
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

/// A slice of `Game::edges` (decision nodes) or `Game::deals` (chance nodes).
#[derive(Clone, Copy, Debug)]
pub struct Span {
    start: u32,
    len: u32,
}

impl Span {
    fn range(self) -> std::ops::Range<usize> {
        self.start as usize..(self.start + self.len) as usize
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Edge {
    pub action: Action,
    pub child: u32,
}

/// One card of a chance node. Cards with the same subtree up to a suit permutation follow each other: the first one
/// (`perm` 0, the identity) owns `child`, the next ones share it.
#[derive(Clone, Copy, Debug)]
pub struct Deal {
    pub card: u8,
    /// Index in `Game::perm_from` of the suit permutation that maps the owner's card to this one.
    pub perm: u8,
    pub child: u32,
}

/// Compact (a flop tree has hundreds of thousands of them): the variable-length parts live in `Game::edges` / `deals`.
#[derive(Clone, Copy, Debug)]
pub enum Node {
    Decision {
        player: u8,
        x: [f64; 2],
        edges: Span,
        /// Offset of this node's [action][hand] block in the regret / strategy buffers.
        offset: u32,
    },
    Fold { folder: u8, x: [f64; 2] },
    /// Showdown on the river of `slot` (`Hands::strength`).
    Showdown { x: f64, slot: u32 },
    /// All-in called before the river: the remaining cards are dealt without more play. `slot`: the turn card dealt, or
    /// `FULL_BOARD` when the money went in on the first street solved.
    Runout { x: f64, slot: u32 },
    /// Deals the next street's card (every card not on the board).
    Chance { x: f64, deals: Span },
}

/// Strength slot of a 5-card board (no card dealt by the solver). A turn game uses the river card (0..52) as slot, a
/// flop game the `combo_index` of the (turn, river) pair.
pub const FULL_BOARD: usize = 52;

#[derive(Default)]
pub struct Hands {
    pub cards: Vec<(u8, u8)>,
    pub weight: Vec<f64>,
    /// `strength[slot][hand]`: rank of the hand among all 7-card scores of both players on that slot's board, from 1
    /// (0 for a hand holding a card dealt in the slot). Empty for a slot the game never shows down on.
    ///
    /// Invariant (QA P4-1 R-6): a hand holding a dealt card cannot exist below that card's branch. Its reach there is
    /// 0, but it may still get non-zero values, so its regrets are meaningless. Nothing reads them: chance nodes zero
    /// those values before summing, its strategy sum stays 0 (exported as uniform), and the UI's reach removes it. A
    /// per-hand view must filter such hands out too.
    pub strength: Vec<Vec<u16>>,
    /// `sorted[slot]`: the hands that exist on that board by ascending strength, as (card, card, hand index).
    pub sorted: Vec<Vec<(u8, u8, u16)>>,
    /// `with_card[c]`: indices of the hands holding card c.
    pub with_card: Vec<Vec<usize>>,
}

pub struct Game {
    pub cfg: Config,
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    pub deals: Vec<Deal>,
    river_nodes: Vec<bool>,
    /// `same`, with the opponent's hand count for "not held".
    pub same_or_end: [Vec<u16>; 2],
    /// `merge[t][slot]`: the showdown sweep of player t, one step per strength t holds: opponent hands (positions in
    /// `Hands::sorted`) up to the first number are weaker, up to the second equal; then t's hands up to the third.
    pub merge: [Vec<Vec<[u16; 3]>>; 2],
    pub hands: [Hands; 2],
    /// For each hand of player p, the index of the same combo in the opponent's list.
    pub same: [Vec<Option<usize>>; 2],
    /// Total size of the regret / strategy buffers.
    pub buffer_len: usize,
    /// Sum over compatible (OOP hand, IP hand) pairs of w0 * w1: normaliser for root EVs.
    pub compatible_pairs: f64,
    /// `perm_from[p][k][h]`: under suit permutation k, the hand of player p whose image is hand h (empty for a
    /// permutation that is not a symmetry of the spot).
    pub perm_from: [Vec<Vec<u16>>; 2],
    /// `runout[p][o * hands(p) + h]`: number of runouts of the board on which hand h of player p beats opponent hand o
    /// minus those on which it loses (0 for hands sharing a card), out of `runouts`. Empty on a 5-card board.
    pub runout: [Vec<f32>; 2],
    /// The same layout: number of runouts that tie. Only with a `utility` (in chips a tie is the mean of winning and losing).
    pub runout_ties: [Vec<f32>; 2],
    /// Runouts two disjoint hands can both see: C(45, 2) from the flop, 44 from the turn.
    pub runouts: f64,
}

const EPS: f64 = 1e-9;

/// Largest regret / strategy buffer (entries) of a turn or river game: the solver keeps 2 x f32 per entry (128 MiB at the
/// cap). Checked while the tree is built, before the solver allocates anything.
pub const MAX_BUFFER_LEN: usize = 16 * 1024 * 1024;
/// The same cap for a flop game (2 x i16 per entry, 960 MiB at the cap: a rainbow flop of a pot raised heads-up at 40bb is 217M), meant for
/// desktop browsers and native runs.
pub const MAX_FLOP_BUFFER_LEN: usize = 240 * 1024 * 1024;
/// The cap after `pf_allow_large`, for the flop builder only (1.5 GiB): a rainbow flop of a limped pot heads-up with two bet
/// sizes is about 330M.
pub const MAX_BUILD_BUFFER_LEN: usize = 384 * 1024 * 1024;
/// Set by `pf_allow_large`.
pub static ALLOW_LARGE: AtomicBool = AtomicBool::new(false);

/// Largest tree (nodes of every kind). The buffer cap alone does not bound the tree: with narrow ranges a decision node
/// costs few entries, and folds, showdowns and chance nodes cost none, so a deep-stacked spot could build over a million
/// nodes (QA P4-1 R-2).
pub const MAX_NODES: usize = 200_000;
/// The same cap for a flop game (about 100 MiB of nodes and edges).
pub const MAX_FLOP_NODES: usize = 1_500_000;

/// Why a game cannot be built or solved. The discriminant is the code `pf_last_error` reports to JS
/// (`src/lib/postflop/postflop.ts` maps it to a Vietnamese message).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum GameError {
    /// Malformed input buffer (length, version, non-integer counts).
    Input = 1,
    /// Pot, stack, threshold, sizes or raise cap out of range.
    Settings = 2,
    /// Board not 3 to 5 distinct cards.
    Board = 3,
    /// A range is empty once board-blocked combos are removed, or the two ranges never coexist.
    Ranges = 4,
    /// Betting tree over the entry or node cap.
    TreeTooLarge = 5,
    /// The solver's buffers could not be allocated.
    Memory = 6,
}

impl Config {
    pub fn validate(&self) -> Result<(), GameError> {
        use GameError::*;
        if !(self.pot > 0.0 && self.pot.is_finite() && self.stack >= 0.0 && self.stack.is_finite()) {
            return Err(Settings);
        }
        if !(3..=5).contains(&self.board.len()) || self.board.iter().enumerate().any(|(i, &c)| c >= 52 || self.board[..i].contains(&c)) {
            return Err(Board);
        }
        for r in &self.ranges {
            if r.len() != NUM_COMBOS || r.iter().any(|w| !(w.is_finite() && *w >= 0.0)) {
                return Err(Ranges);
            }
        }
        for s in &self.streets {
            let bad = |sizes: &Vec<f64>| sizes.len() > 8 || sizes.iter().any(|s| !(s.is_finite() && *s > 0.0));
            if s.max_raises > 8 || s.bets.iter().chain(&s.raises).any(bad) {
                return Err(Settings);
            }
        }
        for u in self.utility.iter().flatten() {
            if !(2..=1025).contains(&u.table.len()) || u.table.iter().chain(&u.ends).any(|v| !v.is_finite()) {
                return Err(Settings);
            }
        }
        if !(self.allin_threshold.is_finite() && self.allin_threshold >= 0.0) {
            return Err(Settings);
        }
        Ok(())
    }

    /// What the result `chips` (see `Utility`) is worth to player `t`.
    pub fn worth(&self, t: usize, chips: f64) -> f64 {
        let Some(u) = &self.utility else { return chips };
        let u = &u[t];
        if chips <= EPS - self.stack {
            return u.ends[0];
        }
        if chips >= self.pot + self.stack - EPS {
            return u.ends[1];
        }
        let last = u.table.len() - 1;
        let at = (chips + self.stack) / (self.pot + 2.0 * self.stack) * last as f64;
        let i = (at as usize).min(last - 1);
        u.table[i] + (at - i as f64) * (u.table[i + 1] - u.table[i])
    }

    /// Worth to `t` of `folder` folding with `x` in.
    pub fn fold_worth(&self, t: usize, folder: usize, x: [f64; 2]) -> f64 {
        self.worth(t, if folder == t { -x[t] } else { self.pot + x[folder] })
    }

    /// Worth to `t` of a showdown with `x` in by both, as (mean, half, tie): a win is mean + half, a loss mean - half, a tie mean + tie.
    pub fn showdown_worth(&self, t: usize, x: f64) -> (f64, f64, f64) {
        if self.utility.is_none() {
            return (self.pot / 2.0, self.pot / 2.0 + x, 0.0);
        }
        let (w, l) = (self.worth(t, self.pot + x), self.worth(t, -x));
        ((w + l) / 2.0, (w - l) / 2.0, self.worth(t, self.pot / 2.0) - (w + l) / 2.0)
    }

    /// Caps on the nodes and on the strategy entries (a flop game stores its entries in i16, see `solver::Buffers`).
    fn limits(&self) -> (usize, usize) {
        if self.first_street() == FLOP { (MAX_FLOP_NODES, if ALLOW_LARGE.load(Ordering::Relaxed) { MAX_BUILD_BUFFER_LEN } else { MAX_FLOP_BUFFER_LEN }) } else { (MAX_NODES, MAX_BUFFER_LEN) }
    }

    pub fn first_street(&self) -> usize {
        self.board.len() - 3
    }
}

/// The betting position inside a street: who acts, what is in, raises after the street's first bet, the last player to
/// bet or raise on this street.
#[derive(Clone, Copy)]
struct Spot {
    player: usize,
    x: [f64; 2],
    raises: u32,
    aggressor: Option<usize>,
    /// OOP may not open this street (`Config::donk`).
    no_lead: bool,
}

/// Cards dealt so far below the root, and the suit permutations that keep the board and both ranges unchanged.
#[derive(Clone)]
struct Dealt {
    street: usize,
    cards: Vec<u8>,
    symmetries: Vec<usize>,
}

impl Game {
    pub fn new(cfg: Config) -> Result<Game, GameError> {
        cfg.validate()?;
        let hands = [list_hands(&cfg, 0), list_hands(&cfg, 1)];
        if hands[0].cards.is_empty() || hands[1].cards.is_empty() {
            return Err(GameError::Ranges);
        }
        let same = [same_index(&hands[0], &hands[1]), same_index(&hands[1], &hands[0])];
        let mut g = Game {
            cfg,
            nodes: Vec::new(),
            edges: Vec::new(),
            deals: Vec::new(),
            river_nodes: Vec::new(),
            same_or_end: [Vec::new(), Vec::new()],
            merge: [Vec::new(), Vec::new()],
            same,
            buffer_len: 0,
            compatible_pairs: 0.0,
            perm_from: [vec![Vec::new(); 24], vec![Vec::new(); 24]],
            runout: [Vec::new(), Vec::new()],
            runout_ties: [Vec::new(), Vec::new()],
            runouts: 1.0,
            hands,
        };
        let w0 = &g.hands[0].weight;
        g.compatible_pairs = g.compat_totals(0, &g.hands[1].weight).iter().zip(w0).map(|(t, w)| t * w).sum();
        if g.compatible_pairs <= 0.0 {
            return Err(GameError::Ranges);
        }
        let symmetries = g.find_symmetries();
        // the tree first: it refuses an oversized spot before the strength tables are computed
        let spot = Spot { player: 0, x: [0.0, 0.0], raises: 0, aggressor: None, no_lead: !g.cfg.donk && !g.cfg.oop_raised };
        g.build(spot, &Dealt { street: g.cfg.first_street(), cards: Vec::new(), symmetries })?;
        g.rank_hands();
        g.compare_runouts();
        Ok(g)
    }

    pub fn actions(&self, edges: Span) -> &[Edge] {
        &self.edges[edges.range()]
    }

    /// Whether decision node `node` is on the river.
    pub fn on_river(&self, node: usize) -> bool {
        self.river_nodes[node]
    }

    pub fn deals(&self, deals: Span) -> &[Deal] {
        &self.deals[deals.range()]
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

    /// Strength slots below the turn card `turn` (`FULL_BOARD`: every slot of the game).
    pub fn slots(&self, turn: usize) -> Vec<usize> {
        let free = |c: usize| !self.cfg.board.contains(&(c as u8));
        match self.cfg.board.len() {
            5 => vec![FULL_BOARD],
            4 => (0..52).filter(|&c| free(c)).collect(),
            _ if turn == FULL_BOARD => (0..NUM_COMBOS).filter(|&i| { let (a, b) = combo_cards(i); free(a as usize) && free(b as usize) }).collect(),
            _ => (0..52).filter(|&c| c != turn && free(c)).map(|c| combo_index(turn as u8, c as u8)).collect(),
        }
    }

    /// Cards dealt by the solver on the board of `slot`.
    pub fn slot_cards(&self, slot: usize) -> Vec<u8> {
        match self.cfg.board.len() {
            5 => Vec::new(),
            4 => vec![slot as u8],
            _ => { let (a, b) = combo_cards(slot); vec![a, b] }
        }
    }

    fn push(&mut self, n: Node) -> Result<u32, GameError> {
        if self.nodes.len() >= self.cfg.limits().0 {
            return Err(GameError::TreeTooLarge);
        }
        self.nodes.push(n);
        Ok(self.nodes.len() as u32 - 1)
    }

    /// Actions at `s`. Bet / raise amounts are snapped to all-in when they would leave less than `allin_threshold` x
    /// (pot after a call) behind, then de-duplicated; the kind follows the amount.
    fn options(&self, s: &Spot, street: usize) -> Vec<Action> {
        let cfg = &self.cfg;
        let sizes = &cfg.streets[street];
        let (player, x, opp) = (s.player, s.x, 1 - s.player);
        let max_to = cfg.stack; // both players start with the effective stack
        let facing = x[opp] - x[player] > EPS;
        let mut actions = Vec::new();
        let (amounts, aggressive): (Vec<f64>, ActionKind) = if facing {
            actions.push(Action { kind: ActionKind::Fold, to: x[player] });
            actions.push(Action { kind: ActionKind::Call, to: x[opp] });
            if x[opp] >= max_to - EPS {
                return actions;
            }
            if s.raises >= sizes.max_raises {
                if sizes.last_allin && s.raises > 0 {
                    actions.push(Action { kind: ActionKind::AllIn, to: max_to });
                }
                return actions;
            }
            let call_pot = cfg.pot + 2.0 * x[opp];
            // a raise must at least match the size of the bet or raise it answers (no-limit min-raise)
            let min_to = x[opp] + (x[opp] - x[player]);
            (sizes.raises[player].iter().map(|s| (x[opp] + s * call_pot).max(min_to)).collect(), ActionKind::Raise)
        } else {
            actions.push(Action { kind: ActionKind::Check, to: x[player] });
            if max_to <= x[player] + EPS || (player == 0 && s.no_lead) {
                return actions;
            }
            let pot = cfg.pot + x[0] + x[1];
            (sizes.bets[player].iter().map(|s| x[player] + s * pot).collect(), ActionKind::Bet)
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

    /// Builds the subtree of `s` on the board of `dealt`.
    fn build(&mut self, s: Spot, dealt: &Dealt) -> Result<u32, GameError> {
        let Spot { player, x, raises, .. } = s;
        let actions = self.options(&s, dealt.street);
        let edges = Span { start: self.edges.len() as u32, len: actions.len() as u32 };
        let id = self.push(Node::Decision { player: player as u8, x, edges, offset: self.buffer_len as u32 })?;
        self.river_nodes.resize(id as usize + 1, false);
        self.river_nodes[id as usize] = dealt.street == RIVER;
        self.edges.extend(actions.iter().map(|&action| Edge { action, child: 0 }));
        self.buffer_len += actions.len() * self.hands[player].cards.len();
        if self.buffer_len > self.cfg.limits().1 {
            return Err(GameError::TreeTooLarge);
        }
        for (i, a) in actions.iter().enumerate() {
            let mut nx = x;
            nx[player] = a.to;
            let child = match a.kind {
                ActionKind::Fold => self.push(Node::Fold { folder: player as u8, x })?,
                ActionKind::Call => self.end_street(a.to, s.aggressor, dealt)?,
                // only OOP's first action of a street can be a check that passes the action to IP
                ActionKind::Check if player == 0 => self.build(Spot { player: 1, ..s }, dealt)?,
                ActionKind::Check => self.end_street(a.to, None, dealt)?,
                ActionKind::Bet | ActionKind::Raise | ActionKind::AllIn => {
                    let facing = x[1 - player] > x[player] + EPS;
                    self.build(Spot { player: 1 - player, x: nx, raises: raises + facing as u32, aggressor: Some(player), no_lead: false }, dealt)?
                }
            };
            self.edges[edges.start as usize + i].child = child;
        }
        Ok(id)
    }

    /// The betting of a street closed with `x` in from each player: showdown on the river, a runout after a called
    /// all-in, else deal the next card. `aggressor`: who made the street's last bet or raise.
    fn end_street(&mut self, x: f64, aggressor: Option<usize>, dealt: &Dealt) -> Result<u32, GameError> {
        if dealt.street == RIVER {
            let slot = match dealt.cards[..] {
                [] => FULL_BOARD,
                [r] => r as usize,
                [t, r, ..] => combo_index(t, r),
            };
            return self.push(Node::Showdown { x, slot: slot as u32 });
        }
        if x >= self.cfg.stack - EPS {
            let slot = dealt.cards.first().map_or(FULL_BOARD as u32, |&c| c as u32);
            return self.push(Node::Runout { x, slot });
        }
        let start = self.deals.len();
        for c in (0..52u8).filter(|c| !self.cfg.board.contains(c) && !dealt.cards.contains(c)) {
            if self.deals[start..].iter().any(|d| d.card == c) {
                continue;
            }
            self.deals.push(Deal { card: c, perm: 0, child: u32::MAX });
            for &k in &dealt.symmetries {
                let image = permute(c, k);
                if self.deals[start..].iter().all(|d| d.card != image) {
                    self.deals.push(Deal { card: image, perm: k as u8, child: u32::MAX });
                }
            }
        }
        let deals = Span { start: start as u32, len: (self.deals.len() - start) as u32 };
        let id = self.push(Node::Chance { x, deals })?;
        let mut child = u32::MAX;
        for i in deals.range() {
            let Deal { card, perm, .. } = self.deals[i];
            if perm == 0 {
                let mut cards = dealt.cards.clone();
                cards.push(card);
                let symmetries = dealt.symmetries.iter().copied().filter(|&k| permute(card, k) == card).collect();
                let spot = Spot { player: 0, x: [x, x], raises: 0, aggressor: None, no_lead: !self.cfg.donk && aggressor == Some(1) };
                child = self.build(spot, &Dealt { street: dealt.street + 1, cards, symmetries })?;
            }
            self.deals[i].child = child;
        }
        Ok(id)
    }

    /// Suit permutations that map the board and both players' weighted hands onto themselves; fills `perm_from`.
    fn find_symmetries(&mut self) -> Vec<usize> {
        let mut found = Vec::new();
        for k in 0..24 {
            if !self.cfg.board.iter().all(|&c| self.cfg.board.contains(&permute(c, k))) {
                continue;
            }
            let maps = [0, 1].map(|p| {
                let hands = &self.hands[p];
                let mut at = vec![None; NUM_COMBOS];
                for (h, &(a, b)) in hands.cards.iter().enumerate() {
                    at[combo_index(a, b)] = Some(h);
                }
                let mut from = vec![0u16; hands.cards.len()];
                for (h, &(a, b)) in hands.cards.iter().enumerate() {
                    let image = at[combo_index(permute(a, k), permute(b, k))].filter(|&i| hands.weight[i] == hands.weight[h])?;
                    from[image] = h as u16;
                }
                Some(from)
            });
            if let [Some(m0), Some(m1)] = maps {
                self.perm_from[0][k] = m0;
                self.perm_from[1][k] = m1;
                found.push(k);
            }
        }
        found
    }

    /// Fills `Hands::strength` and `Hands::sorted` for every slot.
    fn rank_hands(&mut self) {
        let slots = self.slots(FULL_BOARD);
        let n_slots = slots.last().map_or(0, |s| s + 1);
        for p in 0..2 {
            let end = self.hands[1 - p].cards.len() as u16;
            self.same_or_end[p] = self.same[p].iter().map(|s| s.map_or(end, |j| j as u16)).collect();
            self.merge[p] = vec![Vec::new(); n_slots];
        }
        for h in &mut self.hands {
            h.strength = vec![Vec::new(); n_slots];
            h.sorted = vec![Vec::new(); n_slots];
        }
        let mut seven = [0u8; 7];
        let n = self.cfg.board.len();
        seven[..n].copy_from_slice(&self.cfg.board);
        // the same combo has the same score for both players
        let mut combos: Vec<(u8, u8)> = self.hands.iter().flat_map(|h| h.cards.iter().copied()).collect();
        combos.sort_unstable();
        combos.dedup();
        let mut score = vec![0u32; NUM_COMBOS];
        for slot in slots {
            let dealt = self.slot_cards(slot);
            seven[n..5].copy_from_slice(&dealt);
            let mut all: Vec<u32> = Vec::with_capacity(combos.len());
            for &(a, b) in &combos {
                let blocked = dealt.contains(&a) || dealt.contains(&b);
                (seven[5], seven[6]) = (a, b);
                let v = if blocked { 0 } else { evaluate(&seven) };
                score[combo_index(a, b)] = v;
                if !blocked {
                    all.push(v);
                }
            }
            all.sort_unstable();
            all.dedup();
            for h in &mut self.hands {
                let s: Vec<u16> = h
                    .cards
                    .iter()
                    .map(|&(a, b)| match score[combo_index(a, b)] {
                        0 => 0,
                        v => all.partition_point(|&x| x < v) as u16 + 1,
                    })
                    .collect();
                let mut o: Vec<u16> = (0..s.len() as u16).filter(|&i| s[i as usize] > 0).collect();
                o.sort_by_key(|&i| s[i as usize]);
                h.sorted[slot] = o.iter().map(|&i| { let (a, b) = h.cards[i as usize]; (a, b, i) }).collect();
                h.strength[slot] = s;
            }
            for t in 0..2 {
                let (m, o) = (&self.hands[t], &self.hands[1 - t]);
                let (ms, os, mo, oo) = (&m.strength[slot], &o.strength[slot], &m.sorted[slot], &o.sorted[slot]);
                let (mut steps, mut i, mut j) = (Vec::new(), 0, 0);
                while i < mo.len() {
                    let s = ms[mo[i].2 as usize];
                    while j < oo.len() && os[oo[j].2 as usize] < s { j += 1; }
                    let below = j;
                    while j < oo.len() && os[oo[j].2 as usize] == s { j += 1; }
                    while i < mo.len() && ms[mo[i].2 as usize] == s { i += 1; }
                    steps.push([below as u16, j as u16, i as u16]);
                }
                self.merge[t][slot] = steps;
            }
        }
    }

    /// Fills `runout`: counts wins minus losses of every pair of hands over all runouts.
    fn compare_runouts(&mut self) {
        if self.cfg.board.len() == 5 {
            return;
        }
        let (n0, n1) = (self.hands[0].cards.len(), self.hands[1].cards.len());
        let mut diff = vec![0i16; n0 * n1];
        for slot in self.slots(FULL_BOARD) {
            let theirs = &self.hands[1].strength[slot];
            for (&s, row) in self.hands[0].strength[slot].iter().zip(diff.chunks_exact_mut(n1)) {
                if s > 0 {
                    for (d, &o) in row.iter_mut().zip(theirs) {
                        *d += (s > o) as i16 - (s < o) as i16 - (o == 0) as i16;
                    }
                }
            }
        }
        self.runouts = if self.cfg.board.len() == 3 { 990.0 } else { 44.0 };
        self.runout = [vec![0.0; n0 * n1], vec![0.0; n0 * n1]];
        if self.cfg.utility.is_some() {
            let mut ties = [vec![0.0; n0 * n1], vec![0.0; n0 * n1]];
            for slot in self.slots(FULL_BOARD) {
                let theirs = &self.hands[1].strength[slot];
                for (i, &s) in self.hands[0].strength[slot].iter().enumerate().filter(|x| *x.1 > 0) {
                    for (j, _) in theirs.iter().enumerate().filter(|x| *x.1 == s) {
                        let ((a, b), (c, d)) = (self.hands[0].cards[i], self.hands[1].cards[j]);
                        if a != c && a != d && b != c && b != d {
                            ties[0][j * n0 + i] += 1.0;
                            ties[1][i * n1 + j] += 1.0;
                        }
                    }
                }
            }
            self.runout_ties = ties;
        }
        for (i, &(a, b)) in self.hands[0].cards.iter().enumerate() {
            for (j, &(c, d)) in self.hands[1].cards.iter().enumerate() {
                if a != c && a != d && b != c && b != d {
                    let v = diff[i * n1 + j] as f32;
                    self.runout[0][j * n0 + i] = v;
                    self.runout[1][i * n1 + j] = -v;
                }
            }
        }
    }
}

/// The k-th permutation of the four suits (k = 0: identity): suit s becomes `suit_map(k)[s]`.
pub fn suit_map(k: usize) -> [u8; 4] {
    let mut left = [0u8, 1, 2, 3].to_vec();
    let mut suits = [0u8; 4];
    let mut k = k;
    for (i, s) in suits.iter_mut().enumerate() {
        let f = [6, 2, 1, 1][i];
        *s = left.remove(k / f);
        k %= f;
    }
    suits
}

/// Card `c` with its suit mapped by `suit_map(k)`.
fn permute(c: u8, k: usize) -> u8 {
    (c & !3) | suit_map(k)[(c & 3) as usize]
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

/// The hands of player p that the board allows, with their weights; the strength tables are filled by `rank_hands`.
fn list_hands(cfg: &Config, p: usize) -> Hands {
    let mut hands = Hands { with_card: vec![Vec::new(); 52], ..Hands::default() };
    for idx in 0..NUM_COMBOS {
        let w = cfg.ranges[p][idx].min(1.0);
        let (a, b) = combo_cards(idx);
        if w <= 0.0 || cfg.board.contains(&a) || cfg.board.contains(&b) {
            continue;
        }
        hands.with_card[a as usize].push(hands.cards.len());
        hands.with_card[b as usize].push(hands.cards.len());
        hands.cards.push((a, b));
        hands.weight.push(w);
    }
    hands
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
