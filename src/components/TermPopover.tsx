// B-66 term definition popover content (Glossary chunk; docs/specs/B-66.md §3). The frame (placement, focus, closing)
// is Term.tsx, in the index bundle, so the loading / retry state behaves the same.
import { glossaryEntry } from '../lib/glossary';
import { OpenTerm, openGlossary } from './beginner';
import { closeTerm } from './Term';

export function PopoverBody({ o }: { o: OpenTerm }) {
  const entry = glossaryEntry(o.id);
  return (
    <>
      <b id="term-pop-t">{entry.term}</b>
      <p>{entry.def}</p>
      <div className="row">
        <button type="button" className="link" onClick={() => { closeTerm(); openGlossary(o.id, o.trigger); }}>Xem trong Thuật ngữ</button>
        <button type="button" onClick={() => closeTerm(true)}>Đóng</button>
      </div>
    </>
  );
}
