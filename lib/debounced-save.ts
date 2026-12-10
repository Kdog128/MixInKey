/**
 * A save that waits for typing to stop, for settings edited in a dialog:
 * `schedule` replaces the pending value and restarts the delay, `flush` sends
 * a pending value at once (closing the dialog mustn't drop the last edit),
 * and `settled` resolves once nothing is pending or in flight, so a reader
 * that asks the server afterwards gets the new copy, not the one before.
 * Sends run one at a time, in order. Pure; used by
 * `components/prep/use-export-settings.ts`.
 */
export interface DebouncedSave<T> {
  schedule(value: T): void;
  flush(): Promise<void>;
  settled(): Promise<void>;
}

export function debouncedSave<T>(send: (value: T) => Promise<void>, delayMs: number): DebouncedSave<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { value: T } | null = null;
  let inFlight: Promise<void> = Promise.resolve();

  const flush = (): Promise<void> => {
    clearTimeout(timer);
    if (pending) {
      const { value } = pending;
      pending = null;
      inFlight = inFlight.then(() => send(value)).catch(() => undefined);
    }
    return inFlight;
  };

  return {
    schedule(value) {
      pending = { value };
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), delayMs);
    },
    flush,
    settled: flush,
  };
}
