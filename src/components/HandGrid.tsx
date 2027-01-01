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
  /** Picked hand of the view, also when it was picked outside the grid (−1: none): the tab stop follows it. */
  selected?: number;
  /** A second, dashed mark beside `hl` (−1: none). */
  picked?: number;
  /** Per hand: false dims it (hand filter). */
  inFilter?: boolean[];
  /** Hand under the pointer (−1 when it leaves the grid). */
  onHover?: (h: number) => void;
  /** Keyboard focus, click or tap: the hand stays picked when the focus or the pointer moves on (QA UX-2 T-1 / T-2). */
  onSelect?: (h: number) => void;
  /** Paint mode: press and drag, Enter / Space, or Shift + arrows. */
  onPaint?: (h: number) => void;
}

const ROWS = Array.from({ length: GRID_SIZE }, (_, r) => r);

export function HandGrid({ label, cells, className, hl = -1, selected = -1, picked = -1, inFilter, onHover, onSelect, onPaint }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const painting = useRef(false);
  /** The cell in the tab order: the picked hand, else the last focused one, else the outlined hand, else AA. */
  const [focused, setFocused] = useState(-1);
  const stop = selected >= 0 ? selected : focused >= 0 ? focused : Math.max(hl, 0);

  // The handlers read the latest props through a ref: the cells keep the same `on` object and stay memoised.
  /** The cell under the moving pointer. */
  const over = useRef(-1);
  const props = useRef({ onHover, onSelect, onPaint });
  props.current = { onHover, onSelect, onPaint };
  const on = useRef<CellEvents>({
    down: (h) => { if (props.current.onPaint) { painting.current = true; props.current.onPaint(h); } },
    enter: (h) => { if (over.current === h) return; over.current = h; props.current.onHover?.(h); if (painting.current) props.current.onPaint?.(h); },
    focus: (h) => { setFocused(h); props.current.onHover?.(-1); props.current.onSelect?.(h); },
    // detail 0: Enter / Space / assistive technology; a mouse press has already painted.
    click: (h, detail) => { if (detail === 0) props.current.onPaint?.(h); props.current.onSelect?.(h); },
  });
  const endPaint = useCallback(() => { painting.current = false; }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.metaKey) return;
    const from = Number((e.target as HTMLElement).dataset.h);
    const to = gridMove(from, e.key, e.ctrlKey);
    if (to === null) return;
    e.preventDefault();
    if (e.shiftKey && onPaint && e.key.startsWith('Arrow')) { onPaint(from); onPaint(to); }
    root.current?.querySelector<HTMLElement>(`[data-h="${to}"]`)?.focus();
  };

  return (
    <div
      ref={root} role="grid" aria-label={label} aria-readonly={!onPaint} className={'grid' + (className ? ` ${className}` : '')}
      onMouseLeave={() => { over.current = -1; endPaint(); onHover?.(-1); }} onMouseUp={endPaint} onKeyDown={onKeyDown}
    >
      {ROWS.map((r) => (
        <div key={r} role="row" className="grid-row">
          {cells.slice(r * GRID_SIZE, (r + 1) * GRID_SIZE).map((c, i) => {
            const h = r * GRID_SIZE + i;
            return <Cell key={h} h={h} c={c} on={on.current} hl={hl === h} picked={picked === h} dim={inFilter ? !inFilter[h] : false} stop={stop === h} />;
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
  click: (h: number, detail: number) => void;
}

/** A grid that opens under a resting pointer or a finger just lifted must not show that cell instead of its own hand: only a pointer that moves counts
 * (the browser sends an enter and a move of 0 px there; an enter never carries its distance). */
const Cell = memo(function Cell({ h, c, on, hl, picked, dim, stop }: { h: number; c: HandCell; on: CellEvents; hl: boolean; picked: boolean; dim: boolean; stop: boolean }) {
  return (
    <button
      type="button" role="gridcell" data-h={h} tabIndex={stop ? 0 : -1} aria-label={c.aria} aria-selected={hl} title={c.aria}
      className={'cell' + (c.className ? ` ${c.className}` : '') + (dim ? ' st-dim' : '') + (hl ? ' hl' : '') + (picked ? ' picked' : '')} style={c.style}
      onMouseDown={(e) => { if (e.button === 0) on.down(h); }} onMouseMove={(e) => { if (e.movementX || e.movementY) on.enter(h); }}
      onFocus={() => on.focus(h)} onClick={(e) => on.click(h, e.detail)}
    >
      {c.content}
    </button>
  );
});

export interface LegendItem { label: ReactNode; color?: string; className?: string; title?: string }

/** How to read one hand of a grid; phones have no pointer or arrow keys. */
export function GridHint() {
  return <span className="muted"><span className="hint-fine">Rê chuột, bấm vào một ô hoặc dùng phím mũi tên để xem chi tiết.</span><span className="hint-touch">Chạm vào một ô để xem chi tiết.</span></span>;
}

/** Colour key of a hand grid: the same swatches everywhere, the actions capitalised and Fold last (B-73). */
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
