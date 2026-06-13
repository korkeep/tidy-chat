export type RetryOptions = {
  /** Wait before each retry, in ms. Its length is the number of retries. */
  delays: number[];
  shouldRetry: (error: unknown) => boolean;
  signal?: AbortSignal;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
};

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Runs `fn`, retrying after each delay while `shouldRetry` returns true. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  { delays, shouldRetry, signal, onRetry }: RetryOptions,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const delay = delays[attempt];
      if (delay === undefined || signal?.aborted || !shouldRetry(error)) {
        throw error;
      }
      onRetry?.(error, attempt + 1, delay);
      await wait(delay, signal);
    }
  }
}
