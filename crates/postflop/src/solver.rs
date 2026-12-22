//! Vector-form Discounted CFR (Brown & Sandholm 2019, alpha = 1.5, beta = 0, gamma = 2) on the
//! river game, with exact best responses for the exploitability metric.
//!
//! Values are counterfactual: a vector over the traverser's hands, each entry the sum over
//! compatible opponent combos of (opponent reach x payoff). Payoffs are chips relative to the
//! start of the river with the pot owned by nobody: the winner gets `pot + x_loser`, the loser
//! `-x_loser`, a tie gives each `pot / 2`. The game is constant-sum (sum = pot).

use crate::game::{CardSums, Game, Node};

const ALPHA: f64 = 1.5;
const GAMMA: f64 = 2.0;

pub struct Solver {
    pub game: Game,
    regrets: Vec<f64>,
    strategy_sum: Vec<f64>,
    pub iterations: u32,
}

enum Mode {
    /// Expected value under both average strategies.
    Average,
    /// The traverser plays a best response to the opponent's average strategy.
    BestResponse,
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
            // discounts applied to what was accumulated before this iteration
            let pos = t.powf(ALPHA) / (t.powf(ALPHA) + 1.0);
            let neg = 0.5; // beta = 0
            let strat = (t / (t + 1.0)).powf(GAMMA);
            for p in 0..2 {
                let own = self.game.hands[p].weight.clone();
                let opp = self.game.hands[1 - p].weight.clone();
                self.cfr(0, p, &own, &opp, pos, neg, strat);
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

    #[allow(clippy::too_many_arguments)]
    fn cfr(&mut self, node: usize, t: usize, own: &[f64], opp: &[f64], pos: f64, neg: f64, strat_disc: f64) -> Vec<f64> {
        let (player, children, offset) = match &self.game.nodes[node] {
            Node::Decision { player, children, offset, .. } => (*player, children.clone(), *offset),
            _ => return self.terminal(node, t, opp),
        };
        let n_actions = children.len();
        let n_hands = self.game.hands[player].cards.len();
        let strategy = self.current_strategy(offset, n_actions, n_hands);
        if player == t {
            let mut child_values = Vec::with_capacity(n_actions);
            let mut node_value = vec![0.0; n_hands];
            for (a, &c) in children.iter().enumerate() {
                let reach: Vec<f64> = (0..n_hands).map(|h| own[h] * strategy[a * n_hands + h]).collect();
                let v = self.cfr(c, t, &reach, opp, pos, neg, strat_disc);
                for h in 0..n_hands {
                    node_value[h] += strategy[a * n_hands + h] * v[h];
                }
                child_values.push(v);
            }
            for a in 0..n_actions {
                for h in 0..n_hands {
                    let i = offset + a * n_hands + h;
                    let r = self.regrets[i];
                    self.regrets[i] = r * if r > 0.0 { pos } else { neg } + child_values[a][h] - node_value[h];
                    self.strategy_sum[i] = self.strategy_sum[i] * strat_disc + own[h] * strategy[a * n_hands + h];
                }
            }
            node_value
        } else {
            let n_t = self.game.hands[t].cards.len();
            let mut value = vec![0.0; n_t];
            for (a, &c) in children.iter().enumerate() {
                let reach: Vec<f64> = (0..n_hands).map(|h| opp[h] * strategy[a * n_hands + h]).collect();
                let v = self.cfr(c, t, own, &reach, pos, neg, strat_disc);
                for h in 0..n_t {
                    value[h] += v[h];
                }
            }
            value
        }
    }

    /// Counterfactual values at a terminal node for player `t` against opponent reach `opp`.
    fn terminal(&self, node: usize, t: usize, opp: &[f64]) -> Vec<f64> {
        let pot = self.game.cfg.pot;
        match &self.game.nodes[node] {
            Node::Fold { folder, x } => {
                let u = if *folder == t { -x[t] } else { pot + x[*folder] };
                self.game.compat_totals(t, opp).into_iter().map(|s| u * s).collect()
            }
            Node::Showdown { x } => {
                let (win, lose, tie) = (pot + x[1 - t], -x[t], pot / 2.0);
                let (w, l, total) = self.showdown_sums(t, opp);
                (0..w.len()).map(|h| win * w[h] + lose * l[h] + tie * (total[h] - w[h] - l[h])).collect()
            }
            Node::Decision { .. } => unreachable!(),
        }
    }

    /// For each hand of `t`, compatible opponent reach that it beats (w), loses to (l), and in
    /// total. Two sweeps over hands sorted by strength with per-card sums for card removal:
    /// O(hands) per call instead of O(hands^2).
    pub(crate) fn showdown_sums(&self, t: usize, opp: &[f64]) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
        let mine = &self.game.hands[t];
        let theirs = &self.game.hands[1 - t];
        let n = mine.cards.len();
        let (mut w, mut l) = (vec![0.0; n], vec![0.0; n]);
        // ascending: opponent hands strictly weaker
        let (mut sums, mut j) = (CardSums::default(), 0);
        for &h in &mine.order {
            while j < theirs.order.len() && theirs.strength[theirs.order[j]] < mine.strength[h] {
                let o = theirs.order[j];
                sums.add(theirs.cards[o], opp[o]);
                j += 1;
            }
            w[h] = sums.compatible(mine.cards[h]);
        }
        // descending: opponent hands strictly stronger
        let (mut sums, mut j) = (CardSums::default(), theirs.order.len());
        for &h in mine.order.iter().rev() {
            while j > 0 && theirs.strength[theirs.order[j - 1]] > mine.strength[h] {
                let o = theirs.order[j - 1];
                sums.add(theirs.cards[o], opp[o]);
                j -= 1;
            }
            l[h] = sums.compatible(mine.cards[h]);
        }
        (w, l, self.game.compat_totals(t, opp))
    }

    /// Counterfactual values of player `t` at `node` against the opponent's average strategy.
    fn evaluate(&self, node: usize, t: usize, opp: &[f64], mode: &Mode) -> Vec<f64> {
        let (player, children) = match &self.game.nodes[node] {
            Node::Decision { player, children, .. } => (*player, children),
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

    fn root_value(&self, t: usize, mode: &Mode) -> f64 {
        let v = self.evaluate(0, t, &self.game.hands[1 - t].weight, mode);
        let w = &self.game.hands[t].weight;
        v.iter().zip(w).map(|(v, w)| v * w).sum::<f64>() / self.game.compatible_pairs
    }

    /// Exploitability of the average strategy profile in % of the starting pot:
    /// mean over the two players of (best-response value - equilibrium share).
    pub fn exploitability(&self) -> f64 {
        let br = self.root_value(0, &Mode::BestResponse) + self.root_value(1, &Mode::BestResponse);
        (br - self.game.cfg.pot) / 2.0 / self.game.cfg.pot * 100.0
    }

    /// Expected value (chips, river-start basis) of each player under the average strategies.
    pub fn root_ev(&self, t: usize) -> f64 {
        self.root_value(t, &Mode::Average)
    }

    /// Per-hand EV of player `t` at the root under the average strategies (chips), and per-hand
    /// showdown equity against the opponent's full range. Hands with no compatible opponent
    /// combo get 0.
    pub fn hand_ev_equity(&self, t: usize) -> (Vec<f64>, Vec<f64>) {
        let opp = &self.game.hands[1 - t].weight;
        let v = self.evaluate(0, t, opp, &Mode::Average);
        let (w, l, total) = self.showdown_sums(t, opp);
        let n = v.len();
        let mut ev = vec![0.0; n];
        let mut eq = vec![0.0; n];
        for h in 0..n {
            if total[h] > 0.0 {
                ev[h] = v[h] / total[h];
                let ties = total[h] - w[h] - l[h];
                eq[h] = (w[h] + ties / 2.0) / total[h];
            }
        }
        (ev, eq)
    }
}

/// Normalises a node's [action][hand] block per hand after mapping each entry with `f`; a hand whose mapped entries
/// sum to 0 gets the uniform strategy.
fn normalize(block: &[f64], n_actions: usize, n_hands: usize, f: impl Fn(f64) -> f64) -> Vec<f64> {
    let mut s: Vec<f64> = block.iter().map(|&x| f(x)).collect();
    for h in 0..n_hands {
        let total: f64 = (0..n_actions).map(|a| s[a * n_hands + h]).sum();
        for a in 0..n_actions {
            let v = &mut s[a * n_hands + h];
            *v = if total > 0.0 { *v / total } else { 1.0 / n_actions as f64 };
        }
    }
    s
}
