//! Vector-form Discounted CFR (Brown & Sandholm 2019, alpha = 1.5, beta = 0, gamma = 2) on the
//! turn / river game, with exact best responses for the exploitability metric.
//!
//! Values are counterfactual: a vector over the traverser's hands, each entry the sum over
//! compatible opponent combos of (opponent reach x payoff), times the chance probability of the river
//! cards dealt on the way. Payoffs are chips relative to the start of the solve with the pot owned
//! by nobody: the winner gets `pot + x_loser`, the loser `-x_loser`, a tie gives each `pot / 2`.
//! The game is constant-sum (sum = pot).
//!
//! Regrets and strategy sums are stored as f32 (half the memory of f64; the arithmetic is f64).

use crate::game::{CardSums, Game, Node, FULL_BOARD};

const ALPHA: f64 = 1.5;
const GAMMA: f64 = 2.0;

pub struct Solver {
    pub game: Game,
    regrets: Vec<f32>,
    strategy_sum: Vec<f32>,
    pub iterations: u32,
}

#[derive(Clone, Copy)]
enum Mode {
    /// Expected value under both average strategies.
    Average,
    /// The traverser plays a best response to the opponent's average strategy.
    BestResponse,
}

/// DCFR discounts of one iteration.
#[derive(Clone, Copy)]
struct Discount {
    pos: f64,
    neg: f64,
    strat: f64,
}

impl Solver {
    pub fn new(game: Game) -> Solver {
        let n = game.buffer_len;
        Solver { game, regrets: vec![0.0; n], strategy_sum: vec![0.0; n], iterations: 0 }
    }

    pub fn run(&mut self, iterations: u32) {
        for _ in 0..iterations {
            // DCFR discounts what iterations 1..t-1 accumulated by (t-1)^a / ((t-1)^a + 1) and ((t-1)/t)^g
            let t = self.iterations as f64;
            let d = Discount { pos: t.powf(ALPHA) / (t.powf(ALPHA) + 1.0), neg: 0.5 /* beta = 0 */, strat: (t / (t + 1.0)).powf(GAMMA) };
            for p in 0..2 {
                let own = self.game.hands[p].weight.clone();
                let opp = self.game.hands[1 - p].weight.clone();
                self.cfr(0, p, &own, &opp, d);
            }
            self.iterations += 1;
        }
    }

    /// Current strategy (regret matching on positive regrets) of one decision node, [action][hand].
    fn current_strategy(&self, offset: usize, n_actions: usize, n_hands: usize) -> Vec<f64> {
        normalize(&self.regrets[offset..offset + n_actions * n_hands], n_actions, n_hands, |r| r.max(0.0))
    }

    /// Average strategy of one decision node, [action][hand].
    pub fn average_strategy(&self, node: usize) -> Vec<f64> {
        match &self.game.nodes[node] {
            Node::Decision { player, actions, offset, .. } => {
                let (na, nh) = (actions.len(), self.game.hands[*player].cards.len());
                normalize(&self.strategy_sum[*offset..offset + na * nh], na, nh, |x| x)
            }
            _ => Vec::new(),
        }
    }

    /// Reach vectors below river card `c`: hands holding it are zeroed.
    fn deal(&self, p: usize, reach: &[f64], c: u8) -> Vec<f64> {
        let mut r = reach.to_vec();
        for &h in &self.game.hands[p].with_card[c as usize] {
            r[h] = 0.0;
        }
        r
    }

    /// Sums `child(card)` over the river cards of a chance node, weighted by the chance probability; the traverser's
    /// hands holding a card get nothing from its branch (they cannot be there).
    fn chance_sum(&self, cards: &[u8], children: &[usize], t: usize, mut child: impl FnMut(usize, u8) -> Vec<f64>) -> Vec<f64> {
        let k = self.game.river_prob();
        let mut value = vec![0.0; self.game.hands[t].cards.len()];
        for (&c, &node) in cards.iter().zip(children) {
            let mut v = child(node, c);
            for &h in &self.game.hands[t].with_card[c as usize] {
                v[h] = 0.0;
            }
            value.iter_mut().zip(v).for_each(|(x, y)| *x += k * y);
        }
        value
    }

    fn cfr(&mut self, node: usize, t: usize, own: &[f64], opp: &[f64], d: Discount) -> Vec<f64> {
        let (player, children, offset) = match &self.game.nodes[node] {
            Node::Decision { player, children, offset, .. } => (*player, children.clone(), *offset),
            Node::Chance { cards, children, .. } => {
                let (cards, children) = (cards.clone(), children.clone());
                let k = self.game.river_prob();
                let mut value = vec![0.0; self.game.hands[t].cards.len()];
                for (&c, &ch) in cards.iter().zip(&children) {
                    let (own_c, opp_c) = (self.deal(t, own, c), self.deal(1 - t, opp, c));
                    let mut v = self.cfr(ch, t, &own_c, &opp_c, d);
                    for &h in &self.game.hands[t].with_card[c as usize] {
                        v[h] = 0.0;
                    }
                    value.iter_mut().zip(v).for_each(|(x, y)| *x += k * y);
                }
                return value;
            }
            _ => {
                let a = self.terminal(node, t, opp);
                if std::env::var("PF_CHECK").is_ok() {
                    let b = self.terminal_old(node, t, opp);
                    for h in 0..a.len() { if a[h].to_bits() != b[h].to_bits() { eprintln!("diff node {node} t {t} h {h} {} {}", a[h], b[h]); std::process::exit(1); } }
                }
                return a;
            }
        };
        let n_actions = children.len();
        let n_hands = self.game.hands[player].cards.len();
        let strategy = self.current_strategy(offset, n_actions, n_hands);
        if player == t {
            let mut child_values = Vec::with_capacity(n_actions);
            let mut node_value = vec![0.0; n_hands];
            for (a, &c) in children.iter().enumerate() {
                let reach: Vec<f64> = (0..n_hands).map(|h| own[h] * strategy[a * n_hands + h]).collect();
                let v = self.cfr(c, t, &reach, opp, d);
                for h in 0..n_hands {
                    node_value[h] += strategy[a * n_hands + h] * v[h];
                }
                child_values.push(v);
            }
            for a in 0..n_actions {
                for h in 0..n_hands {
                    let i = offset + a * n_hands + h;
                    let r = self.regrets[i] as f64;
                    self.regrets[i] = (r * if r > 0.0 { d.pos } else { d.neg } + child_values[a][h] - node_value[h]) as f32;
                    self.strategy_sum[i] = (self.strategy_sum[i] as f64 * d.strat + own[h] * strategy[a * n_hands + h]) as f32;
                }
            }
            node_value
        } else {
            let n_t = self.game.hands[t].cards.len();
            let mut value = vec![0.0; n_t];
            for (a, &c) in children.iter().enumerate() {
                let reach: Vec<f64> = (0..n_hands).map(|h| opp[h] * strategy[a * n_hands + h]).collect();
                let v = self.cfr(c, t, own, &reach, d);
                for h in 0..n_t {
                    value[h] += v[h];
                }
            }
            value
        }
    }

    /// Counterfactual values at a terminal node for player `t` against opponent reach `opp`.
    pub(crate) fn terminal(&self, node: usize, t: usize, opp: &[f64]) -> Vec<f64> {
        let mut out = vec![0.0; self.game.hands[t].cards.len()];
        self.terminal_into(node, t, opp, &mut out);
        out
    }

    pub(crate) fn terminal_old(&self, node: usize, t: usize, opp: &[f64]) -> Vec<f64> {
        let pot = self.game.cfg.pot;
        match &self.game.nodes[node] {
            Node::Fold { folder, x } => {
                let u = if *folder == t { -x[t] } else { pot + x[*folder] };
                self.game.compat_totals(t, opp).into_iter().map(|s| u * s).collect()
            }
            Node::Showdown { x, slot } => {
                let (win, lose, tie) = (pot + x[1 - t], -x[t], pot / 2.0);
                let (w, l, total) = self.showdown_sums(t, opp, *slot);
                (0..w.len()).map(|h| win * w[h] + lose * l[h] + tie * (total[h] - w[h] - l[h])).collect()
            }
            _ => unreachable!(),
        }
    }

    /// PROTOTYPE (perf P4-1): terminal values written into `out`, showdowns in one ascending sweep (no temporaries).
    fn terminal_into(&self, node: usize, t: usize, opp: &[f64], out: &mut [f64]) {
        let pot = self.game.cfg.pot;
        let mine = &self.game.hands[t];
        let theirs = &self.game.hands[1 - t];
        let same = &self.game.same[t];
        let mut total = CardSums::default();
        for (o, &c) in theirs.cards.iter().enumerate() {
            total.add(c, opp[o]);
        }
        match &self.game.nodes[node] {
            Node::Fold { folder, x } => {
                let u = if *folder == t { -x[t] } else { pot + x[*folder] };
                for (h, &c) in mine.cards.iter().enumerate() {
                    out[h] = u * (total.compatible(c) + same[h].map_or(0.0, |j| opp[j]));
                }
            }
            Node::Showdown { x, slot } => {
                let (win, lose, tie) = (pot + x[1 - t], -x[t], pot / 2.0);
                let (ms, ts) = (&mine.strength[*slot], &theirs.strength[*slot]);
                let (mo, to) = (&mine.order[*slot], &theirs.order[*slot]);
                // hands that do not exist on this river (hold the river card) get 0, as in showdown_sums
                if mo.len() != out.len() {
                    for (h, &c) in mine.cards.iter().enumerate() {
                        out[h] = tie * (total.compatible(c) + same[h].map_or(0.0, |j| opp[j]));
                    }
                }
                let (mut lt, mut le) = (CardSums::default(), CardSums::default());
                let (mut i, mut j) = (0, 0);
                for &h in mo {
                    let s = ms[h];
                    while i < to.len() && ts[to[i]] < s {
                        lt.add(theirs.cards[to[i]], opp[to[i]]);
                        i += 1;
                    }
                    while j < to.len() && ts[to[j]] <= s {
                        le.add(theirs.cards[to[j]], opp[to[j]]);
                        j += 1;
                    }
                    let c = mine.cards[h];
                    let w = lt.compatible(c);
                    let lec = le.compatible(c);
                    let l = total.compatible(c) - lec;
                    let tie_mass = lec - w + same[h].map_or(0.0, |k| opp[k]);
                    out[h] = win * w + lose * l + tie * tie_mass;
                }
            }
            Node::Decision { .. } | Node::Chance { .. } => unreachable!(),
        }
    }

    /// For each hand of `t`, compatible opponent reach that it beats (w), loses to (l), and in
    /// total, on the river of `slot`. Two sweeps over hands sorted by strength with per-card sums
    /// for card removal: O(hands) per call instead of O(hands^2). Opponent hands holding the river
    /// card must have reach 0 (they do below a chance node); the traverser's get w = l = 0.
    pub(crate) fn showdown_sums(&self, t: usize, opp: &[f64], slot: usize) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
        let mine = &self.game.hands[t];
        let theirs = &self.game.hands[1 - t];
        let (ms, ts) = (&mine.strength[slot], &theirs.strength[slot]);
        let (mo, to) = (&mine.order[slot], &theirs.order[slot]);
        let n = mine.cards.len();
        let (mut w, mut l) = (vec![0.0; n], vec![0.0; n]);
        // ascending: opponent hands strictly weaker
        let (mut sums, mut j) = (CardSums::default(), 0);
        for &h in mo {
            while j < to.len() && ts[to[j]] < ms[h] {
                let o = to[j];
                sums.add(theirs.cards[o], opp[o]);
                j += 1;
            }
            w[h] = sums.compatible(mine.cards[h]);
        }
        // descending: opponent hands strictly stronger
        let (mut sums, mut j) = (CardSums::default(), to.len());
        for &h in mo.iter().rev() {
            while j > 0 && ts[to[j - 1]] > ms[h] {
                let o = to[j - 1];
                sums.add(theirs.cards[o], opp[o]);
                j -= 1;
            }
            l[h] = sums.compatible(mine.cards[h]);
        }
        (w, l, self.game.compat_totals(t, opp))
    }

    /// Counterfactual values of player `t` at `node` against the opponent's average strategy.
    fn evaluate(&self, node: usize, t: usize, opp: &[f64], mode: Mode) -> Vec<f64> {
        let (player, children) = match &self.game.nodes[node] {
            Node::Decision { player, children, .. } => (*player, children),
            Node::Chance { cards, children, .. } => {
                return self.chance_sum(cards, children, t, |ch, c| self.evaluate(ch, t, &self.deal(1 - t, opp, c), mode));
            }
            _ => return self.terminal(node, t, opp),
        };
        let n_hands = self.game.hands[player].cards.len();
        let best_response = matches!(mode, Mode::BestResponse);
        // a best response ignores its own average strategy
        let strategy = if player == t && best_response { Vec::new() } else { self.average_strategy(node) };
        if player == t {
            let mut value = vec![if best_response { f64::NEG_INFINITY } else { 0.0 }; n_hands];
            for (a, &c) in children.iter().enumerate() {
                let v = self.evaluate(c, t, opp, mode);
                for h in 0..n_hands {
                    match mode {
                        Mode::Average => value[h] += strategy[a * n_hands + h] * v[h],
                        Mode::BestResponse => value[h] = value[h].max(v[h]),
                    }
                }
            }
            value
        } else {
            let mut value = vec![0.0; self.game.hands[t].cards.len()];
            for (a, &c) in children.iter().enumerate() {
                let reach: Vec<f64> = (0..n_hands).map(|h| opp[h] * strategy[a * n_hands + h]).collect();
                let v = self.evaluate(c, t, &reach, mode);
                value.iter_mut().zip(v).for_each(|(x, y)| *x += y);
            }
            value
        }
    }

    fn root_value(&self, t: usize, mode: Mode) -> f64 {
        let v = self.evaluate(0, t, &self.game.hands[1 - t].weight, mode);
        let w = &self.game.hands[t].weight;
        v.iter().zip(w).map(|(v, w)| v * w).sum::<f64>() / self.game.compatible_pairs
    }

    /// Exploitability of the average strategy profile in % of the starting pot:
    /// mean over the two players of (best-response value - equilibrium share).
    pub fn exploitability(&self) -> f64 {
        let br = self.root_value(0, Mode::BestResponse) + self.root_value(1, Mode::BestResponse);
        (br - self.game.cfg.pot) / 2.0 / self.game.cfg.pot * 100.0
    }

    /// Expected value (chips, start-of-solve basis) of each player under the average strategies.
    pub fn root_ev(&self, t: usize) -> f64 {
        self.root_value(t, Mode::Average)
    }

    /// Per-hand EV of player `t` at the root under the average strategies (chips), and per-hand
    /// equity against the opponent's full range (all-in to the river: averaged over the river cards
    /// on a turn board). Hands with no compatible opponent combo get 0.
    pub fn hand_ev_equity(&self, t: usize) -> (Vec<f64>, Vec<f64>) {
        let opp = &self.game.hands[1 - t].weight;
        let v = self.evaluate(0, t, opp, Mode::Average);
        let n = v.len();
        let (mut win, mut total) = (vec![0.0; n], vec![0.0; n]);
        let mut add = |slot: usize, opp: &[f64], skip: &[usize]| {
            let (w, l, tot) = self.showdown_sums(t, opp, slot);
            for h in 0..n {
                if !skip.contains(&h) {
                    win[h] += w[h] + (tot[h] - w[h] - l[h]) / 2.0;
                    total[h] += tot[h];
                }
            }
        };
        if self.game.cfg.board.len() == 5 {
            add(FULL_BOARD, opp, &[]);
        } else {
            for c in (0..52u8).filter(|c| !self.game.cfg.board.contains(c)) {
                add(c as usize, &self.deal(1 - t, opp, c), &self.game.hands[t].with_card[c as usize]);
            }
        }
        // EV normaliser: compatible opponent weight (the sum over river cards of `total` is that times 1 / river_prob)
        let compat = self.game.compat_totals(t, opp);
        let ev = (0..n).map(|h| if compat[h] > 0.0 { v[h] / compat[h] } else { 0.0 }).collect();
        let eq = (0..n).map(|h| if total[h] > 0.0 { win[h] / total[h] } else { 0.0 }).collect();
        (ev, eq)
    }
}

/// Normalises a node's [action][hand] block per hand after mapping each entry with `f`; a hand whose mapped entries
/// sum to 0 gets the uniform strategy.
fn normalize(block: &[f32], n_actions: usize, n_hands: usize, f: impl Fn(f64) -> f64) -> Vec<f64> {
    let mut s: Vec<f64> = block.iter().map(|&x| f(x as f64)).collect();
    for h in 0..n_hands {
        let total: f64 = (0..n_actions).map(|a| s[a * n_hands + h]).sum();
        for a in 0..n_actions {
            let v = &mut s[a * n_hands + h];
            *v = if total > 0.0 { *v / total } else { 1.0 / n_actions as f64 };
        }
    }
    s
}
