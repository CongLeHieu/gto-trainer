// Tra cứu: what is rarely changed about a solution folds into one line that says what it is set to, so the grid is near
// the top of a phone. Open stays open on every view that has it.
import { ReactNode, useState } from 'react';
import './more.css';

let wasOpen = false;

export function More({ line, children }: { line: string; children: ReactNode }) {
  const [open, setOpen] = useState(wasOpen);
  return (
    <details className="lk-more" open={open} onToggle={(e) => { wasOpen = e.currentTarget.open; setOpen(wasOpen); }}>
      <summary>Cách tính: <b>{line}</b></summary>
      {children}
    </details>
  );
}
