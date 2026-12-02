/**
 * Runs saves that share a key one after another, in the order they were asked for.
 *
 * The Installation, Permits and After-sales screens save a whole row on every change. Without a
 * queue, two quick changes to the same row (typing a reading, then picking the polarity) send two
 * upserts at once; if the older one lands last it overwrites the newer one, and the change is lost
 * on the next reload. Different keys still run in parallel.
 */
export function serialByKey() {
  const tails = new Map<string, Promise<unknown>>();
  return function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = tails.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    tails.set(key, next);
    void next.then(
      () => tails.get(key) === next && tails.delete(key),
      () => tails.get(key) === next && tails.delete(key),
    );
    return next;
  };
}
