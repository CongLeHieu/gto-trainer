/** "Đang giải… 42%" of a running solve; only the start is announced to screen readers, not every step. */
export function SolveProgress({ progress }: { progress: [number, number] | null }) {
  return (
    <span className="muted small">
      <span role="status">Đang giải…</span>
      {progress && <span aria-hidden="true"> {Math.floor((100 * progress[0]) / progress[1])}%</span>}
    </span>
  );
}
