import { useRef } from 'react';
import { HAND_CLASSES, Range } from '../lib/hands';
import type { StudyNode } from '../lib/study';

/** Fill colour of a push/fold node's play action: shove (open) or call. */
export const actionColor = (r: { node: Pick<StudyNode, 'action'> }) => (r.node.action === 'open' ? 'var(--act-allin)' : 'var(--act-call)');

interface Props {
  range: Range;
  /** Optional second layer (e.g. call freq) drawn in another color. */
  color?: string;
  onPaint?: (index: number) => void;
  highlight?: number;
}

/** 13x13 hand matrix. Cell fill height = frequency. Click / drag to paint when onPaint is set. */
export function RangeGrid({ range, color = 'var(--act-raise)', onPaint, highlight }: Props) {
  const painting = useRef(false);
  return (
    <div
      className="grid"
      onMouseLeave={() => (painting.current = false)}
      onMouseUp={() => (painting.current = false)}
    >
      {HAND_CLASSES.map((h) => {
        const f = +range[h.index] || 0;
        return (
          <div
            key={h.index}
            className={'cell' + (highlight === h.index ? ' hl' : '') + (onPaint ? ' paintable' : '')}
            title={`${h.label}: ${(f * 100).toFixed(0)}%`}
            onMouseDown={() => { if (onPaint) { painting.current = true; onPaint(h.index); } }}
            onMouseEnter={() => { if (painting.current && onPaint) onPaint(h.index); }}
          >
            <div className="fill" style={{ background: color, width: `${f * 100}%` }} />
            <span className="cell-label on-fill-label">{h.label}</span>
          </div>
        );
      })}
    </div>
  );
}
