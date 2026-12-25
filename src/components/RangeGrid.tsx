import { useMemo, useState } from 'react';
import { ActionLegend, GridHint, HandCell, HandGrid, LegendItem } from './HandGrid';
import { HAND_CLASSES, Range } from '../lib/hands';
import { pct } from '../lib/format';
import type { StudyNode } from '../lib/study';

const COLORS = { shove: 'var(--act-allin)', call: 'var(--act-call)' } as const;

/** Fill colour of a push/fold node's play action: shove (open) or call. */
export const actionColor = (r: { node: Pick<StudyNode, 'action'> }) => COLORS[r.node.action === 'open' ? 'shove' : 'call'];

interface Props {
  range: Range;
  /** Accessible name: whose range this is. */
  label: string;
  /** The action the fill stands for (legend and detail line); default: hands of a range. */
  action?: 'shove' | 'call';
  /** What the fill and the rest of a cell mean when they are not the frequency of `action` and a fold. */
  meaning?: readonly [fill: string, rest: string];
  onPaint?: (index: number) => void;
  highlight?: number;
}

/** 13x13 hand matrix of one frequency per hand (fill width), with its legend and a detail line. Painted when onPaint is set. */
export function RangeGrid({ range, label, action, meaning, onPaint, highlight }: Props) {
  const color = action ? COLORS[action] : 'var(--act-raise)';
  const [shown, setShown] = useState(-1);
  const cells = useMemo(() => HAND_CLASSES.map((h): HandCell => {
    const f = +range[h.index] || 0;
    return {
      aria: `${h.label}: ${meaning ? 'xác suất ' : action ? `${action} ` : ''}${pct(f, 0)}`,
      content: <>
        <span className="fill" style={{ background: color, width: `${f * 100}%` }} />
        <span className="cell-label on-fill-label">{h.label}</span>
      </>,
    };
  }), [range, action, color, !meaning]);
  const items: LegendItem[] = action
    ? [{ label: meaning?.[0] ?? `${action === 'shove' ? 'Shove' : 'Call'} (độ rộng = tần suất)`, color }, { label: meaning?.[1] ?? 'Fold', color: 'var(--act-fold)' }]
    : [{ label: 'Trong range (độ rộng = tần suất)', color }, { label: 'Ngoài range', color: 'var(--cell)' }];
  return (
    <div className="range-grid">
      <HandGrid
        label={label} cells={cells} hl={highlight ?? shown} picked={highlight === undefined ? -1 : shown} onPaint={onPaint} onHover={(h) => { if (h >= 0) setShown(h); }} onSelect={setShown}
        className={(action ? 'grid-act' : '') + (onPaint ? ' paintable' : '')}
      />
      <ActionLegend items={items}>
        {shown >= 0 ? <span>{cells[shown].aria}</span> : !onPaint && <GridHint />}
      </ActionLegend>
    </div>
  );
}
