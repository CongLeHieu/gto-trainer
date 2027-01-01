//! Deliberately flawed play (T-11b, docs/BOTS.md): a player's average strategy with probability moved from one action to
//! another, by share and by hand strength. `Solver::action_ev` then gives the best response to that player.
//!
//! `src/lib/postflop/skew.ts` applies the same rule to the strategies the bot game plays from; `tests/skew.test.ts` keeps the
//! two equal.

use crate::game::ActionKind;

/// Values per street in the flat layout JS sends.
pub const FIELDS: usize = 10;
/// Place of `call_price` among them.
const CALL_PRICE: usize = 8;

/// The change on one street. Equities are against the opponent's whole range at the start of the street; shares are 0..1.
#[derive(Clone, Copy, Default, Debug)]
pub struct StreetSkew {
    /// Hands below this equity are weak.
    pub weak: f32,
    /// Weak hands: share of the checks that become a bet (the middle size).
    pub bluff: f32,
    /// Weak hands: share of the folds that become a raise (the smallest one; nothing when the tree has no raise).
    pub raise: f32,
    /// Share of the folds that become a call, for hands with at least `call_min` equity.
    pub call: f32,
    pub call_min: f32,
    /// Share of the calls that become a fold, for hands below `fold_max` equity.
    pub fold: f32,
    pub fold_max: f32,
    /// Share of the raises (all-in included) that become a call.
    pub soften: f32,
    /// A fold becomes a call only with at least `call_price` times the equity the call needs (`price`).
    pub call_price: f32,
    /// Weak hands: share of the bets (all-in included) that become a check.
    pub hold: f32,
}

#[derive(Clone, Copy, Default, Debug)]
pub struct Skew {
    pub player: usize,
    /// Flop, turn, river.
    pub streets: [StreetSkew; 3],
}

impl Skew {
    /// Three times `FIELDS` values in the order of `StreetSkew`; None when a value is not in 0..=1 (`call_price`: 0..=2), or when a fold would be
    /// moved more than once over.
    pub fn parse(player: usize, v: &[f64]) -> Option<Skew> {
        if player > 1 || v.len() != 3 * FIELDS || !v.iter().enumerate().all(|(i, x)| (0.0..=if i % FIELDS == CALL_PRICE { 2.0 } else { 1.0 }).contains(x)) {
            return None;
        }
        let mut streets = [StreetSkew::default(); 3];
        for (s, v) in streets.iter_mut().zip(v.chunks_exact(FIELDS)) {
            let f = |i: usize| v[i] as f32;
            *s = StreetSkew { weak: f(0), bluff: f(1), raise: f(2), call: f(3), call_min: f(4), fold: f(5), fold_max: f(6), soften: f(7), call_price: f(CALL_PRICE), hold: f(9) };
            if v[2] + v[3] > 1.0 {
                return None;
            }
        }
        Some(Skew { player, streets })
    }
}

/// Applies `k` to a strategy [action][hand] whose rows per hand sum to 1; `equity` per hand, `price`: what a call pays, as a share
/// of the pot with the call (0: no bet).
pub fn apply(k: &StreetSkew, kinds: &[ActionKind], equity: &[f32], price: f32, s: &mut [f32]) {
    let nh = equity.len();
    let find = |kind: ActionKind| kinds.iter().position(|&x| x == kind);
    let Some(fold) = find(ActionKind::Fold) else {
        let Some(check) = find(ActionKind::Check) else { return };
        let bets: Vec<usize> = (0..kinds.len()).filter(|&a| kinds[a] == ActionKind::Bet).collect();
        let Some(bet) = bets.get(bets.len() / 2).copied().or(find(ActionKind::AllIn)) else { return };
        for h in (0..nh).filter(|&h| equity[h] < k.weak) {
            let moved = k.bluff * s[check * nh + h];
            s[check * nh + h] -= moved;
            s[bet * nh + h] += moved;
            for a in (0..kinds.len()).filter(|&a| a != check) {
                let m = k.hold * s[a * nh + h];
                s[a * nh + h] -= m;
                s[check * nh + h] += m;
            }
        }
        return;
    };
    let Some(call) = find(ActionKind::Call) else { return };
    let raise = find(ActionKind::Raise);
    let call_min = k.call_min.max(k.call_price * price);
    for h in 0..nh {
        let (f, c) = (s[fold * nh + h], s[call * nh + h]);
        let up = if equity[h] < k.weak && raise.is_some() { k.raise * f } else { 0.0 };
        let on = if equity[h] >= call_min { k.call * f } else { 0.0 };
        let off = if equity[h] < k.fold_max { k.fold * c } else { 0.0 };
        let mut down = 0.0;
        for a in (0..kinds.len()).filter(|&a| a != fold && a != call) {
            let m = k.soften * s[a * nh + h];
            s[a * nh + h] -= m;
            down += m;
        }
        s[fold * nh + h] = f - up - on + off;
        s[call * nh + h] = c + on - off + down;
        if let Some(r) = raise {
            s[r * nh + h] += up;
        }
    }
}
