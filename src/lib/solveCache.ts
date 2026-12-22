// The worker's multiway solve cache (DRILL-2 B-25): admission by request kind instead of a caller flag. Pure, tested.

/** `main`: Study / Push/Fold solves; `probation`: drill solves until they are used a second time. */
export type Tier = 'main' | 'probation';

/**
 * Two LRU tiers. A `get` hit in probation promotes the entry to main, so a repeated drill game (a table rotation, equal
 * stacks, a replay, a Study spot opened from the drill) joins main on its second use, while random drill spots stay in
 * probation and never evict Study / Push/Fold solves. `set` keeps a key already in main there.
 */
export function solveCache<V>(cap: Record<Tier, number>) {
  const tiers: Record<Tier, Map<string, V>> = { main: new Map(), probation: new Map() };
  const put = (t: Tier, k: string, v: V) => {
    const m = tiers[t];
    m.delete(k);
    if (m.size >= cap[t]) m.delete(m.keys().next().value!);
    m.set(k, v);
  };
  return {
    has: (k: string) => tiers.main.has(k) || tiers.probation.has(k),
    get(k: string): V | undefined {
      const v = tiers.main.get(k) ?? tiers.probation.get(k);
      if (v !== undefined) { tiers.probation.delete(k); put('main', k, v); }
      return v;
    },
    set(k: string, v: V, tier: Tier) {
      tiers.probation.delete(k);
      put(tier === 'main' || tiers.main.has(k) ? 'main' : 'probation', k, v);
    },
  };
}
export type SolveCache<V> = ReturnType<typeof solveCache<V>>;

/** The fields of a solve (pushfoldMulti MultiPushFoldResult) that decide whether it covers a request. */
interface Covering { evs?: unknown; fromSeat: number; target: number; exploitabilityBySeat: number[] }
export interface CachedSolve<R> { res: R; ms: number }

/**
 * The game's solve from `cache` when it covers the need — a full solve (fromSeat 0), with action EVs when needed, every
 * opening seat within the request's own target (or the same target: a capped solve would only repeat itself) — else a
 * new solve by `solve(fromSeat)`, stored in `need.tier`. A tighter solve reused for a looser target is reported against
 * that target (the Push/Fold tab shows its target).
 *
 * A sub-game solve (drill, fromSeat > 0) serves no request: it only marks the game as seen. The first solve of a game
 * solves what the request needs (DRILL-1 sizing, a fast first hand); a game seen before is solved in full (fromSeat 0),
 * so from its third use on every request is a hit (a table rotation whose shuffled candidates need a different opener
 * each time stops re-solving; DRILL-2 Part B).
 */
export async function cachedSolve<R extends Covering>(
  cache: SolveCache<CachedSolve<R>>, key: string, need: { evs: boolean; target: number; fromSeat?: number; tier: Tier },
  solve: (fromSeat: number | undefined) => Promise<R>,
): Promise<CachedSolve<R> & { cached: boolean }> {
  const hit = cache.get(key);
  if (hit && hit.res.fromSeat === 0 && (hit.res.evs || !need.evs)) {
    if (hit.res.target === need.target) return { ...hit, cached: true };
    if (hit.res.exploitabilityBySeat.every((x) => x <= need.target)) return { res: { ...hit.res, target: need.target, converged: true } as R, ms: hit.ms, cached: true };
  }
  const t0 = performance.now();
  const res = await solve(hit ? 0 : need.fromSeat);
  const entry = { res, ms: performance.now() - t0 };
  cache.set(key, entry, need.tier);
  return { ...entry, cached: false };
}
