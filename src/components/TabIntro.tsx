// B-66 tab intros and the header "Thuật ngữ" button (docs/specs/B-66.md §4–5). Rendered by App, above each tab.
import { ReactNode, Suspense, lazy, useRef } from 'react';
import type { IntroTab } from '../lib/beginner';
import { dismiss, loadGlossary, openGlossary, setOn, useBeginner, useGlossaryDialog, useGlossaryPrefetch } from './beginner';
import { Term } from './Term';

const INTROS: Record<IntroTab, ReactNode> = {
  trainer: <>Mỗi ván là một tình huống giải đấu stack ≤ 20bb: bạn chọn shove, call hoặc fold. Điểm dựa trên <Term id="ev-loss">EV mất</Term> so với lời giải. Bắt đầu ở Cấp 1 rồi bấm Bắt đầu drill.</>,
  study: <>Xem lời giải từng tình huống: tay nào shove, call hay fold và <Term id="ev">EV</Term> của mỗi lựa chọn. Push/fold cho stack ≤ 20bb, Preflop cho 15–60bb; bàn, stack và giai đoạn lấy từ Thiết lập giải.</>,
  ranges: <>Tô một <Term id="range">range</Term> trên lưới 13×13, hoặc nạp range của mô hình từ Preflop / Nash chart, rồi lưu hoặc chép ra dạng text.</>,
  equity: <>Tính <Term id="equity">equity</Term> của từng người khi chia bài đến hết, với bài cụ thể (AsKs) hoặc range (TT+, AQs+).</>,
  pushfold: <>Range shove / call cho stack ngắn khi chỉ còn <Term id="push-fold">shove hoặc fold</Term>. Nash chart cho biết stack tối đa mà mỗi tay vẫn nên shove hoặc call.</>,
  icm: <>Quy chip ra tiền thưởng kỳ vọng theo bảng trả thưởng (<Term id="icm">ICM</Term>). Gần <Term id="bubble">bubble</Term>, thua chip đau hơn thắng chip, nên cần tay mạnh hơn để call.</>,
};

const toMain = () => document.getElementById('main')?.focus();

/** The intro of `tab` while beginner mode is on and it was not dismissed. */
export function TabIntro({ tab }: { tab: IntroTab }) {
  const { on, seen } = useBeginner();
  if (!on || seen.includes(tab)) return null;
  return (
    <aside className="intro small" aria-label="Giới thiệu nhanh">
      <p>{INTROS[tab]}</p>
      <div className="row">
        <button type="button" onClick={() => { dismiss(tab); toMain(); }}>Đã hiểu</button>
        <button type="button" className="link" onClick={() => { setOn(false); toMain(); }}>Tắt chế độ người mới</button>
      </div>
    </aside>
  );
}

const Glossary = lazy(loadGlossary);

/** Header "?" button + the "Thuật ngữ" dialog (lazy; mounted while open, outside <main>). */
export function GlossaryButton() {
  const btn = useRef<HTMLButtonElement>(null);
  const { open, at } = useGlossaryDialog();
  useGlossaryPrefetch(useBeginner().on);
  const prefetch = () => { loadGlossary().catch(() => {}); };
  return (
    <>
      <button ref={btn} type="button" className="hdr-help" aria-label="Thuật ngữ và chế độ người mới" aria-haspopup="dialog"
        onClick={() => openGlossary(null, btn.current)} onPointerEnter={prefetch} onFocus={prefetch}>?</button>
      {open && <Suspense fallback={null}><Glossary at={at} /></Suspense>}
    </>
  );
}
