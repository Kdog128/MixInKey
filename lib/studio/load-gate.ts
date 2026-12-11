/**
 * Which of a Studio deck's overlapping file loads may still write: only the
 * latest one started, and none once the deck is cleared. Pure;
 * `use-studio-track.ts` asks before each write.
 *
 * Key export: `loadGate`.
 */
export function loadGate() {
  let latest = 0;
  return {
    /** A load is starting; call the result before each write: is it still the one that counts? */
    start(): () => boolean {
      const mine = ++latest;
      return () => mine === latest;
    },
    /** Nothing in flight may write any more (the deck was cleared). */
    cancel(): void {
      latest++;
    },
  };
}
