//! 5..7 card evaluator. Same encoding and score layout as `src/lib/evaluator.ts`
//! (card = rank << 2 | suit, score = category << 20 | kicker nibbles), so scores compare 1:1.

fn high_bit(m: u32) -> u32 {
    31 - m.leading_zeros()
}

/// Highest straight rank (0..12) in a 13-bit rank mask; wheel => 3. None if no straight.
fn straight_high(mask: u32) -> Option<u32> {
    let m = (mask << 1) | ((mask >> 12) & 1);
    let s = m & (m >> 1) & (m >> 2) & (m >> 3) & (m >> 4);
    if s == 0 {
        None
    } else {
        Some(high_bit(s) + 3)
    }
}

fn top_bits(mut mask: u32, n: u32) -> u32 {
    let mut v = 0;
    for _ in 0..n {
        let b = high_bit(mask);
        v = (v << 4) | b;
        mask &= !(1 << b);
    }
    v
}

pub fn evaluate(cards: &[u8]) -> u32 {
    let mut counts = [0u8; 13];
    let mut suit_masks = [0u32; 4];
    let mut rank_mask = 0u32;
    for &c in cards {
        let r = (c >> 2) as usize;
        counts[r] += 1;
        suit_masks[(c & 3) as usize] |= 1 << r;
        rank_mask |= 1 << r;
    }
    for &sm in &suit_masks {
        if sm.count_ones() >= 5 {
            if let Some(sh) = straight_high(sm) {
                return (8 << 20) | sh;
            }
            return (5 << 20) | top_bits(sm, 5);
        }
    }
    let (mut quad, mut trip1, mut trip2, mut pair1, mut pair2) = (-1i32, -1i32, -1i32, -1i32, -1i32);
    for r in (0..13).rev() {
        match counts[r as usize] {
            4 => quad = r,
            3 => {
                if trip1 < 0 {
                    trip1 = r
                } else if trip2 < 0 {
                    trip2 = r
                }
            }
            2 => {
                if pair1 < 0 {
                    pair1 = r
                } else if pair2 < 0 {
                    pair2 = r
                }
            }
            _ => {}
        }
    }
    if quad >= 0 {
        let q = quad as u32;
        return (7 << 20) | (q << 4) | high_bit(rank_mask & !(1 << q));
    }
    if trip1 >= 0 {
        let p = trip2.max(pair1);
        if p >= 0 {
            return (6 << 20) | ((trip1 as u32) << 4) | p as u32;
        }
    }
    if let Some(sh) = straight_high(rank_mask) {
        return (4 << 20) | sh;
    }
    if trip1 >= 0 {
        let t = trip1 as u32;
        return (3 << 20) | (t << 8) | top_bits(rank_mask & !(1 << t), 2);
    }
    if pair2 >= 0 {
        let (p1, p2) = (pair1 as u32, pair2 as u32);
        let rest = rank_mask & !(1 << p1) & !(1 << p2);
        return (2 << 20) | (p1 << 8) | (p2 << 4) | high_bit(rest);
    }
    if pair1 >= 0 {
        let p = pair1 as u32;
        return (1 << 20) | (p << 12) | top_bits(rank_mask & !(1 << p), 3);
    }
    top_bits(rank_mask, 5)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn c(s: &str) -> u8 {
        let r = "23456789TJQKA".find(&s[0..1]).unwrap() as u8;
        let su = "cdhs".find(&s[1..2]).unwrap() as u8;
        (r << 2) | su
    }
    fn ev(s: &str) -> u32 {
        let v: Vec<u8> = s.split(' ').map(c).collect();
        evaluate(&v)
    }
    #[test]
    fn categories() {
        assert_eq!(ev("Ah Kh Qh Jh Th 2c 3d") >> 20, 8);
        assert_eq!(ev("Ah 2h 3h 4h 5h 9c 9d") >> 20, 8);
        assert_eq!(ev("9c 9d 9h 9s 2c") >> 20, 7);
        assert_eq!(ev("9c 9d 9h 2s 2c Kd") >> 20, 6);
        assert_eq!(ev("Ah 7h 3h 4h 9h") >> 20, 5);
        assert_eq!(ev("Ac 2d 3h 4s 5c") >> 20, 4);
        assert_eq!(ev("9c 9d 9h 2s 4c") >> 20, 3);
        assert_eq!(ev("9c 9d 4h 4s Kc") >> 20, 2);
        assert_eq!(ev("9c 9d 4h 5s Kc") >> 20, 1);
        assert_eq!(ev("9c 2d 4h 5s Kc") >> 20, 0);
    }
    #[test]
    fn ordering() {
        assert!(ev("Ac 2d 3h 4s 5c") < ev("2c 3d 4h 5s 6c")); // wheel < six-high straight
        assert!(ev("Ac Ad Kh Ks 2c 2d 3h") > ev("Ac Ad Qh Qs Jc Jd 3h"));
        assert_eq!(ev("Ac Kd 7h 7s 2c 2d Qh"), ev("Ac Kd 7h 7s 2h 2s Qc"));
    }
}
