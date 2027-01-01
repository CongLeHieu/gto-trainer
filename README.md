# Inlay

_Tìm nước đi chuẩn ở mọi mức stack._ (Tên cũ: GTO Trainer, rồi Nước Chuẩn; repo vẫn là `gto-trainer`.)

Webapp học poker theo hướng GTO (kiểu GTO Wizard, bản tối giản). Mọi tính toán (equity, solver) chạy **trong trình duyệt** bằng Web Worker → không cần server, host miễn phí.

## Tính năng

Năm mục: **Hôm nay** (kế hoạch luyện, lối vào cho người mới), **Luyện tập** (push/fold, preflop), **Chơi** (đấu bot, giải tay đôi, chơi cả giải), **Tra cứu** (lời giải, bảng push/fold, range, equity, ICM), **Soi hand** (lịch sử hand).

| Màn hình | Mô tả |
|---|---|
| **Luyện tập → Push/fold** | **Drill giải đấu**: tình huống push/fold ≤ 20bb tạo từ Thiết lập giải (giai đoạn early / bubble / ITM / bàn cuối, số ghế, khoảng stack, open shove hoặc gặp shove, PKO), chia tay ưu tiên tay sát ngưỡng; trả lời Shove/Call/Fold (phím `S`/`C`/`F`, `Space` = tiếp), chấm theo EV mất (bb; ICM thêm % prize pool và buy-in) với bậc Chuẩn / Ổn / Hơi lệch / Sai / Sai nặng, accuracy theo EV của phiên, lịch sử theo phiên / giai đoạn / loại tình huống (tài khoản hoặc trình duyệt). **Độ khó**: Cấp 1 Cơ bản (chỉ open shove, tay rõ ràng), Cấp 2 Trung bình (tay sát ngưỡng, cả call), Cấp 3 Nâng cao (+ chế độ RNG, 90% tay sát ngưỡng), Cấp 4 Chuyên gia (+ timebank 10 giây) hoặc Tự chọn; "Tự động" lên/xuống cấp theo 30 quyết định gần nhất (ngưỡng heuristic; lên Cấp 4 cần thêm Đúng tần suất ≥ 70% trên ≥ 5 tay hỗn hợp và thời gian quyết định trung vị ≤ 6 giây; Cấp 4 xuống cấp khi hết giờ ≥ 20%). **Chế độ RNG**: mỗi tay hiện một số RNG 0–99 kèm quy tắc; tay hỗn hợp (solver 10–90%, EV hai hành động chênh < 0.3bb) nên chơi theo số đó (RNG < tần suất × 100 → shove/call, ngược lại fold); mọi tay vẫn chấm theo EV, "Đúng/Sai tần suất" chỉ để tham khảo vì tần suất solver của các tay này chưa hội tụ hẳn, kèm thống kê "Đúng tần suất x/y tay hỗn hợp" — lưu ý: push/fold Nash gần như thuần (khoảng một nửa số node không có tay hỗn hợp), nên RNG chỉ để luyện kỷ luật tần suất, không thêm EV. **Chế độ tốc độ**: timebank 5 / 8 / 10 / 15 giây (tạm dừng khi ẩn trang hoặc mở Thiết lập), hết giờ tính như hành động tệ hơn theo EV (ít nhất Hơi lệch), kể cả khi bấm sau khi hết giờ; báo cáo thêm thời gian trung bình (và riêng các tay có timebank), số lần hết giờ và EV mất không tính hết giờ. **Báo cáo phiên**: accuracy, EV mất, theo giai đoạn / loại tình huống / vị trí / stack hiệu dụng / cấp độ, 10 lỗi nặng nhất và nút **Drill lại** chính các tình huống đó. |
| **Tra cứu → Lời giải** | Hai chế độ. **Push/fold ≤ 20bb**: một tình huống open shove / gặp shove từ Thiết lập giải, bảng 13×13 theo từng tay (tần suất, EV mỗi hành động, equity), so sánh chipEV ↔ ICM và có ↔ không bounty. **Preflop 15–60bb** (xấp xỉ, không phải solver đầy đủ): solver preflop CFR+ của chúng tôi (chipEV, mọi người cùng stack 15–60bb, số ghế / ante / cỡ open theo Thiết lập giải) cho các tình huống Mở bài (RFI: fold / raise / all-in), Gặp open raise (fold / call (chỉ BB) / 3-bet / all-in) và Gặp open shove (call / fold): bảng tỉ lệ hành động mỗi tay, EV từng hành động so với fold, equity vs range người open, tóm tắt range, exploitability. Sau flop không giải mà ước lượng bằng hệ số hiện thực hoá equity (giả định của chúng tôi, ghi rõ "xấp xỉ"); các nhánh all-in tính chính xác; mô hình một người theo (không squeeze / pot nhiều người). Giải theo yêu cầu trong Web Worker (~0.3–2 giây mỗi vị trí open, có cache). |
| **Tra cứu → Range** | Ma trận 13×13, tô range bằng chuột với brush tần suất, import/export dạng text (`22+, A2s+, AJo+, A5o:0.5`), lưu range vào DB. |
| **Tra cứu → Equity** | Equity Monte Carlo cho 2–6 người chơi, bài cụ thể hoặc range (gõ hoặc chọn trên lưới), có board. |
| **Tra cứu → Bảng push/fold** | Ba chế độ: Nhiều người (theo thiết lập giải), Heads-up (HU) và Nash chart. Heads-up: solver Nash push/fold (SB shove/fold vs BB call/fold) với stack tuỳ chọn, dùng ma trận equity 169×169 + fictitious play. |
| **Tra cứu → ICM** | Máy tính ICM (Malmuth–Harville): stack từng ghế (bb hoặc chip) + phần còn lại của sân theo stack trung bình, bảng trả thưởng từ thiết lập giải → % chip, $EV (% pool và buy-in), bounty PKO tách riêng, heatmap bubble factor giữa các ghế. |

> Range là trình soạn range, bắt đầu trống; "Nạp range giải đấu" lấy range từ lời giải có sẵn.

## Stack (100% free tier)

- **Frontend:** Vite + React + TypeScript (static site)
- **Hosting:** Vercel hoặc Cloudflare Pages (free, hỗ trợ repo private)
- **DB + Auth:** Supabase (Postgres free 500MB, đăng nhập bằng magic link email)

App vẫn chạy được khi chưa cấu hình Supabase (local mode, chỉ không lưu được dữ liệu).

## Chạy local

```bash
npm install
cp .env.example .env   # điền thông tin Supabase (tuỳ chọn)
npm run dev
```

Test: `npm test` · Build: `npm run build` (output trong `dist/`).

## Setup database (Supabase)

1. Tạo project tại https://supabase.com (free).
2. Dashboard → **SQL Editor** → chạy file [`supabase/schema.sql`](supabase/schema.sql) (tạo bảng `ranges`, `drill_results`, `tournament_settings`, `drill_decisions`, view `drill_stats`, bật Row Level Security).
3. **Project Settings → API**: copy `Project URL` và `anon public key` vào `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
4. **Authentication → URL Configuration**: thêm domain deploy (vd `https://gto-trainer.vercel.app`) vào *Site URL* / *Redirect URLs*.

Anon key được phép public; dữ liệu được bảo vệ bằng RLS (mỗi user chỉ đọc/ghi dữ liệu của mình).

## Deploy

### Vercel
1. https://vercel.com/new → Import repo `gto-trainer`.
2. Framework: **Vite** (tự nhận). Build `npm run build`, output `dist`.
3. Environment Variables: thêm `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` → Deploy.

### Cloudflare Pages (thay thế)
Workers & Pages → Create → Pages → Connect to Git → build command `npm run build`, output `dist`, thêm 2 biến môi trường trên.

## Cấu trúc

```
src/lib/evaluator.ts   bộ đánh giá bài 5–7 lá
src/lib/hands.ts       169 hand class, parser range
src/lib/equity.ts      equity Monte Carlo (có card removal)
src/lib/pushfold.ts    solver Nash push/fold
src/lib/pushfoldMulti.ts  solver push/fold nhiều người (chipEV / ICM / PKO)
src/lib/preflop.ts     solver preflop giải đấu (CFR+, chipEV, hệ số hiện thực hoá equity cho pot được call)
src/lib/preflopStudy.ts   tình huống + báo cáo cho Study Preflop 15–60bb
src/lib/icm.ts         ICM Malmuth–Harville (DP tập con chính xác, sân gộp, Monte Carlo), bubble factor
src/lib/worker.ts      Web Worker chạy phần tính toán nặng
src/lib/db.ts          Supabase client
supabase/schema.sql    schema + RLS
```

## Hướng phát triển

- Solver postflop (CFR+ cho river/turn với bet size giới hạn), chạy bằng WASM (Rust) cho nhanh.
- Study preflop: vs 3-bet / 4-bet, ICM + bounty, bảng lời giải tính sẵn (Giai đoạn 3, đợt 1b / 2).
- Drill postflop từ kết quả solve lưu sẵn trong DB.
