/** Progress as a row of painted lotus petals (look "men lam"): one per move, filled blue when right, brown when wrong, cracked brown when wrong, empty when to come. */
export function PetalBar({ total, results, label }: { total: number; results: readonly boolean[]; label: string }) {
  return (
    <svg className="petal-bar" viewBox={`0 0 ${total * 24} 16`} role="img" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <g key={i} transform={`translate(${i * 24})`} className={results[i] === undefined ? undefined : results[i] ? 'on' : 'off'}>
          <path d="M2 15Q3 5 12 1Q21 5 22 15Z" />
          {results[i] === false && <path className="crack" d="M12 0 9.5 6l4.5 3.5L11 16" />}
        </g>
      ))}
    </svg>
  );
}
