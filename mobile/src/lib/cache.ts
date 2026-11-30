import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * What the app last saw, kept on the phone so it has something to show
 * when the network does not.
 *
 * Reading happens underground, on trains and in places with no signal —
 * which is to say, exactly where an app that needs a round trip to show
 * your own shelf is useless. Everything fetched is written here, and every
 * screen opens on it.
 *
 * **This includes private notes and reviews.** They are the reader's own
 * words, on the reader's own phone, inside the app's sandbox, which iOS
 * encrypts while the device is locked. Caching them is what makes an
 * offline book screen worth opening at all. What it costs is that a lost
 * unlocked phone shows them — the same as it shows anything else in the
 * app — and what it buys is that signing out wipes them, which is why
 * `clearCache` exists and why `clearSession` calls it.
 */
const PREFIX = "chytalnia.cache.";

/**
 * Keyed by reader as well as by thing.
 *
 * Two readers on one phone must never see each other's shelves, and
 * "signed out, signed in as someone else" is not a rare path on a device
 * people share.
 */
function keyFor(reader: string, key: string) {
  return `${PREFIX}${reader}.${key}`;
}

type Entry<T> = { at: number; data: T };

/** What was last stored under this key, with when it was stored. */
export async function readCache<T>(
  reader: string,
  key: string,
): Promise<{ data: T; at: Date } | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(reader, key));
    if (!raw) return null;
    const entry = JSON.parse(raw) as Entry<T>;
    return { data: entry.data, at: new Date(entry.at) };
  } catch {
    // Written by an older build, or truncated. A cache that cannot be read
    // is a cache that is not there; the screen will fetch.
    return null;
  }
}

export async function writeCache<T>(reader: string, key: string, data: T) {
  try {
    const entry: Entry<T> = { at: Date.now(), data };
    await AsyncStorage.setItem(keyFor(reader, key), JSON.stringify(entry));
  } catch {
    // A full disk must not break a screen that has already been served.
  }
}

/** Everything this app cached, for every reader. Called on sign-out. */
export async function clearCache() {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const ours = keys.filter((k) => k.startsWith(PREFIX));
    if (ours.length > 0) await AsyncStorage.multiRemove(ours);
  } catch {
    // Nothing useful to do, and nothing to tell the reader who is leaving.
  }
}
