/** Hand classes per row and column of the hand grid. */
export const GRID_SIZE = 13;

/**
 * Keyboard move on the 13×13 hand grid: the index to focus from `h` for a key (arrows, Home / End = row ends,
 * Ctrl+Home / Ctrl+End = first / last hand), staying inside the grid; null for any other key.
 */
export function gridMove(h: number, key: string, ctrl = false): number | null {
  const last = GRID_SIZE - 1;
  const row = Math.floor(h / GRID_SIZE), col = h % GRID_SIZE;
  const at = (r: number, c: number) => r * GRID_SIZE + c;
  switch (key) {
    case 'Home': return ctrl ? 0 : at(row, 0);
    case 'End': return ctrl ? at(last, last) : at(row, last);
  }
  if (ctrl) return null;
  switch (key) {
    case 'ArrowLeft': return at(row, Math.max(0, col - 1));
    case 'ArrowRight': return at(row, Math.min(last, col + 1));
    case 'ArrowUp': return at(Math.max(0, row - 1), col);
    case 'ArrowDown': return at(Math.min(last, row + 1), col);
    default: return null;
  }
}
