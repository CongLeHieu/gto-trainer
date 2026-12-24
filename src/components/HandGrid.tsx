// The one 13×13 hand grid of the app (B-73): Ranges, Push/Fold, drill, Study, Preflop, Nash chart and the postflop lab
// only describe their cells; layout, keyboard and pointer handling live here. Keyboard (B-72): the grid is a single tab
// stop (roving tabindex), arrows / Home / End / Ctrl+Home / Ctrl+End move the focus.
import { CSSProperties, KeyboardEvent, memo, ReactNode, useCallback, useRef, useState } from 'react';
import { gridMove, GRID_SIZE } from '../lib/gridNav';

export interface HandCell {
  /** Accessible name and tooltip: the hand and everything the cell shows. */
  aria: string;
  className?: string;
  style?: CSSProperties;
  content: ReactNode;
}

interface Props {
  /** Accessible name of the grid. */
  label: string;
  /** 169 cells in grid order; keep the array (and its cells) stable between renders: only changed cells re-render. */
  cells: HandCell[];
  className?: string;
  /** Outlined hand (−1: none). */
  hl?: number;
  /** Per hand: false dims it (hand filter). */
  inFilter?: boolean[];
  /** Hand under the pointer or the keyboard focus (−1 when it leaves). */
  onHover?: (h: number) => void;
  /** Click, tap, Enter or Space. Without it (and `onPaint`) the grid is read-only. */
  onSelect?: (h: number) => void;
  /** Paint mode: press and drag, Enter / Space, or Shift + arrows. */
  onPaint?: (h: number) => void;
}

const ROWS = Array.from({ length: GRID_SIZE }, (_, r) => r);

export function HandGrid({ label, cells, className, hl = -1, inFilter, onHover, onSelect, onPaint }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const painting = useRef(false);
  /** The cell in the tab order: the last focused one, else the outlined hand, else AA. */
  const [focused, setFocused] = useState(-1);
  const stop = focused >= 0 ? focused : Math.max(hl, 0);

  // The handlers read the latest props through a ref: the cells keep the same `on` object and stay memoised.
  const props = useRef({ onHover, onSelect, onPaint });
  props.current = { onHover, onSelect, onPaint };
  const on = useRef<CellEvents>({
    down: (h) => { if (props.current.onPaint) { painting.current = true; props.current.onPaint(h); } },
    enter: (h) => { props.current.onHover?.(h); if (painting.current) props.current.onPaint?.(h); },
    focus: (h) => { setFocused(h); props.current.onHover?.(h); },
    blur: () => props.current.onHover?.(-1),
    // detail 0: Enter / Space / assistive technology; a mouse press has already painted.
    click: (h, detail) => { if (detail === 0) props.current.onPaint?.(h); props.current.onSelect?.(h); },
  });
  const endPaint = useCallback(() => { painting.current = false; }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.metaKey) return;
    const to = gridMove(stop, e.key, e.ctrlKey);
    if (to === null) return;
    e.preventDefault();
    if (e.shiftKey && onPaint) { onPaint(stop); onPaint(to); }
    root.current?.querySelector<HTMLElement>(`[data-h="${to}"]`)?.focus();
  };

  return (
    <div
      ref={root} role="grid" aria-label={label} aria-readonly={!onPaint} className={'grid' + (className ? ` ${className}` : '')}
      onMouseLeave={() => { endPaint(); onHover?.(-1); }} onMouseUp={endPaint} onKeyDown={onKeyDown}
    >
      {ROWS.map((r) => (
        <div key={r} role="row" className="grid-row">
          {cells.slice(r * GRID_SIZE, (r + 1) * GRID_SIZE).map((c, i) => {
            const h = r * GRID_SIZE + i;
            return <Cell key={h} h={h} c={c} on={on.current} hl={hl === h} dim={inFilter ? !inFilter[h] : false} stop={stop === h} />;
          })}
        </div>
      ))}
    </div>
  );
}

interface CellEvents {
  down: (h: number) => void;
  enter: (h: number) => void;
  focus: (h: number) => void;
  blur: () => void;
  click: (h: number, detail: number) => void;
}

const Cell = memo(function Cell({ h, c, on, hl, dim, stop }: { h: number; c: HandCell; on: CellEvents; hl: boolean; dim: boolean; stop: boolean }) {
  return (
    <button
      type="button" role="gridcell" data-h={h} tabIndex={stop ? 0 : -1} aria-label={c.aria} aria-selected={hl} title={c.aria}
      className={'cell' + (c.className ? ` ${c.className}` : '') + (dim ? ' st-dim' : '') + (hl ? ' hl' : '')} style={c.style}
      onMouseDown={(e) => { if (e.button === 0) on.down(h); }} onMouseEnter={() => on.enter(h)}
      onFocus={() => on.focus(h)} onBlur={on.blur} onClick={(e) => on.click(h, e.detail)}
    >
      {c.content}
    </button>
  );
});

export interface LegendItem { label: ReactNode; color?: string; className?: string; title?: string }

/** Colour key under a hand grid: the same swatches, order and wording everywhere (B-73). */
export function ActionLegend({ items, children }: { items: LegendItem[]; children?: ReactNode }) {
  return (
    <div className="grid-legend small">
      {items.map((x, i) => (
        <span key={i} className="grid-legend-item" title={x.title}>
          <span className={'nc-swatch' + (x.className ? ` ${x.className}` : '')} style={x.color ? { backgroundColor: x.color } : undefined} aria-hidden="true" /> {x.label}
        </span>
      ))}
      {children}
    </div>
  );
}
