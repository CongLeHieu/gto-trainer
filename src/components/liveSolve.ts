import type { PlayDeps, SolveLimits } from '../lib/play/playHand';
import { PostflopConfig, STALE_SOLVE } from '../lib/postflop/postflop';
import { loadActionEvInWorker, solvePostflopInWorker } from '../lib/postflop/postflopClient';

/** A street solved in the worker. The solve ends with `signal`. */
export async function liveSolve(config: PostflopConfig, limits: SolveLimits, signal: AbortSignal): ReturnType<PlayDeps['solve']> {
  const live = <T>(p: Promise<T>): Promise<T> => p.then((x) => { signal.throwIfAborted(); return x; });
  const run = () => live(solvePostflopInWorker({ config, ...limits }, { signal }));
  const sol = await run();
  let token = sol.token, again: Promise<void> | null = null;
  return {
    sol,
    // the worker keeps its last solve only: when the other table (Đấu bot / Giải tay đôi) has solved since, this one is solved again
    actionEv: async (node, reach, skew) => {
      const asked = token;
      try {
        return await live(loadActionEvInWorker(asked, node, reach, skew));
      } catch (e) {
        signal.throwIfAborted();
        if ((e as Error).message !== STALE_SOLVE) throw e;
        if (token === asked) await (again ??= run().then((x) => { token = x.token; }).finally(() => { again = null; }));
        return live(loadActionEvInWorker(token, node, reach, skew));
      }
    },
  };
}
