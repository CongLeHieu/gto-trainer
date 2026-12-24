// B-66 tab intros and the header "Thuật ngữ" button (docs/specs/B-66.md §4–5). Rendered by App, above each tab.
import { ReactNode, Suspense, lazy, useRef, useState } from 'react';
import type { IntroTab } from '../lib/beginner';
import { dismiss, glossaryDialog, loadGlossary, openGlossary, prefetchGlossary, setOn, useBeginner, useGlossaryPrefetch } from './beginner';
import { Term } from './Term';

const INTROS: Record<IntroTab, ReactNode> = {
  trainer: <>Mỗi ván là một tình huống giải đấu stack ≤ 20bb: bạn chọn shove, call hoặc fold. Điểm dựa trên <Term id="ev-loss">EV mất</Term> so với lời giải push/fold. Bắt đầu ở Cấp 1 rồi bấm Bắt đầu drill.</>,
  study: <>Xem lời giải từng tình huống: tay nào shove, call, raise hay fold và <Term id="ev">EV</Term> của mỗi lựa chọn. Push/fold ≤ 20bb có ICM và bounty; Preflop 15–60bb có chipEV và ICM (chưa tính bounty). Bàn và stack lấy từ Thiết lập giải.</>,
  ranges: <>Tô một <Term id="range">range</Term> trên lưới 13×13, hoặc nạp range của mô hình từ Preflop / Nash chart, rồi lưu hoặc chép ra dạng text.</>,
  equity: <>Tính <Term id="equity">equity</Term> của từng người khi chia bài đến hết, với bài cụ thể (AsKs) hoặc range (TT+, AQs+).</>,
  pushfold: <>Range shove / call cho stack ngắn khi chỉ còn <Term id="push-fold">shove hoặc fold</Term>, theo Thiết lập giải (chipEV hoặc ICM). Nash chart (chipEV, mọi người cùng stack) cho biết stack tối đa mà mỗi tay vẫn nên shove hoặc call.</>,
  icm: <>Quy chip ra tiền thưởng kỳ vọng theo bảng trả thưởng (<Term id="icm">ICM</Term>). Gần <Term id="bubble">bubble</Term> và ở bàn cuối, thua chip đau hơn thắng chip, nên cần tay mạnh hơn để call.</>,
};

const toMain = () => document.getElementById('main')?.focus();

/** The intro of `tab` while beginner mode is on and it was not dismissed; `children` replace its text (a view's own copy). */
export function TabIntro({ tab, children }: { tab: IntroTab; children?: ReactNode }) {
  const { on, seen } = useBeginner();
  if (!on || seen.includes(tab)) return null;
  return (
    // A note, not a landmark: it sits inside <main>.
    <div className="intro small" role="note" aria-label="Giới thiệu nhanh">
      <p>{children ?? INTROS[tab]}</p>
      <div className="row">
        <button type="button" onClick={() => { dismiss(tab); toMain(); }}>Đã hiểu</button>
        <button type="button" className="link" onClick={() => { setOn(false); toMain(); }}>Tắt chế độ người mới</button>
      </div>
    </div>
  );
}

const Glossary = lazy(loadGlossary);

/**
 * Header "?" button + the "Thuật ngữ" dialog (lazy; mounted while open, outside <main>). While the chunk loads the button
 * is busy ("…"); a failed load shows "!" and a click retries.
 */
export function GlossaryButton() {
  const btn = useRef<HTMLButtonElement>(null);
  const { open, at } = glossaryDialog.use();
  const [state, setState] = useState<'' | 'busy' | 'failed'>('');
  useGlossaryPrefetch(useBeginner().on);
  const failed = state === 'failed';
  return (
    <>
      <button ref={btn} type="button" className={`hdr-help${failed ? ' error' : ''}`} aria-haspopup="dialog" aria-busy={state === 'busy'}
        aria-label={failed ? 'Thuật ngữ: không tải được, bấm để thử lại' : 'Thuật ngữ và chế độ người mới'} title={failed ? 'Không tải được — bấm để thử lại' : undefined}
        onClick={() => { setState('busy'); openGlossary(null, btn.current).then((ok) => setState(ok ? '' : 'failed')); }}
        onPointerEnter={prefetchGlossary} onFocus={prefetchGlossary}>{failed ? '!' : state ? '…' : '?'}</button>
      {open && <Suspense fallback={null}><Glossary at={at} /></Suspense>}
    </>
  );
}
