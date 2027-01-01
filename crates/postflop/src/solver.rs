//! Vector-form Discounted CFR (Brown & Sandholm 2019, alpha = 1.5, beta = 0, gamma = 2) on the
//! flop / turn / river game, with exact best responses for the exploitability metric.
//!
//! Values are counterfactual: a vector over the traverser's hands, each entry the sum over
//! compatible opponent combos of (opponent reach x payoff), times the chance probability of the
//! cards dealt on the way. Payoffs are chips relative to the start of the solve with the pot owned
//! by nobody: the winner gets `pot + x_loser`, the loser `-x_loser`, a tie gives each `pot / 2`.
//! The game is constant-sum (sum = pot).
//!
//! Storage: turn and river games keep regrets and strategy sums as f32. A flop game keeps them as i16 with one f32 scale
//! per node and buffer, so 100M entries fit in 400 MiB (`Cell`). Strategy sums are rounded with a random offset: rounding
//! to nearest would freeze small entries, so early mistakes would never fade from the average (QA P4-2 R-1). The iterations run in f32 on a preallocated scratch buffer (`Pass`); the evaluation
//! that reports EVs and exploitability runs in f64 on the stored average strategies.

use std::ops::Range;

use crate::game::{combo_index, ActionKind, CardSums, Game, GameError, Hands, Node, Span, FLOP, FULL_BOARD};
use crate::skew::{self, Skew};

const ALPHA: f64 = 1.5;
const GAMMA: f64 = 2.0;

/// `action_ev` gives no value to a hand whose cards leave less than this share of the opponent's range.
const MIN_COMPATIBLE: f64 = 1e-4;

/// How a regret or strategy sum is stored: a node's block is written as a whole and shares one scale.
trait Cell: Copy + Default {
    /// In units of the block's scale.
    fn get(self) -> f32;
    /// Writes `values`, rounded to nearest, and returns the block's scale (the value of one unit).
    fn store(values: &[f32], out: &mut [Self]) -> f32;
    /// `store` for non-negative values, rounded up or down at random so that the mean is right; `noise`: random bits,
    /// new for each call.
    fn store_unbiased(values: &[f32], out: &mut [Self], noise: u32) -> f32;
}

impl Cell for f32 {
    #[inline(always)]
    fn get(self) -> f32 {
        self
    }
    fn store(values: &[f32], out: &mut [f32]) -> f32 {
        out.copy_from_slice(values);
        1.0
    }
    fn store_unbiased(values: &[f32], out: &mut [f32], _noise: u32) -> f32 {
        Self::store(values, out)
    }
}

impl Cell for i16 {
    #[inline(always)]
    fn get(self) -> f32 {
        self as f32
    }
    fn store(values: &[f32], out: &mut [i16]) -> f32 {
        let unit = i16_unit(values);
        if unit == 0.0 {
            out.fill(0);
            return 0.0;
        }
        let k = 1.0 / unit;
        for (o, &v) in out.iter_mut().zip(values) {
            *o = (v * k + 0.5f32.copysign(v)) as i32 as i16;
        }
        unit
    }
    fn store_unbiased(values: &[f32], out: &mut [i16], noise: u32) -> f32 {
        let unit = i16_unit(values);
        if unit == 0.0 {
            out.fill(0);
            return 0.0;
        }
        let k = 1.0 / unit;
        // uniform offsets in [0, 1): a random start, then golden-ratio steps along the block
        for (i, (o, &v)) in out.iter_mut().zip(values).enumerate() {
            let u = (noise.wrapping_add((i as u32).wrapping_mul(0x9E37_79B9)) >> 9) as f32 * (1.0 / (1u32 << 23) as f32);
            *o = ((v * k + u) as i32).min(i16::MAX as i32) as i16;
        }
        unit
    }
}

/// Value of one i16 unit when the largest magnitude of `values` maps to `i16::MAX` (0: store zeros).
fn i16_unit(values: &[f32]) -> f32 {
    // eight lanes: a plain float max is not vectorised
    let mut lanes = [0.0f32; 8];
    let chunks = values.chunks_exact(8);
    let mut max = chunks.remainder().iter().fold(0.0f32, |m, v| m.max(v.abs()));
    for c in chunks {
        for (l, v) in lanes.iter_mut().zip(c) {
            *l = if v.abs() > *l { v.abs() } else { *l };
        }
    }
    max = lanes.iter().fold(max, |m, &l| m.max(l));
    // a subnormal max would overflow the ratio below
    if max < f32::MIN_POSITIVE * i16::MAX as f32 {
        return 0.0;
    }
    max / i16::MAX as f32
}

struct Store<T> {
    regrets: Vec<T>,
    strategy_sum: Vec<T>,
    /// Per node: scales of its regrets and of its strategy sums.
    scales: Vec<[f32; 2]>,
    /// State of the generator behind `Cell::store_unbiased` (fixed seed: solves are reproducible).
    noise: u32,
}

impl<T: Cell> Store<T> {
    fn new(g: &Game) -> Result<Store<T>, GameError> {
        let zeros = || {
            let mut v = Vec::new();
            v.try_reserve_exact(g.buffer_len).map_err(|_| GameError::Memory)?;
            v.resize(g.buffer_len, T::default());
            Ok(v)
        };
        Ok(Store { regrets: zeros()?, strategy_sum: zeros()?, scales: vec![[0.0; 2]; g.nodes.len()], noise: 1 })
    }
}

impl<T: Cell> Store<T> {
    /// Discounts the regrets of `node` (at `block`) and adds this iteration's: `values` of each action minus the node's
    /// value `ev`. `values` is overwritten.
    #[inline]
    fn add_regrets(&mut self, node: usize, block: Range<usize>, values: &mut [f32], ev: &[f32], w: Weights) {
        let nh = ev.len();
        let (pos, neg) = (w.pos * self.scales[node][0], w.neg * self.scales[node][0]);
        for (v, r) in values.chunks_exact_mut(nh).zip(self.regrets[block.clone()].chunks_exact(nh)) {
            for ((v, &r), &o) in v.iter_mut().zip(r).zip(ev) {
                let r = r.get();
                *v += r * if r > 0.0 { pos } else { neg } - o;
            }
        }
        self.scales[node][0] = T::store(values, &mut self.regrets[block]);
    }

    /// Writes to `reach` the reach `own` of the acting player split over its actions, and adds it to the strategy sums of
    /// `node` (at `block`). `strategy` is overwritten.
    #[inline]
    fn add_strategy(&mut self, node: usize, block: Range<usize>, strategy: &mut [f32], own: &[f32], reach: &mut [f32], w: Weights) {
        let nh = own.len();
        for (r, s) in reach.chunks_exact_mut(nh).zip(strategy.chunks_exact(nh)) {
            for ((r, s), &o) in r.iter_mut().zip(s).zip(own) {
                *r = o * s;
            }
        }
        let scale = self.scales[node][1];
        for ((s, &r), &old) in strategy.iter_mut().zip(reach.iter()).zip(&self.strategy_sum[block.clone()]) {
            *s = old.get() * scale + w.strat * r;
        }
        self.noise = self.noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        self.scales[node][1] = T::store_unbiased(strategy, &mut self.strategy_sum[block], self.noise);
    }
}

enum Buffers {
    /// Before the first run.
    None,
    Full(Store<f32>),
    Packed(Store<i16>),
}

pub struct Solver {
    pub game: Game,
    buffers: Buffers,
    scratch: Vec<f32>,
    river: River,
    /// Last `exploitability` with the iterations it was computed at (the export reuses the solve loop's last check).
    checked: std::cell::Cell<Option<(u32, f64)>>,
    pub iterations: u32,
    skew: Option<Skew>,
    /// Per player, filled when it is first skewed (they depend on the ranges only).
    equity: [Option<StreetEquity>; 2],
}

/// How the opponent of `action_ev` deviates from its average strategy, and the equities that decide which hands do.
#[derive(Clone, Copy)]
struct Skewed<'a> {
    skew: &'a Skew,
    equity: &'a StreetEquity,
}

/// Equity of a player's hands against the opponent's whole range at the root, by the cards dealt so far.
pub(crate) struct StreetEquity {
    pub root: Vec<f32>,
    /// Flop games: by turn card.
    pub turn: Vec<Vec<f32>>,
    /// Flop and turn games: by strength slot.
    pub river: Vec<Vec<f32>>,
}

/// Where `best` is: the street (0 flop, 2 river) and the cards dealt: `FULL_BOARD`, a turn card or a strength slot.
#[derive(Clone, Copy)]
struct Place {
    street: usize,
    slot: usize,
}

impl Place {
    fn deal(self, g: &Game, card: u8) -> Place {
        let slot = if self.slot == FULL_BOARD { card as usize } else { combo_index(self.slot as u8, card) };
        debug_assert!(self.street < 2 && g.cfg.board.len() < 5);
        Place { street: self.street + 1, slot }
    }
}

impl Skewed<'_> {
    fn at(&self, g: &Game, at: Place) -> &[f32] {
        match at.street - g.cfg.first_street() {
            0 => &self.equity.root,
            1 if at.street == 1 => &self.equity.turn[at.slot],
            _ => &self.equity.river[at.slot],
        }
    }
}

#[derive(Clone, Copy)]
pub(crate) enum Mode {
    /// Expected value under both average strategies.
    Average,
    /// The traverser plays a best response to the opponent's average strategy.
    BestResponse,
}

/// DCFR weights of one iteration: discounts of the regrets accumulated so far, weight of the current strategy in the
/// average (weights growing as t^gamma are the paper's discounts up to a constant, and need no touch of the subtrees a
/// player does not reach).
#[derive(Clone, Copy)]
struct Weights {
    pos: f32,
    neg: f32,
    strat: f32,
}

impl Solver {
    /// The regret / strategy buffers are allocated by the first `run`, so a caller can build (and validate) a game
    /// first and free an older solve before this one takes its memory (wasm memory never shrinks).
    pub fn new(game: Game) -> Solver {
        Solver { game, buffers: Buffers::None, scratch: Vec::new(), river: River::default(), checked: Default::default(), iterations: 0, skew: None, equity: [None, None] }
    }

    pub fn run(&mut self, iterations: u32) -> Result<(), GameError> {
        if matches!(self.buffers, Buffers::None) && iterations > 0 {
            self.buffers = if self.game.cfg.first_street() == FLOP { Buffers::Packed(Store::new(&self.game)?) } else { Buffers::Full(Store::new(&self.game)?) };
            self.scratch = vec![0.0; scratch_len(&self.game, 0)];
        }
        let weights = [0, 1].map(|p| self.game.hands[p].weight.iter().map(|&w| w as f32).collect::<Vec<f32>>());
        for _ in 0..iterations {
            // DCFR discounts what iterations 1..t-1 accumulated by (t-1)^a / ((t-1)^a + 1)
            let t = self.iterations as f64;
            let w = Weights {
                pos: (t.powf(ALPHA) / (t.powf(ALPHA) + 1.0)) as f32,
                neg: 0.5, // beta = 0
                strat: (t + 1.0).powf(GAMMA) as f32,
            };
            for p in 0..2 {
                let mut value = vec![0.0; weights[p].len()];
                match &mut self.buffers {
                    Buffers::None => {}
                    Buffers::Full(store) => Pass { game: &self.game, store, w, river: &mut self.river }.cfr(0, p, &weights[1 - p], &mut value, &mut self.scratch),
                    Buffers::Packed(store) => Pass { game: &self.game, store, w, river: &mut self.river }.cfr(0, p, &weights[1 - p], &mut value, &mut self.scratch),
                }
            }
            self.iterations += 1;
        }
        Ok(())
    }

    /// Average strategy of one decision node, [action][hand] (empty for other nodes).
    pub fn average_strategy(&self, node: usize) -> Vec<f64> {
        let Node::Decision { player, edges, offset, .. } = self.game.nodes[node] else { return Vec::new() };
        let (na, nh) = (self.game.actions(edges).len(), self.game.hands[player as usize].cards.len());
        let block = offset as usize..offset as usize + na * nh;
        let mut s: Vec<f64> = match &self.buffers {
            Buffers::None => return vec![1.0 / na as f64; na * nh], // not run yet: uniform
            Buffers::Full(store) => store.strategy_sum[block].iter().map(|&x| x as f64).collect(),
            Buffers::Packed(store) => store.strategy_sum[block].iter().map(|&x| x as f64).collect(),
        };
        for h in 0..nh {
            let total: f64 = (0..na).map(|a| s[a * nh + h]).sum();
            for a in 0..na {
                let v = &mut s[a * nh + h];
                *v = if total > 0.0 { *v / total } else { 1.0 / na as f64 };
            }
        }
        s
    }

    /// Counterfactual values at a terminal node for player `t` against opponent reach `opp`.
    fn terminal(&self, node: usize, t: usize, opp: &[f64]) -> Vec<f64> {
        let g = &self.game;
        let n = g.hands[t].cards.len();
        // no opponent hand left here: every value below is a sum of zeros
        if opp.iter().all(|&r| r == 0.0) {
            return vec![0.0; n];
        }
        let compat = g.compat_totals(t, opp);
        // in chips winning pays pot + x, losing -x, a tie pot / 2: the mean of the two plus or minus (pot / 2 + x)
        let mix = |x: f64, (net, ties): (Vec<f64>, Vec<f64>)| {
            let (mean, half, tie) = g.cfg.showdown_worth(t, x);
            compat.iter().zip(net).zip(ties).map(|((c, d), e)| mean * c + half * d + tie * e).collect()
        };
        match g.nodes[node] {
            Node::Fold { folder, x } => {
                let u = g.cfg.fold_worth(t, folder as usize, x);
                compat.iter().map(|s| u * s).collect()
            }
            Node::Showdown { x, slot } => {
                let (w, l) = self.showdown_sums(t, opp, slot as usize);
                let ties = compat.iter().zip(&w).zip(&l).map(|((c, w), l)| c - w - l).collect();
                mix(x, (w.iter().zip(l).map(|(w, l)| w - l).collect(), ties))
            }
            Node::Runout { x, slot } => mix(x, (self.runout_net(t, opp, slot as usize), self.runout_ties(t, opp, slot as usize))),
            Node::Decision { .. } | Node::Chance { .. } => unreachable!(),
        }
    }

    /// For each hand of `t`: compatible opponent reach it beats minus the reach it loses to, averaged over the runouts
    /// below the turn card `slot` (`FULL_BOARD`: from the first street).
    fn runout_net(&self, t: usize, opp: &[f64], slot: usize) -> Vec<f64> {
        let g = &self.game;
        let n = g.hands[t].cards.len();
        let mut net = vec![0.0; n];
        if slot == FULL_BOARD {
            for (&r, row) in opp.iter().zip(g.runout[t].chunks_exact(n)) {
                net.iter_mut().zip(row).for_each(|(v, &d)| *v += r * d as f64 / g.runouts);
            }
        } else {
            for s in g.slots(slot) {
                let (w, l) = self.showdown_sums(t, opp, s);
                net.iter_mut().zip(w.iter().zip(l)).for_each(|(v, (w, l))| *v += (w - l) / 44.0);
            }
        }
        net
    }

    /// The same for the reach it ties with; zeros in chips, where a tie is the mean of winning and losing.
    fn runout_ties(&self, t: usize, opp: &[f64], slot: usize) -> Vec<f64> {
        let g = &self.game;
        let n = g.hands[t].cards.len();
        let mut ties = vec![0.0; n];
        if g.cfg.utility.is_none() {
            return ties;
        }
        if slot == FULL_BOARD {
            for (&r, row) in opp.iter().zip(g.runout_ties[t].chunks_exact(n)) {
                ties.iter_mut().zip(row).for_each(|(v, &d)| *v += r * d as f64 / g.runouts);
            }
            return ties;
        }
        for s in g.slots(slot) {
            let mut reach = opp.to_vec();
            for c in g.slot_cards(s) {
                g.hands[1 - t].with_card[c as usize].iter().for_each(|&h| reach[h] = 0.0);
            }
            let all = g.compat_totals(t, &reach);
            let (w, l) = self.showdown_sums(t, &reach, s);
            for h in (0..n).filter(|&h| g.hands[t].strength[s][h] > 0) {
                ties[h] += (all[h] - w[h] - l[h]) / 44.0;
            }
        }
        ties
    }

    /// For each hand of `t`, compatible opponent reach that it beats and that it loses to on the board of `slot`. Two
    /// sweeps over hands sorted by strength with per-card sums for card removal: O(hands) per call instead of
    /// O(hands^2). Hands holding a dealt card take no part.
    pub(crate) fn showdown_sums(&self, t: usize, opp: &[f64], slot: usize) -> (Vec<f64>, Vec<f64>) {
        let mine = &self.game.hands[t];
        let theirs = &self.game.hands[1 - t];
        let (ms, ts) = (&mine.strength[slot], &theirs.strength[slot]);
        let (mo, to) = (&mine.sorted[slot], &theirs.sorted[slot]);
        let n = mine.cards.len();
        let (mut w, mut l) = (vec![0.0; n], vec![0.0; n]);
        // ascending: opponent hands strictly weaker
        let (mut sums, mut j) = (CardSums::default(), 0);
        for &(a, b, h) in mo {
            let h = h as usize;
            while j < to.len() && ts[to[j].2 as usize] < ms[h] {
                let (a, b, o) = to[j];
                sums.add((a, b), opp[o as usize]);
                j += 1;
            }
            w[h] = sums.compatible((a, b));
        }
        // descending: opponent hands strictly stronger
        let (mut sums, mut j) = (CardSums::default(), to.len());
        for &(a, b, h) in mo.iter().rev() {
            let h = h as usize;
            while j > 0 && ts[to[j - 1].2 as usize] > ms[h] {
                let (a, b, o) = to[j - 1];
                sums.add((a, b), opp[o as usize]);
                j -= 1;
            }
            l[h] = sums.compatible((a, b));
        }
        (w, l)
    }

    /// Counterfactual values of player `t` at `node` against the opponent's average strategy.
    fn evaluate(&self, node: usize, t: usize, opp: &[f64], mode: Mode) -> Vec<f64> {
        let n_t = self.game.hands[t].cards.len();
        let (player, edges) = match self.game.nodes[node] {
            Node::Decision { player, edges, .. } => (player as usize, self.game.actions(edges)),
            Node::Chance { deals, .. } => return self.evaluate_deals(deals, t, opp, mode),
            _ => return self.terminal(node, t, opp),
        };
        if opp.iter().all(|&r| r == 0.0) {
            return vec![0.0; n_t];
        }
        let n_hands = self.game.hands[player].cards.len();
        let best_response = matches!(mode, Mode::BestResponse);
        // a best response ignores its own average strategy
        let strategy = if player == t && best_response { Vec::new() } else { self.average_strategy(node) };
        if player == t {
            let mut value = vec![if best_response { f64::NEG_INFINITY } else { 0.0 }; n_hands];
            for (a, e) in edges.iter().enumerate() {
                let v = self.evaluate(e.child as usize, t, opp, mode);
                for h in 0..n_hands {
                    match mode {
                        Mode::Average => value[h] += strategy[a * n_hands + h] * v[h],
                        Mode::BestResponse => value[h] = value[h].max(v[h]),
                    }
                }
            }
            value
        } else {
            let mut value = vec![0.0; n_t];
            for (a, e) in edges.iter().enumerate() {
                let reach: Vec<f64> = (0..n_hands).map(|h| opp[h] * strategy[a * n_hands + h]).collect();
                let v = self.evaluate(e.child as usize, t, &reach, mode);
                value.iter_mut().zip(v).for_each(|(x, y)| *x += y);
            }
            value
        }
    }

    fn evaluate_deals(&self, deals: Span, t: usize, opp: &[f64], mode: Mode) -> Vec<f64> {
        let g = &self.game;
        let deals = g.deals(deals);
        let k = 1.0 / (deals.len() - 4) as f64;
        let mut value = vec![0.0; g.hands[t].cards.len()];
        let mut v = Vec::new();
        for d in deals {
            if d.perm == 0 {
                let mut reach = opp.to_vec();
                g.hands[1 - t].with_card[d.card as usize].iter().for_each(|&h| reach[h] = 0.0);
                v = self.evaluate(d.child as usize, t, &reach, mode);
                // the traverser's hands holding the card cannot be there
                g.hands[t].with_card[d.card as usize].iter().for_each(|&h| v[h] = 0.0);
            }
            value.iter_mut().zip(&g.perm_from[t][d.perm as usize]).for_each(|(x, &from)| *x += k * v[from as usize]);
        }
        value
    }

    pub(crate) fn root_value(&self, t: usize, mode: Mode) -> f64 {
        let v = self.evaluate(0, t, &self.game.hands[1 - t].weight, mode);
        let w = &self.game.hands[t].weight;
        v.iter().zip(w).map(|(v, w)| v * w).sum::<f64>() / self.game.compatible_pairs
    }

    /// Exploitability of the average strategy profile in % of the starting pot:
    /// mean over the two players of (best-response value - value of the profile). In chips the two values add up to the pot; with a
    /// `utility` they are computed too.
    pub fn exploitability(&self) -> f64 {
        if let Some((_, e)) = self.checked.get().filter(|c| c.0 == self.iterations) {
            return e;
        }
        let value = |average| (0..2).map(|t| self.root_f32(t, average)).sum::<f64>();
        let have = if self.game.cfg.utility.is_some() { value(true) } else { self.game.cfg.pot };
        let e = (value(false) - have) / 2.0 / self.game.cfg.pot * 100.0;
        self.checked.set(Some((self.iterations, e)));
        e
    }

    /// `root_value` in f32 (about twice as fast), of the best response or of the average strategy.
    pub(crate) fn root_f32(&self, t: usize, average: bool) -> f64 {
        let v = self.best_values(0, t, &self.game.hands[1 - t].weight, None, average);
        v.iter().zip(&self.game.hands[t].weight).map(|(v, w)| v * w).sum::<f64>() / self.game.compatible_pairs
    }

    /// Counterfactual values of `t`'s best response (or `average` strategy) from `node` on, against opponent reach `opp` (not all zero).
    fn best_values(&self, node: usize, t: usize, opp: &[f64], skewed: Option<Skewed>, average: bool) -> Vec<f64> {
        let g = &self.game;
        let opp32: Vec<f32> = opp.iter().map(|&w| w as f32).collect();
        let mut out = vec![0.0f32; g.hands[t].cards.len()];
        let mut scratch = vec![0.0f32; scratch_len(g, node)];
        let at = Place { street: g.cfg.first_street(), slot: FULL_BOARD };
        match &self.buffers {
            Buffers::None => return self.evaluate(node, t, opp, if average { Mode::Average } else { Mode::BestResponse }),
            Buffers::Full(s) => best(&Best { g, sums: &s.strategy_sum, t, skewed, average }, node, at, &opp32, &mut out, &mut scratch),
            Buffers::Packed(s) => best(&Best { g, sums: &s.strategy_sum, t, skewed, average }, node, at, &opp32, &mut out, &mut scratch),
        }
        out.into_iter().map(f64::from).collect()
    }

    /// EV in chips of every action of the player to act at `node`, per hand ([action][hand]), counted from this node on:
    /// chips already in the pot belong to nobody, so folding is worth 0. `reach`: how often each opponent hand gets to
    /// the node (any scale), 0 for hands holding a card dealt on the way.
    ///
    /// The opponent plays its average strategy; the player plays a best response after the action. The player's own
    /// average strategy would be wrong here: after an action a hand almost never takes, it is mostly what the first
    /// iterations did, and the action would look worse than it is.
    ///
    /// NaN: the hand has no opponent hand to play against (none reaches the node, or its cards block them all). A hand
    /// holding a dealt card gets a meaningless number; the caller knows the cards. Below a flop or turn node, `reach` must
    /// have the suit symmetries of the spot, as any reach under the solver's own strategy does.
    ///
    /// With `set_skew` on the opponent, it plays its skewed strategy instead; `node` must then be on the first street.
    ///
    /// None: `node` is not a decision node or `reach` does not fit the opponent's hands.
    pub fn action_ev(&self, node: usize, reach: &[f64]) -> Option<Vec<f64>> {
        let g = &self.game;
        let &Node::Decision { player, x, edges, .. } = g.nodes.get(node)? else { return None };
        let t = player as usize;
        if reach.len() != g.hands[1 - t].cards.len() || reach.iter().any(|r| !(r.is_finite() && *r >= 0.0)) {
            return None;
        }
        let skewed = self.skew.as_ref().filter(|s| s.player != t).and_then(|skew| Some(Skewed { skew, equity: self.equity[skew.player].as_ref()? }));
        if skewed.is_some() && !self.on_first_street(node) {
            return None;
        }
        let edges = g.actions(edges);
        // scaled to a sum of 1: the reach of a rare line could underflow in f32
        let total: f64 = reach.iter().sum();
        if total <= 0.0 {
            return Some(vec![f64::NAN; edges.len() * g.hands[t].cards.len()]);
        }
        let opp: Vec<f64> = reach.iter().map(|r| r / total).collect();
        let compat = g.compat_totals(t, &opp);
        let mut out = Vec::with_capacity(edges.len() * compat.len());
        for e in edges {
            let v = self.best_values(e.child as usize, t, &opp, skewed, false);
            // below MIN_COMPATIBLE the f32 values are rounding noise
            out.extend(v.iter().zip(&compat).map(|(v, &c)| if c > MIN_COMPATIBLE { v / c - g.cfg.worth(t, -x[t]) } else { f64::NAN }));
        }
        Some(out)
    }

    /// Makes `skew.player` deviate from its average strategy in every later `action_ev` (None: play it as it is).
    pub fn set_skew(&mut self, skew: Option<Skew>) {
        if let Some(p) = skew.map(|s| s.player).filter(|&p| self.equity[p].is_none()) {
            self.equity[p] = Some(self.street_equity(p));
        }
        self.skew = skew;
    }

    fn on_first_street(&self, node: usize) -> bool {
        let mut todo = vec![0];
        while let Some(id) = todo.pop() {
            if id == node {
                return true;
            }
            if let Node::Decision { edges, .. } = self.game.nodes[id] {
                todo.extend(self.game.actions(edges).iter().map(|e| e.child as usize));
            }
        }
        false
    }

    pub(crate) fn street_equity(&self, p: usize) -> StreetEquity {
        let g = &self.game;
        let opp = &g.hands[1 - p].weight;
        let root = self.root_equity(p).into_iter().map(|e| e as f32).collect();
        let (mut turn, mut river) = (Vec::new(), Vec::new());
        if g.cfg.board.len() == 5 {
            return StreetEquity { root, turn, river };
        }
        let n = g.hands[p].cards.len();
        // per slot: compatible reach, and the reach beaten minus the reach lost to
        let nets: Vec<(usize, Vec<f64>, Vec<f64>)> = g.slots(FULL_BOARD).into_iter().map(|slot| {
            let mut reach = opp.clone();
            for c in g.slot_cards(slot) {
                g.hands[1 - p].with_card[c as usize].iter().for_each(|&h| reach[h] = 0.0);
            }
            let (w, l) = self.showdown_sums(p, &reach, slot);
            // a hand holding a dealt card is not there: no reach to meet, so no part in the averages over cards
            let mut all = g.compat_totals(p, &reach);
            for c in g.slot_cards(slot) {
                g.hands[p].with_card[c as usize].iter().for_each(|&h| all[h] = 0.0);
            }
            (slot, all, w.iter().zip(l).map(|(w, l)| w - l).collect())
        }).collect();
        let equity = |all: f64, net: f64| if all > 0.0 { ((all + net) / 2.0 / all) as f32 } else { 0.0 };
        river.resize(nets.iter().map(|x| x.0).max().unwrap_or(0) + 1, Vec::new());
        for (slot, all, net) in &nets {
            river[*slot] = all.iter().zip(net).map(|(&a, &n)| equity(a, n)).collect();
        }
        if g.cfg.board.len() == 3 {
            let mut sums = vec![(vec![0.0; n], vec![0.0; n]); 52];
            for (slot, all, net) in &nets {
                for c in g.slot_cards(*slot) {
                    let (a, s) = &mut sums[c as usize];
                    a.iter_mut().zip(all).for_each(|(x, y)| *x += y);
                    s.iter_mut().zip(net).for_each(|(x, y)| *x += y);
                }
            }
            turn = sums.into_iter().map(|(all, net)| all.iter().zip(&net).map(|(&a, &n)| equity(a, n)).collect()).collect();
        }
        StreetEquity { root, turn, river }
    }

    /// Equity of player `t`'s hands against the opponent's whole range (all-in to the river), 0 without a compatible hand.
    fn root_equity(&self, t: usize) -> Vec<f64> {
        let g = &self.game;
        let opp = &g.hands[1 - t].weight;
        let net: Vec<f64> = if g.cfg.board.len() == 5 {
            let (w, l) = self.showdown_sums(t, opp, FULL_BOARD);
            w.iter().zip(l).map(|(w, l)| w - l).collect()
        } else {
            self.runout_net(t, opp, FULL_BOARD)
        };
        g.compat_totals(t, opp).iter().zip(net).map(|(&c, d)| if c > 0.0 { (c + d) / 2.0 / c } else { 0.0 }).collect()
    }

    /// Expected value (chips, start-of-solve basis) of each player under the average strategies.
    pub fn root_ev(&self, t: usize) -> f64 {
        self.root_value(t, Mode::Average)
    }

    /// Per-hand EV of player `t` at the root under the average strategies (chips), per-hand equity against the
    /// opponent's full range (all-in to the river: averaged over the cards to come), and the player's root EV
    /// (`root_ev`, from the same tree walk). Hands with no compatible opponent combo get 0.
    pub fn hand_ev_equity(&self, t: usize) -> (Vec<f64>, Vec<f64>, f64) {
        let g = &self.game;
        let opp = &g.hands[1 - t].weight;
        let v = self.evaluate(0, t, opp, Mode::Average);
        let compat = g.compat_totals(t, opp);
        let per_hand = (0..v.len()).map(|h| if compat[h] > 0.0 { v[h] / compat[h] } else { 0.0 }).collect();
        let root = v.iter().zip(&g.hands[t].weight).map(|(v, w)| v * w).sum::<f64>() / g.compatible_pairs;
        (per_hand, self.root_equity(t), root)
    }
}

/// Scratch f32 values `Pass::cfr` needs below `node`.
fn scratch_len(g: &Game, node: usize) -> usize {
    let n = g.hands[0].cards.len().max(g.hands[1].cards.len());
    match g.nodes[node] {
        Node::Decision { edges, .. } => {
            let e = g.actions(edges);
            (2 * e.len() + 2) * n + e.iter().map(|e| scratch_len(g, e.child as usize)).max().unwrap_or(0)
        }
        Node::Chance { deals, .. } => 2 * n + g.deals(deals).iter().filter(|d| d.perm == 0).map(|d| scratch_len(g, d.child as usize)).max().unwrap_or(0),
        _ => 0,
    }
}

/// One traversal: updates the regrets of the traverser and adds the opponent's current strategy to its average.
struct Pass<'a, T> {
    game: &'a Game,
    store: &'a mut Store<T>,
    w: Weights,
    river: &'a mut River,
}

impl<T: Cell> Pass<'_, T> {
    /// Writes to `out` the counterfactual values of `t` at `node` against opponent reach `opp`, which must not be all
    /// zero: a subtree the opponent never reaches is worth 0 to everyone and is skipped by the caller.
    fn cfr(&mut self, node: usize, t: usize, opp: &[f32], out: &mut [f32], scratch: &mut [f32]) {
        let g = self.game;
        let (player, edges, offset) = match g.nodes[node] {
            Node::Decision { player, edges, offset, .. } => (player as usize, g.actions(edges), offset as usize),
            Node::Chance { deals, .. } => return self.deal(deals, t, opp, out, scratch),
            _ => return terminal(g, node, t, opp, out),
        };
        if g.on_river(node) {
            return self.river(node, t, opp, out);
        }
        let (na, nh, nt) = (edges.len(), g.hands[player].cards.len(), out.len());
        let block = offset..offset + na * nh;
        let (strategy, rest) = scratch.split_at_mut(na * nh);
        let (tmp, rest) = rest.split_at_mut(nh);
        current_strategy(&self.store.regrets[block.clone()], strategy, tmp);
        if player == t {
            let (values, rest) = rest.split_at_mut(na * nh);
            out.fill(0.0);
            for ((e, v), s) in edges.iter().zip(values.chunks_exact_mut(nh)).zip(strategy.chunks_exact(nh)) {
                self.cfr(e.child as usize, t, opp, v, rest);
                out.iter_mut().zip(s).zip(v).for_each(|((o, &s), &mut v)| *o += s * v);
            }
            self.store.add_regrets(node, block, values, out, self.w);
        } else {
            // the opponent's reach here is the acting player's own reach
            let (reach, rest) = rest.split_at_mut(na * nh);
            self.store.add_strategy(node, block, strategy, opp, reach, self.w);
            let (v, rest) = rest.split_at_mut(nt);
            out.fill(0.0);
            for (e, r) in edges.iter().zip(reach.chunks_exact(nh)) {
                if r.iter().any(|&r| r > 0.0) {
                    self.cfr(e.child as usize, t, r, v, rest);
                    out.iter_mut().zip(v.iter()).for_each(|(o, &v)| *o += v);
                }
            }
        }
    }

    /// `cfr` on a whole river subtree, in three steps so its terminals can be evaluated four at a time (`terminals`):
    /// reaches down, terminals, values up. Same operations per value as `cfr`, so the same bits.
    fn river(&mut self, root: usize, t: usize, opp: &[f32], out: &mut [f32]) {
        let g = self.game;
        let nt = out.len();
        let mut rv = std::mem::take(self.river);
        rv.steps.clear();
        rv.folds.clear();
        rv.showdowns.clear();
        rv.reach.clear();
        rv.reach.extend_from_slice(opp);
        let mut slot = FULL_BOARD;
        let mut n_values = nt; // block 0: the root's values
        rv.todo.clear();
        rv.todo.push((root as u32, 0, 0));
        while let Some((node, reach, value)) = rv.todo.pop() {
            let (player, edges, offset) = match g.nodes[node as usize] {
                Node::Decision { player, edges, offset, .. } => (player as usize, g.actions(edges), offset as usize),
                Node::Fold { folder, x } => {
                    let u = g.cfg.fold_worth(t, folder as usize, x);
                    rv.folds.push(Terminal { reach, value, mean: u as f32, half: 0.0, tie: 0.0 });
                    continue;
                }
                Node::Showdown { x, slot: s } => {
                    slot = s as usize;
                    let (mean, half, tie) = showdown_f32(g, t, x);
                    rv.showdowns.push(Terminal { reach, value, mean, half, tie });
                    continue;
                }
                _ => unreachable!(),
            };
            let (na, nh) = (edges.len(), g.hands[player].cards.len());
            let mut step = Step { node, value, children: n_values, reached: 0 };
            n_values += na * nt;
            if player == t {
                step.reached = u32::MAX;
                rv.todo.extend(edges.iter().enumerate().map(|(a, e)| (e.child, reach, step.children + a * nt)));
            } else {
                let block = offset..offset + na * nh;
                let at = rv.reach.len();
                rv.reach.resize(at + na * nh, 0.0);
                let (before, below) = rv.reach.split_at_mut(at);
                let own = &before[reach..reach + nh];
                rv.strategy.resize(na * nh, 0.0);
                rv.total.resize(nh, 0.0);
                current_strategy(&self.store.regrets[block.clone()], &mut rv.strategy, &mut rv.total);
                self.store.add_strategy(node as usize, block, &mut rv.strategy, own, below, self.w);
                for (a, (e, r)) in edges.iter().zip(below.chunks_exact(nh)).enumerate() {
                    if r.iter().any(|&r| r > 0.0) {
                        step.reached |= 1 << a;
                        rv.todo.push((e.child, at + a * nh, step.children + a * nt));
                    }
                }
            }
            rv.steps.push(step);
        }
        if rv.values.len() < n_values {
            rv.values.resize(n_values, 0.0);
        }
        for f in rv.folds.chunks(4) {
            terminals::<false>(g, t, slot, f, &rv.reach, &mut rv.values, &mut rv.sorted);
        }
        for f in rv.showdowns.chunks(4) {
            terminals::<true>(g, t, slot, f, &rv.reach, &mut rv.values, &mut rv.sorted);
        }
        for &Step { node, value, children, reached } in rv.steps.iter().rev() {
            let node = node as usize;
            let Node::Decision { player, edges, offset, .. } = g.nodes[node] else { unreachable!() };
            let na = g.actions(edges).len();
            let (above, values) = rv.values.split_at_mut(children);
            let (sum, values) = (&mut above[value..value + nt], &mut values[..na * nt]);
            sum.fill(0.0);
            if player as usize == t {
                let block = offset as usize..offset as usize + na * nt;
                rv.strategy.resize(na * nt, 0.0);
                rv.total.resize(nt, 0.0);
                current_strategy(&self.store.regrets[block.clone()], &mut rv.strategy, &mut rv.total);
                for (v, s) in values.chunks_exact(nt).zip(rv.strategy.chunks_exact(nt)) {
                    sum.iter_mut().zip(s).zip(v).for_each(|((o, &s), &v)| *o += s * v);
                }
                self.store.add_regrets(node, block, values, sum, self.w);
            } else {
                for (a, v) in values.chunks_exact(nt).enumerate() {
                    if reached >> a & 1 == 1 {
                        sum.iter_mut().zip(v).for_each(|(o, &v)| *o += v);
                    }
                }
            }
        }
        out.copy_from_slice(&rv.values[..nt]);
        *self.river = rv;
    }

    /// Chance node: averages the next street's values over the cards dealt.
    fn deal(&mut self, deals: Span, t: usize, opp: &[f32], out: &mut [f32], scratch: &mut [f32]) {
        let g = self.game;
        let deals = g.deals(deals);
        // two hands leave 4 fewer cards than the board alone
        let k = 1.0 / (deals.len() - 4) as f32;
        let (reach, rest) = scratch.split_at_mut(opp.len());
        let (v, rest) = rest.split_at_mut(out.len());
        out.fill(0.0);
        for d in deals {
            if d.perm == 0 {
                reach.copy_from_slice(opp);
                g.hands[1 - t].with_card[d.card as usize].iter().for_each(|&h| reach[h] = 0.0);
                if reach.iter().any(|&r| r > 0.0) {
                    self.cfr(d.child as usize, t, reach, v, rest);
                    // the traverser's hands holding the card cannot be there
                    g.hands[t].with_card[d.card as usize].iter().for_each(|&h| v[h] = 0.0);
                } else {
                    v.fill(0.0);
                }
                out.iter_mut().zip(v.iter()).for_each(|(o, &v)| *o += k * v);
            } else {
                out.iter_mut().zip(&g.perm_from[t][d.perm as usize]).for_each(|(o, &from)| *o += k * v[from as usize]);
            }
        }
    }
}

/// Regret matching on one node's block; `total` is scratch of one value per hand.
fn current_strategy<T: Cell>(regrets: &[T], strategy: &mut [f32], total: &mut [f32]) {
    let nh = total.len();
    total.fill(0.0);
    for (s, r) in strategy.chunks_exact_mut(nh).zip(regrets.chunks_exact(nh)) {
        for ((s, &r), t) in s.iter_mut().zip(r).zip(total.iter_mut()) {
            *s = if r.get() > 0.0 { r.get() } else { 0.0 };
            *t += *s;
        }
    }
    let uniform = nh as f32 / strategy.len() as f32;
    for s in strategy.chunks_exact_mut(nh) {
        for (s, &t) in s.iter_mut().zip(total.iter()) {
            *s = if t > 0.0 { *s / t } else { uniform };
        }
    }
}

/// Sets `out[h]` to `u` times the opponent reach compatible with each hand of `t`.
fn compatible(g: &Game, t: usize, opp: &[f32], u: f32, out: &mut [f32]) {
    let mut sums = Sums { card: [0.0; 64], all: 0.0 };
    for (&c, &r) in g.hands[1 - t].cards.iter().zip(opp) {
        sums.add(c, r);
    }
    for ((o, &c), same) in out.iter_mut().zip(&g.hands[t].cards).zip(&g.same[t]) {
        // the identical combo is subtracted twice, so it is added back once
        *o = u * (sums.compatible(c) + same.map_or(0.0, |j| opp[j]));
    }
}

/// Adds to `out`, for every hand of `t` that exists on the board of `slot`, `mean` x compatible opponent reach + `half` x
/// (reach it beats - reach it loses to) + `tie` x reach it ties with.
///
/// With T the compatible total, L the part strictly weaker and E the part equal, beats - loses = L + (L + E) - T: one
/// ascending sweep is enough when every opponent hand is added once when its strength is reached and once more when it
/// is passed. The weights are folded into the per-card sums, which start at (mean - half) x T.
pub(crate) fn showdown(g: &Game, t: usize, opp: &[f32], slot: usize, mean: f32, half: f32, tie: f32, out: &mut [f32]) {
    let (mine, theirs): (&Hands, &Hands) = (&g.hands[t], &g.hands[1 - t]);
    let (ms, ts) = (&mine.strength[slot][..], &theirs.strength[slot][..]);
    let (mo, to) = (&mine.sorted[slot][..], &theirs.sorted[slot][..]);
    let mut sums = Sums { card: [0.0; 64], all: 0.0 };
    for &(a, b, o) in to {
        sums.add((a, b), opp[o as usize]);
    }
    sums.card.iter_mut().for_each(|c| *c *= mean - half);
    sums.all *= mean - half;
    let (mut reached, mut passed) = (0, 0);
    for &(a, b, h) in mo {
        let h = h as usize;
        while reached < to.len() && ts[to[reached].2 as usize] <= ms[h] {
            let (a, b, o) = to[reached];
            sums.add((a, b), (half + tie) * opp[o as usize]);
            reached += 1;
        }
        while passed < reached && ts[to[passed].2 as usize] < ms[h] {
            let (a, b, o) = to[passed];
            sums.add((a, b), (half - tie) * opp[o as usize]);
            passed += 1;
        }
        let same = g.same[t][h].map_or(0.0, |j| opp[j]);
        out[h] += sums.compatible((a, b)) + (mean + tie) * same;
    }
}

/// `CardSums` in f32 (64 entries: indexing by a masked card needs no bounds check).
struct Sums {
    card: [f32; 64],
    all: f32,
}

impl Sums {
    #[inline(always)]
    fn add(&mut self, (a, b): (u8, u8), r: f32) {
        self.card[(a & 63) as usize] += r;
        self.card[(b & 63) as usize] += r;
        self.all += r;
    }
    #[inline(always)]
    fn compatible(&self, (a, b): (u8, u8)) -> f32 {
        self.all - self.card[(a & 63) as usize] - self.card[(b & 63) as usize]
    }
}

/// Buffers of `Pass::river`, reused from one subtree to the next.
#[derive(Default)]
struct River {
    /// (node, offset of the opponent's reach in `reach`, offset of the node's values in `values`)
    todo: Vec<(u32, usize, usize)>,
    /// Decision nodes, parents first.
    steps: Vec<Step>,
    folds: Vec<Terminal>,
    showdowns: Vec<Terminal>,
    reach: Vec<f32>,
    values: Vec<f32>,
    strategy: Vec<f32>,
    total: Vec<f32>,
    sorted: Vec<[f32; 4]>,
}

struct Step {
    node: u32,
    value: usize,
    /// Offset in `values` of the first child's values (the others follow).
    children: usize,
    /// Bit a: the opponent reaches action a.
    reached: u32,
}

/// `mean` x compatible reach + `half` x (reach beaten - reach lost to) + `tie` x reach tied with, for the opponent reach at `reach`.
struct Terminal {
    reach: usize,
    value: usize,
    mean: f32,
    half: f32,
    tie: f32,
}

type Lanes = [f32; 4];

struct LaneSums {
    card: [Lanes; 64],
    all: Lanes,
}

impl LaneSums {
    #[inline(always)]
    fn add(&mut self, (a, b): (u8, u8), r: &Lanes) {
        let (a, b) = ((a & 63) as usize, (b & 63) as usize);
        for l in 0..4 {
            self.card[a][l] += r[l];
        }
        for l in 0..4 {
            self.card[b][l] += r[l];
        }
        for l in 0..4 {
            self.all[l] += r[l];
        }
    }
    #[inline(always)]
    fn compatible(&self, (a, b): (u8, u8)) -> Lanes {
        let (a, b) = (&self.card[(a & 63) as usize], &self.card[(b & 63) as usize]);
        std::array::from_fn(|l| self.all[l] - a[l] - b[l])
    }
}

/// Up to four terminals of one river (same `slot`) in SIMD lanes: `compatible` (folds) or `showdown`, per lane.
#[inline(never)]
fn terminals<const SHOWDOWN: bool>(g: &Game, t: usize, slot: usize, jobs: &[Terminal], reach: &[f32], values: &mut [f32], lanes: &mut Vec<Lanes>) {
    let (mine, theirs): (&Hands, &Hands) = (&g.hands[t], &g.hands[1 - t]);
    let (nt, no) = (mine.cards.len(), theirs.cards.len());
    // unused lanes repeat the first job
    let job = |l: usize| jobs.get(l).unwrap_or(&jobs[0]);
    let r: [&[f32]; 4] = std::array::from_fn(|l| &reach[job(l).reach..][..no]);
    let tie: Lanes = std::array::from_fn(|l| job(l).mean);
    let win: Lanes = std::array::from_fn(|l| job(l).half);
    // a hand tied with counts `tie` more than the mean while it is read
    let (up, down): (Lanes, Lanes) = (std::array::from_fn(|l| win[l] + job(l).tie), std::array::from_fn(|l| win[l] - job(l).tie));
    let level: Lanes = std::array::from_fn(|l| job(l).mean + job(l).tie);
    lanes.resize(no + 1 + nt, [0.0; 4]);
    let (opp, out) = lanes.split_at_mut(no + 1);
    let ([r0, r1, r2, r3], cards) = (r, &theirs.cards[..]);
    let mut sums = LaneSums { card: [[0.0; 4]; 64], all: [0.0; 4] };
    for ((((x, &a), &b), &c), &d) in opp.iter_mut().zip(r0).zip(r1).zip(r2).zip(r3) {
        *x = [a, b, c, d];
    }
    // `same_or_end` points here for a hand the opponent does not hold
    opp[no] = [0.0; 4];
    let same = &g.same_or_end[t][..nt];
    if !SHOWDOWN {
        for (x, &c) in opp.iter().zip(cards) {
            sums.add(c, x);
        }
        for ((o, &c), &j) in out.iter_mut().zip(&mine.cards).zip(same) {
            let (v, s) = (sums.compatible(c), &opp[j as usize]);
            *o = std::array::from_fn(|l| tie[l] * (v[l] + s[l]));
        }
    } else {
        let to = &theirs.sorted[slot][..];
        for &(a, b, o) in to {
            sums.add((a, b), &opp[o as usize]);
        }
        for c in sums.card.iter_mut().chain([&mut sums.all]) {
            for l in 0..4 {
                c[l] *= tie[l] - win[l];
            }
        }
        out.fill([0.0; 4]);
        let double: Lanes = win.map(|w| 2.0 * w);
        let (mo, mut j, mut i) = (&mine.sorted[slot][..], 0, 0);
        for &[below, equal, read] in &g.merge[t][slot] {
            for &(a, b, o) in &to[j..below as usize] {
                let x = &opp[o as usize];
                sums.add((a, b), &std::array::from_fn(|l| double[l] * x[l]));
            }
            let ties = &to[below as usize..equal as usize];
            for &(a, b, o) in ties {
                let x = &opp[o as usize];
                sums.add((a, b), &std::array::from_fn(|l| up[l] * x[l]));
            }
            for &(a, b, h) in &mo[i..read as usize] {
                let (v, s) = (sums.compatible((a, b)), &opp[same[h as usize] as usize]);
                out[h as usize] = std::array::from_fn(|l| v[l] + level[l] * s[l]);
            }
            for &(a, b, o) in ties {
                let x = &opp[o as usize];
                sums.add((a, b), &std::array::from_fn(|l| down[l] * x[l]));
            }
            (j, i) = (equal as usize, read as usize);
        }
    }
    for (l, j) in jobs.iter().enumerate() {
        values[j.value..j.value + nt].iter_mut().zip(out.iter()).for_each(|(v, o)| *v = o[l]);
    }
}

/// `Config::showdown_worth` in f32.
fn showdown_f32(g: &Game, t: usize, x: f64) -> (f32, f32, f32) {
    if g.cfg.utility.is_none() {
        let half = g.cfg.pot as f32 / 2.0;
        return (half, half + x as f32, 0.0);
    }
    let (mean, half, tie) = g.cfg.showdown_worth(t, x);
    (mean as f32, half as f32, tie as f32)
}

/// `Pass::cfr` at a fold, showdown or runout node.
#[inline(never)]
fn terminal(g: &Game, node: usize, t: usize, opp: &[f32], out: &mut [f32]) {
    match g.nodes[node] {
        Node::Fold { folder, x } => {
            let u = g.cfg.fold_worth(t, folder as usize, x);
            compatible(g, t, opp, u as f32, out);
        }
        Node::Showdown { x, slot } => {
            out.fill(0.0);
            let (mean, half, tie) = showdown_f32(g, t, x);
            showdown(g, t, opp, slot as usize, mean, half, tie, out);
        }
        Node::Runout { x, slot } => {
            let (mean, win, tie) = showdown_f32(g, t, x);
            compatible(g, t, opp, mean, out);
            if slot as usize == FULL_BOARD {
                for (&r, row) in opp.iter().zip(g.runout[t].chunks_exact(out.len())) {
                    if r > 0.0 {
                        let k = r * win / g.runouts as f32;
                        out.iter_mut().zip(row).for_each(|(v, &d)| *v += k * d);
                    }
                }
                for (&r, row) in opp.iter().zip(g.runout_ties[t].chunks_exact(out.len())) {
                    if r > 0.0 {
                        let k = r * tie / g.runouts as f32;
                        out.iter_mut().zip(row).for_each(|(v, &d)| *v += k * d);
                    }
                }
            } else {
                for s in g.slots(slot as usize) {
                    showdown(g, t, opp, s, 0.0, win / 44.0, tie / 44.0, out);
                }
            }
        }
        Node::Decision { .. } | Node::Chance { .. } => unreachable!(),
    }
}

/// What stays the same all the way down a `best` walk.
struct Best<'a, T> {
    g: &'a Game,
    sums: &'a [T],
    t: usize,
    skewed: Option<Skewed<'a>>,
    /// `t` plays its average strategy instead of a best response.
    average: bool,
}

/// Values of `t`'s best response to the opponent's average (or skewed) strategy, from a reach that is not all zero.
#[inline(never)]
fn best<T: Cell>(b: &Best<T>, node: usize, at: Place, opp: &[f32], out: &mut [f32], scratch: &mut [f32]) {
    let &Best { g, sums, t, skewed, average } = b;
    match g.nodes[node] {
        Node::Decision { player, x, edges, offset } => {
            let (edges, nh) = (g.actions(edges), g.hands[player as usize].cards.len());
            let (v, rest) = scratch.split_at_mut(out.len());
            if player as usize == t && average {
                let (strategy, rest) = rest.split_at_mut(edges.len() * nh);
                let (total, rest) = rest.split_at_mut(nh);
                current_strategy(&sums[offset as usize..offset as usize + edges.len() * nh], strategy, total);
                out.fill(0.0);
                for (e, s) in edges.iter().zip(strategy.chunks_exact(nh)) {
                    best(b, e.child as usize, at, opp, v, rest);
                    out.iter_mut().zip(s).zip(v.iter()).for_each(|((o, &s), &v)| *o += s * v);
                }
                return;
            }
            if player as usize == t {
                out.fill(f32::NEG_INFINITY);
                for e in edges {
                    best(b, e.child as usize, at, opp, v, rest);
                    out.iter_mut().zip(v.iter()).for_each(|(o, &v)| *o = if v > *o { v } else { *o });
                }
                return;
            }
            let block = offset as usize..offset as usize + edges.len() * nh;
            let (reach, rest) = rest.split_at_mut(edges.len() * nh);
            let (total, rest) = rest.split_at_mut(nh);
            current_strategy(&sums[block], reach, total);
            if let Some(s) = skewed {
                let kinds: Vec<ActionKind> = edges.iter().map(|e| e.action.kind).collect();
                let call = (x[1 - player as usize] - x[player as usize]).max(0.0);
                let price = call / (g.cfg.pot + x[0] + x[1] + call);
                skew::apply(&s.skew.streets[at.street], &kinds, s.at(g, at), price as f32, reach);
            }
            out.fill(0.0);
            for (e, r) in edges.iter().zip(reach.chunks_exact_mut(nh)) {
                r.iter_mut().zip(opp).for_each(|(r, &o)| *r *= o);
                if r.iter().any(|&r| r > 0.0) {
                    best(b, e.child as usize, at, r, v, rest);
                    out.iter_mut().zip(v.iter()).for_each(|(o, &v)| *o += v);
                }
            }
        }
        Node::Chance { deals, .. } => {
            let deals = g.deals(deals);
            let k = 1.0 / (deals.len() - 4) as f32;
            let (reach, rest) = scratch.split_at_mut(opp.len());
            let (v, rest) = rest.split_at_mut(out.len());
            out.fill(0.0);
            for d in deals {
                if d.perm == 0 {
                    reach.copy_from_slice(opp);
                    g.hands[1 - t].with_card[d.card as usize].iter().for_each(|&h| reach[h] = 0.0);
                    v.fill(0.0);
                    if reach.iter().any(|&r| r > 0.0) {
                        best(b, d.child as usize, at.deal(g, d.card), reach, v, rest);
                        g.hands[t].with_card[d.card as usize].iter().for_each(|&h| v[h] = 0.0);
                    }
                }
                out.iter_mut().zip(&g.perm_from[t][d.perm as usize]).for_each(|(o, &from)| *o += k * v[from as usize]);
            }
        }
        _ => terminal(g, node, t, opp, out),
    }
}
