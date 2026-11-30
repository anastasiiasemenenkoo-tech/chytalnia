import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/api";
import { readCache, writeCache } from "@/lib/cache";
import { useSessionContext } from "@/lib/session-context";

/**
 * Fetch something, but show what we had first.
 *
 * Every screen in this app wanted the same four things and was writing
 * them out by hand: ask the server, sign the reader out on a 401, say
 * something in Ukrainian when it fails, and — now — open on the cached
 * copy rather than on a spinner.
 *
 * The order matters. The cache is read and shown *before* the request
 * goes out, so a screen opened on a train is populated immediately. The
 * request then either replaces it, or fails and leaves it alone with
 * `stale` set, which is how the screen knows to say out loud that this is
 * what it last saw and when. Showing old data is fine; showing it as
 * though it were current is not.
 */
export type Cached<T> = {
  data: T | null;
  /** For screens whose own writes answer with the new state. */
  setData: (data: T) => void;
  /** When this was cached, if what is on screen came from the cache. */
  stale: Date | null;
  error: string | null;
  reload: () => Promise<void>;
};

export function useCached<T>(
  /** The cache key; null while there is nothing to ask for. */
  key: string | null,
  fetcher: (token: string) => Promise<T>,
  /** Said when the request fails for a reason nothing else covers. */
  failed: string,
  /** Said when the server answers that the thing is not there. */
  notFound?: string,
): Cached<T> {
  const { state, signOut } = useSessionContext();
  const token = state.status === "signedIn" ? state.token : null;
  const reader = state.status === "signedIn" ? state.reader.id : null;

  const [data, setData] = useState<T | null>(null);
  const [stale, setStale] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The key this screen is currently showing, so a slow answer for the
  // previous shelf cannot land on top of the one being looked at now.
  const showing = useRef<string | null>(null);

  const reload = useCallback(async () => {
    if (!token || !reader || !key) return;
    const mine = key;

    if (showing.current !== mine) {
      showing.current = mine;
      // A different thing is being asked for: clear the screen, then put
      // up whatever was cached for it before the request goes out.
      setData(null);
      setStale(null);
      setError(null);
      const cached = await readCache<T>(reader, mine);
      if (cached && showing.current === mine) {
        setData(cached.data);
        setStale(cached.at);
      }
    }

    try {
      const fresh = await fetcher(token);
      if (showing.current !== mine) return;
      setData(fresh);
      setStale(null);
      setError(null);
      await writeCache(reader, mine, fresh);
    } catch (e) {
      if (showing.current !== mine) return;

      // The token itself has gone bad. `useSession` only checks that at
      // launch, so a screen meeting a 401 has to say so or the reader
      // waits forever.
      if (e instanceof ApiError && e.status === 401) {
        await signOut();
        return;
      }

      if (e instanceof ApiError && e.code === "notFound") {
        setData(null);
        setStale(null);
        setError(notFound ?? failed);
        return;
      }

      // Unreachable, with something already on screen: keep it. The
      // `stale` date is what the screen shows instead of an error, and it
      // is the whole point of the cache.
      const cached = await readCache<T>(reader, mine);
      if (cached && showing.current === mine) {
        setData(cached.data);
        setStale(cached.at);
        setError(null);
        return;
      }

      setError(
        e instanceof ApiError && e.code === "network"
          ? "Немає зв'язку, і тут поки нічого не збережено."
          : failed,
      );
    }
    // Messages are plain strings, so they are stable dependencies —
    // which is why they are not an options object. One passed inline
    // would be a new object every render, and this callback would change
    // identity on every one of them.
  }, [token, reader, key, fetcher, signOut, failed, notFound]);

  useEffect(() => {
    // Every setState below is on the far side of an await — a response,
    // not a render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  /** A screen's own write already carries the new state; keep it. */
  const replace = useCallback(
    async (next: T) => {
      setData(next);
      setStale(null);
      setError(null);
      if (reader && key) await writeCache(reader, key, next);
    },
    [reader, key],
  );

  return {
    data,
    setData: (next: T) => void replace(next),
    stale,
    error,
    reload,
  };
}
