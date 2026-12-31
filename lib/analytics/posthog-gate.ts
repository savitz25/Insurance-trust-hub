/**
 * Concurrent callers await the same in-flight init.
 * They must not receive null merely because load() has not finished.
 */
export function createPosthogClientGate<T>(load: () => Promise<T | null>) {
  let client: T | null = null;
  let inflight: Promise<T | null> | null = null;

  async function get(): Promise<T | null> {
    if (client) return client;
    if (inflight) return inflight;
    inflight = Promise.resolve()
      .then(load)
      .then((instance) => {
        client = instance ?? null;
        if (!client) inflight = null;
        return client;
      })
      .catch(() => {
        client = null;
        inflight = null;
        return null;
      });
    return inflight;
  }

  function reset(): void {
    client = null;
    inflight = null;
  }

  function peek(): T | null {
    return client;
  }

  return { get, reset, peek };
}
