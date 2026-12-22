/**
 * A FIFO of async tasks: each task starts once the previous one has settled (a rejection stays the caller's). The
 * interactive worker runs its solve requests through one (QA DRILL-1 R-1): the ICM payoff pool yields to the event loop,
 * and without it a pre-solve could interleave with the hand the user waits for. Pure, tested.
 */
export function serialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}
