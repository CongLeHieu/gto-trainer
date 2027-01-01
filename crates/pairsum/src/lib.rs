#![no_std]
//! out[h] = sum over the packed classes x of table[x][h] * w[x], additions in the order of the packed list (so bit for bit the
//! sums of `mul` in src/lib/preflopTree.ts). `table` is stored by opponent class, 170 doubles a row (169 and a pad).
use core::arch::wasm32::*;
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! { unreachable() }
const ROW: usize = 170;
#[no_mangle]
pub unsafe extern "C" fn sum(table: *const f64, idx: *const u32, w: *const f64, cnt: usize, out: *mut f64) {
    let mut h = 0;
    while h < ROW {
        let n = if ROW - h >= 16 { 8 } else { (ROW - h) / 2 };
        if n == 8 {
            let mut s = [f64x2_splat(0.0); 8];
            let mut i = 0;
            while i < cnt {
                let p = table.add(*idx.add(i) as usize * ROW + h) as *const v128;
                let x = v128_load64_splat(w.add(i) as *const u64);
                let mut j = 0;
                while j < 8 { s[j] = f64x2_add(s[j], f64x2_mul(v128_load(p.add(j)), x)); j += 1; }
                i += 1;
            }
            let mut j = 0;
            while j < 8 { v128_store((out.add(h) as *mut v128).add(j), s[j]); j += 1; }
            h += 16;
        } else {
            let mut s = f64x2_splat(0.0);
            let mut i = 0;
            while i < cnt {
                s = f64x2_add(s, f64x2_mul(v128_load(table.add(*idx.add(i) as usize * ROW + h) as *const v128), v128_load64_splat(w.add(i) as *const u64)));
                i += 1;
            }
            v128_store(out.add(h) as *mut v128, s);
            h += 2;
        }
    }
}
