/**
 * A guest phone's random device id (`x-guest-device`), which the server only
 * ever hashes with the link and IP, so guests on one venue Wi-Fi don't share
 * rate limits or see each other's requests. Kept in localStorage; where that's
 * blocked or full, a random id for the page's life — never one fixed value
 * that every storage-blocked phone would share.
 *
 * Used by `components/guest/use-guest-api.ts`. Key export: `guestDevice`.
 */
const DEVICE_KEY = "mixinkey:guest-device";

type DeviceStorage = Pick<Storage, "getItem" | "setItem">;

/** A getter for this page's device id; `storage` may throw (blocked storage). */
export function guestDevice(storage: () => DeviceStorage, random: () => string = () => crypto.randomUUID()): () => string {
  let memory: string | null = null;
  return () => {
    try {
      const store = storage();
      const known = store.getItem(DEVICE_KEY);
      if (known) return known;
      memory ??= random();
      store.setItem(DEVICE_KEY, memory);
      return memory;
    } catch {
      return (memory ??= random());
    }
  };
}
