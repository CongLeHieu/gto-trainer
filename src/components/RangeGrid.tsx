import { useMemo, useState } from 'react';
import { ActionLegend, HandCell, HandGrid, LegendItem } from './HandGrid';
import { HAND_CLASSES, Range } from '../lib/hands';
import type { StudyNode } from '../lib/study';

/** Fill colour of a push/fold node's play action: shove (open) or call. */
export const actionColor = (r: { node: Pick<StudyNode, 'action'> }) => (r.node.action === 'open' ? 'var(--act-allin)' : 'var(--act-call)');

/** Mouse, touch and keyboard hint of a grid with a detail line or table. */
export const GRID_HINT = 'Rê chuột, chạm hoặc dùng phím mũi tên để xem chi tiết';

interface Props {
  range: Range;
  /** Accessible name: whose range this is. */
  label: string;
  /** The action the fill stands for (legend and detail line); default: hands of a range. */
  action?: 'shove' | 'call';
  onPaint?: (index: number) => void;
  highlight?: number;
}

const COLORS = { shove: 'var(--act-allin)', call: 'var(--act-call)' } as const;

/** 13x13 hand matrix of one frequency per hand (fill width), with its legend and a detail line. Painted when onPaint is set. */
export function RangeGrid({ range, label, action, onPaint, highlight }: Props) {
  const color = action ? COLORS[action] : 'var(--act-raise)';
  const [shown, setShown] = useState(-1);
  const cells = useMemo(() => HAND_CLASSES.map((h): HandCell => {
    const f = +range[h.index] || 0;
    return {
      aria: `${h.label}: ${action ? `${action} ` : ''}${(f * 100).toFixed(0)}%`,
      content: <>
        <span className="fill" style={{ background: color, width: `${f * 100}%` }} />
        <span className="cell-label on-fill-label">{h.label}</span>
      </>,
    };
  }), [range, action, color]);
  const items: LegendItem[] = action
    ? [{ label: action, color }, { label: 'fold', color: 'var(--act-fold)' }]
    : [{ label: 'trong range (độ rộng = tần suất)', color }, { label: 'ngoài range', color: 'var(--cell)' }];
  return (
    <div className="range-grid">
      <HandGrid
        label={label} cells={cells} hl={highlight} onPaint={onPaint} onHover={(h) => { if (h >= 0) setShown(h); }} onSelect={setShown}
        className={(action ? 'grid-act' : '') + (onPaint ? ' paintable' : '')}
      />
      <ActionLegend items={items}>
        <span className="muted" aria-live="polite">{shown >= 0 ? cells[shown].aria : GRID_HINT}</span>
      </ActionLegend>
    </div>
  );
}
