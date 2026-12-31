import { ReactNode, useId, useState } from 'react';

/**
 * The settings of a drill, above its hand. While it runs they fold into one line on a phone, so the cards are at the top
 * (CSS `.dr-setup`; wider screens always show them). `attention`: something in there needs the player, so they stay open.
 * `run`: changes at every start, which folds them again.
 */
export function Setup({ running, line, attention, run, children }: { running: boolean; line: string; attention: boolean; run: number; children: ReactNode }) {
  const [openAt, setOpenAt] = useState(-1);
  const id = useId();
  const open = openAt === run;
  return (
    <>
      {running && !attention && (
        <div className="row dr-setup-line">
          <span className="grow small">{line}</span>
          <button aria-expanded={open} aria-controls={id} onClick={() => setOpenAt(open ? -1 : run)}>{open ? 'Thu gọn' : 'Đổi cài đặt'}</button>
        </div>
      )}
      <div id={id} className={`dr-setup${running && !attention && !open ? ' folded' : ''}`}>{children}</div>
    </>
  );
}
