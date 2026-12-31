// B-66 "Thuật ngữ" dialog (docs/specs/B-66.md §5), lazy chunk with the glossary data: beginner mode switch, "Hiện lại
// các giới thiệu", live search, the definitions by group. A native modal <dialog> (focus containment, Esc, inert page).
import { useEffect, useRef, useState } from 'react';
import { GLOSSARY_GROUPS, searchGlossary, type GlossaryId } from '../lib/glossary';
import { glossaryDialog, resetIntros, setOn, useBeginner } from './beginner';
import { useBackCloses } from './places';
import './glossary.css';

export { PopoverBody } from './TermPopover';

/** Closed (Esc / Đóng): focus goes back to the opener, else the header button. */
function closeGlossary() {
  const { from } = glossaryDialog.get();
  glossaryDialog.set({ open: false, at: null, from: null });
  (from?.isConnected ? from : document.querySelector<HTMLElement>('.hdr-help'))?.focus();
}

export default function Glossary({ at }: { at: GlossaryId | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const { on, seen } = useBeginner();
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  useBackCloses(() => ref.current!.close());
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // Native listener: no key reaches the window (drill shortcuts S / C / F / Space) while the dialog has focus.
    const onKey = (e: KeyboardEvent) => e.stopPropagation();
    d.addEventListener('keydown', onKey);
    return () => d.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!at) return;
    setQ('');
    const dt = document.getElementById(`g-${at}`);
    dt?.scrollIntoView({ block: 'center' });
    dt?.focus({ preventScroll: true });
  }, [at]);
  const hits = searchGlossary(q);
  return (
    <dialog ref={ref} className="gl drawer" aria-labelledby="gl-title" onClose={closeGlossary}>
      <div className="gl-head">
        <h2 id="gl-title">Thuật ngữ</h2>
        <button type="button" onClick={() => ref.current!.close()}>Đóng</button>
      </div>
      <label className="row">
        <input ref={box} type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        Chế độ người mới (giới thiệu ngắn ở mỗi trang + giải thích thuật ngữ khi chạm)
      </label>
      {/* The button disables itself: focus moves to the checkbox and the result is announced (QA B-66 T-4). */}
      <div className="row">
        <button type="button" disabled={seen.length === 0} onClick={() => { resetIntros(); box.current!.focus(); setMsg('Đã bật lại các giới thiệu.'); }}>Hiện lại các giới thiệu</button>
        <span className="muted small" role="status">{msg}</span>
      </div>
      <label className="field">
        Tìm thuật ngữ
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {hits.length === 0 && <p className="muted">Không có thuật ngữ nào khớp.</p>}
      {GLOSSARY_GROUPS.map((g) => {
        const list = hits.filter((x) => x.group === g);
        return list.length > 0 && (
          <section key={g}>
            <h3>{g}</h3>
            <dl>
              {list.map((x) => (
                <div key={x.id}>
                  <dt id={`g-${x.id}`} tabIndex={-1}>{x.term}</dt>
                  <dd>{x.def}</dd>
                </div>
              ))}
            </dl>
          </section>
        );
      })}
      <p className="muted small">Định nghĩa ngắn để bắt đầu; giả định đầy đủ của từng mô hình nằm trong phần giả định ở mỗi trang.</p>
    </dialog>
  );
}
