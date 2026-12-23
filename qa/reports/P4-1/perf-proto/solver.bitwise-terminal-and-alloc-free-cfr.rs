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
    pool: Vec<Vec<f64>>,
}

/// PROTOTYPE (perf P4-1): allocation-free CFR traversal; scratch vectors come from a free list.
struct Ctx<'a> {
    g: &'a Game,
    regrets: &'a mut [f32],
    strategy_sum: &'a mut [f32],
    pool: Vec<Vec<f64>>,
}

impl<'a> Ctx<'a> {
    fn take(&mut self, n: usize) -> Vec<f64> {
        let mut v = self.pool.pop().unwrap_or_default();
        v.clear();
        v.resize(n, 0.0);
        v
    }
    fn give(&mut self, v: Vec<f64>) {
        self.pool.push(v);
    }

    /// Writes the counterfactual values of `t` at `node` into `out` (len = t's hands).
    fn cfr(&mut self, node: usize, t: usize, own: &[f64], opp: &[f64], d: Discount, out: &mut [f64]) {
        let g = self.g;
        match &g.nodes[node] {
            Node::Decision { player, children, offset, .. } => {
                let (player, offset) = (*player, *offset);
                let n_actions = children.len();
                let n_hands = g.hands[player].cards.len();
                // current strategy (regret matching), same arithmetic as normalize()
                let mut strategy = self.take(n_actions * n_hands);
                for (i, x) in strategy.iter_mut().enumerate() {
                    *x = (self.regrets[offset + i] as f64).max(0.0);
                }
                for h in 0..n_hands {
                    let total: f64 = (0..n_actions).map(|a| strategy[a * n_hands + h]).sum();
                    for a in 0..n_actions {
                        let v = &mut strategy[a * n_hands + h];
                        *v = if total > 0.0 { *v / total } else { 1.0 / n_actions as f64 };
                    }
                }
                out.iter_mut().for_each(|x| *x = 0.0);
                let mut reach = self.take(if player == t { n_hands } else { n_hands });
                if player == t {
                    let mut cv = self.take(n_actions * n_hands);
                    for (a, &c) in children.iter().enumerate() {
                        for h in 0..n_hands {
                            reach[h] = own[h] * strategy[a * n_hands + h];
                        }
                        let v = &mut cv[a * n_hands..(a + 1) * n_hands];
                        self.cfr(c, t, &reach, opp, d, v);
                        for h in 0..n_hands {
                            out[h] += strategy[a * n_hands + h] * v[h];
                        }
                    }
                    for a in 0..n_actions {
                        for h in 0..n_hands {
                            let i = offset + a * n_hands + h;
                            let r = self.regrets[i] as f64;
                            self.regrets[i] = (r * if r > 0.0 { d.pos } else { d.neg } + cv[a * n_hands + h] - out[h]) as f32;
                            self.strategy_sum[i] = (self.strategy_sum[i] as f64 * d.strat + own[h] * strategy[a * n_hands + h]) as f32;
                        }
                    }
                    self.give(cv);
                } else {
                    let mut v = self.take(out.len());
                    for (a, &c) in children.iter().enumerate() {
                        for h in 0..n_hands {
                            reach[h] = opp[h] * strategy[a * n_hands + h];
                        }
                        self.cfr(c, t, own, &reach, d, &mut v);
                        for h in 0..out.len() {
                            out[h] += v[h];
                        }
                    }
                    self.give(v);
                }
                self.give(reach);
                self.give(strategy);
            }
            Node::Chance { cards, children, .. } => {
                let k = g.river_prob();
                out.iter_mut().for_each(|x| *x = 0.0);
                let (mut own_c, mut opp_c, mut v) = (self.take(own.len()), self.take(opp.len()), self.take(out.len()));
                for (&c, &ch) in cards.iter().zip(children) {
                    own_c.copy_from_slice(own);
                    for &h in &g.hands[t].with_card[c as usize] { own_c[h] = 0.0; }
                    opp_c.copy_from_slice(opp);
                    for &h in &g.hands[1 - t].with_card[c as usize] { opp_c[h] = 0.0; }
                    self.cfr(ch, t, &own_c, &opp_c, d, &mut v);
                    for &h in &g.hands[t].with_card[c as usize] { v[h] = 0.0; }
                    out.iter_mut().zip(v.iter()).for_each(|(x, y)| *x += k * y);
                }
                self.give(own_c); self.give(opp_c); self.give(v);
            }
            _ => terminal_into(g, node, t, opp, out),
        }
    }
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
        Solver { game, regrets: vec![0.0; n], strategy_sum: vec![0.0; n], iterations: 0, pool: Vec::new() }
    }

    pub fn run(&mut self, iterations: u32) {
        for _ in 0..iterations {
            // DCFR discounts what iterations 1..t-1 accumulated by (t-1)^a / ((t-1)^a + 1) and ((t-1)/t)^g
            let t = self.iterations as f64;
            let d = Discount { pos: t.powf(ALPHA) / (t.powf(ALPHA) + 1.0), neg: 0.5 /* beta = 0 */, strat: (t / (t + 1.0)).powf(GAMMA) };
            for p in 0..2 {
                let own = self.game.hands[p].weight.clone();
                let opp = self.game.hands[1 - p].weight.clone();
                if std::env::var("PF_OLD").is_ok() {
                    self.cfr(0, p, &own, &opp, d);
                } else {
                    let mut out = vec![0.0; own.len()];
                    let mut ctx = Ctx { g: &self.game, regrets: &mut self.regrets, strategy_sum: &mut self.strategy_sum, pool: std::mem::take(&mut self.pool) };
                    ctx.cfr(0, p, &own, &opp, d, &mut out);
                    self.pool = ctx.pool;
                }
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
        terminal_into(&self.game, node, t, opp, out)
    }
}

fn terminal_into(g: &Game, node: usize, t: usize, opp: &[f64], out: &mut [f64]) {
        let pot = g.cfg.pot;
        let mine = &g.hands[t];
        let theirs = &g.hands[1 - t];
        let same = &g.same[t];
        let mut total = CardSums::default();
        for (o, &c) in theirs.cards.iter().enumerate() {
            total.add(c, opp[o]);
        }
        match &g.nodes[node] {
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
                // variant B (bitwise identical to showdown_sums + combine): w in `out` on the way up, then l and the
                // combination on the way down; hands absent on this river keep w = l = 0 (value tie * total, zeroed later)
                let n = out.len();
                if mo.len() != n {
                    out.iter_mut().for_each(|v| *v = 0.0);
                }
                let (mut sums, mut j) = (CardSums::default(), 0);
                for &h in mo {
                    while j < to.len() && ts[to[j]] < ms[h] {
                        sums.add(theirs.cards[to[j]], opp[to[j]]);
                        j += 1;
                    }
                    out[h] = sums.compatible(mine.cards[h]);
                }
                let (mut sums, mut j) = (CardSums::default(), to.len());
                for &h in mo.iter().rev() {
                    while j > 0 && ts[to[j - 1]] > ms[h] {
                        sums.add(theirs.cards[to[j - 1]], opp[to[j - 1]]);
                        j -= 1;
                    }
                    let (w, l) = (out[h], sums.compatible(mine.cards[h]));
                    let tot = total.compatible(mine.cards[h]) + same[h].map_or(0.0, |k| opp[k]);
                    out[h] = win * w + lose * l + tie * (tot - w - l);
                }
                if mo.len() != n {
                    for &hh in &mine.with_card[*slot] {
                        out[hh] = tie * (total.compatible(mine.cards[hh]) + same[hh].map_or(0.0, |k| opp[k]));
                    }
                }
            }
            Node::Decision { .. } | Node::Chance { .. } => unreachable!(),
        }
}

impl Solver {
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
