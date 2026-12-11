import { memo } from 'react';
import './gridPlaceholder.css';
import { HAND_CLASSES } from '../lib/hands';

/** Caption of a solver result placeholder (Push/Fold multi and HU). */
const RESULT_CAPTION = 'Kết quả sẽ hiện ở đây sau khi giải.';

/**
 * An empty 13×13 grid (hand labels only, aria-hidden) where a result will appear (B-74b), with its caption (default:
 * RESULT_CAPTION). Imported only
 * by lazy chunks, so its CSS stays out of index.css.
 */
export const GridPlaceholder = memo(function GridPlaceholder({ caption = RESULT_CAPTION, title }: { caption?: string; title?: string }) {
  return (
    <div className="panel">
      {title && <h3>{title}</h3>}
      <p className="muted small nc-placeholder-caption">{caption}</p>
      <div className="grid nc-placeholder" aria-hidden="true">
        {HAND_CLASSES.map((h) => <span key={h.index}>{h.label}</span>)}
      </div>
    </div>
  );
});
