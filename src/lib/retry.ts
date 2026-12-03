// Runs a task until it succeeds, with a pause between tries.

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * `waitsMs` holds the pause before each retry, so there is always one more try
 * than there are waits. When the last try fails, its error is thrown.
 */
export async function retry<T>(
  task: () => Promise<T>,
  waitsMs: number[],
  sleep: (ms: number) => Promise<void> = pause,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await task();
    } catch (err) {
      console.error(`try ${i + 1} of ${waitsMs.length + 1} failed: ${(err as Error).message}`);
      if (i === waitsMs.length) throw err;
      await sleep(waitsMs[i]);
    }
  }
}
