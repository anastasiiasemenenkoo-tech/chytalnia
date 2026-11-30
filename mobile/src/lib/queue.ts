import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { readCache } from "@/lib/cache";
import { useSessionContext } from "@/lib/session-context";
import {
  ApiError,
  updateNotes,
  updateProgress,
  updateReview,
  updateShelf,
  type BookDetail,
  type Shelf,
  type ShelfBook,
} from "@/lib/api";

/**
 * Edits made with no signal, kept until there is one.
 *
 * The cache made the app readable underground; this makes it writable.
 * A page count ticked off on a train is the single most ordinary thing
 * anyone does with this app, and until now it was the one thing a tunnel
 * could take away.
 *
 * **What is queued and what is not.** Only the four edits to a book that
 * is already on a shelf: progress, rating and review, notes, shelf. Those
 * are statements about your own row, and replaying one an hour later is
 * almost always what you meant. Answering a duel is deliberately *not*
 * queued — it is a race with another reader, and accepting a challenge
 * that was withdrawn two hours ago is not a kindness. Club comments are
 * not queued either: a remark that lands three hours into a conversation
 * it was not part of reads as a non sequitur. Those two still need a
 * connection and say so.
 *
 * **What happens if both sides changed.** The queue wins — it is sent as
 * written, and the server applies it. That is last-write-wins, and it is
 * stated here rather than discovered: a page count set on the laptop while
 * the phone had an older edit waiting will be overwritten when the phone
 * reconnects. The two things that keep this honest are that only the
 * latest edit per book and kind is kept (so the queue holds intentions,
 * not history), and that an edit older than a week is dropped rather than
 * replayed into a world that has moved on.
 */
export type EditKind = "progress" | "review" | "notes" | "shelf";

export type Edit =
  | { kind: "progress"; pagesRead: number; totalPages: number }
  | { kind: "review"; rating: number | null; review?: string }
  | { kind: "notes"; notes: string }
  | { kind: "shelf"; shelf: Shelf };

type Entry = { id: string; at: number; bookId: string; edit: Edit };

const KEY = "chytalnia.queue.";
const WEEK = 7 * 24 * 60 * 60 * 1000;

/**
 * Kept in memory as well as on disk, so screens can show what is waiting
 * without reading storage on every render.
 */
let entries: Entry[] = [];
let loadedFor: string | null = null;
const listeners = new Set<() => void>();

function changed() {
  for (const listener of listeners) listener();
}

async function persist(reader: string) {
  try {
    await AsyncStorage.setItem(KEY + reader, JSON.stringify(entries));
  } catch {
    // A full disk cannot be helped here; the edit is still in memory and
    // will be sent if the app stays open.
  }
}

/** Read the queue off disk once per reader per launch. */
export async function loadQueue(reader: string) {
  if (loadedFor === reader) return;
  try {
    const raw = await AsyncStorage.getItem(KEY + reader);
    entries = raw ? (JSON.parse(raw) as Entry[]) : [];
  } catch {
    entries = [];
  }
  loadedFor = reader;
  dropStale();
  changed();
}

export async function clearQueue() {
  const keys = await AsyncStorage.getAllKeys();
  const ours = keys.filter((k) => k.startsWith(KEY));
  if (ours.length > 0) await AsyncStorage.multiRemove(ours);
  entries = [];
  loadedFor = null;
  changed();
}

function dropStale() {
  const cutoff = Date.now() - WEEK;
  const kept = entries.filter((e) => e.at >= cutoff);
  if (kept.length !== entries.length) entries = kept;
}

/** What is still waiting, for the screens that say so. */
export function pendingFor(bookId: string): Edit[] {
  return entries.filter((e) => e.bookId === bookId).map((e) => e.edit);
}

export function usePending(): Entry[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => entries,
  );
}

/**
 * The book as it will look once this edit lands.
 *
 * Only the fields the edit itself names. Finishing a book moves it to the
 * read shelf and stamps a date, but that is the server's rule and it lives
 * there; guessing at it here would be a second copy of exactly the logic
 * this codebase spent a week not duplicating. So the screen shows what the
 * reader asked for, marked as not yet confirmed, and the real answer
 * arrives with the sync.
 */
export function applyLocally(book: BookDetail, edit: Edit): BookDetail {
  const now = new Date().toISOString();
  switch (edit.kind) {
    case "progress":
      return {
        ...book,
        pagesRead: edit.pagesRead,
        totalPages: edit.totalPages,
        progressUpdated: now,
      };
    case "review": {
      const next = { ...book, rating: edit.rating, ratedAt: edit.rating ? now : null };
      if (edit.review === undefined) return next;
      const text = edit.review.trim() || null;
      return { ...next, review: text, reviewUpdatedAt: text ? now : null };
    }
    case "notes": {
      const text = edit.notes.trim() || null;
      return { ...book, notes: text, notesUpdatedAt: text ? now : null };
    }
    case "shelf":
      return { ...book, shelf: edit.shelf };
  }
}

function send(token: string, entry: Entry) {
  const { bookId, edit } = entry;
  switch (edit.kind) {
    case "progress":
      return updateProgress(token, bookId, edit.pagesRead, edit.totalPages);
    case "review":
      return updateReview(token, bookId, edit.rating, edit.review);
    case "notes":
      return updateNotes(token, bookId, edit.notes);
    case "shelf":
      return updateShelf(token, bookId, edit.shelf);
  }
}

/**
 * Send what is waiting, oldest first.
 *
 * Stops at the first edit that could not be sent, so order is kept: a
 * shelf move queued after a progress update must not overtake it. An edit
 * the server *refuses* — a book since deleted, a number out of range — is
 * dropped rather than retried forever, because nothing about waiting will
 * make the server change its mind.
 */
export async function flush(
  reader: string,
  token: string,
): Promise<{ sent: number; refused: Edit[] }> {
  await loadQueue(reader);
  dropStale();

  let sent = 0;
  const refused: Edit[] = [];

  while (entries.length > 0) {
    const entry = entries[0];
    try {
      await send(token, entry);
      sent++;
    } catch (e) {
      // Nothing answered, or the token is no good: keep everything and
      // try again next time something brings us back here.
      if (e instanceof ApiError && (e.code === "network" || e.status === 401)) {
        break;
      }
      refused.push(entry.edit);
    }
    entries = entries.slice(1);
    await persist(reader);
    changed();
  }

  return { sent, refused };
}

/**
 * Make an edit: locally first, then down the wire if there is one.
 *
 * Always through the queue, online or not, so the offline path is the one
 * that runs every day rather than the one nobody exercises until it is
 * needed. Answers with the book to show — the server's version when it
 * reached the server, the local one when it did not.
 */
export async function saveEdit(
  reader: string,
  token: string,
  book: BookDetail,
  edit: Edit,
): Promise<{ book: BookDetail; pending: boolean }> {
  await loadQueue(reader);

  // One entry per book per kind: the queue holds what the reader means
  // now, not every keystroke on the way there.
  entries = entries.filter(
    (e) => !(e.bookId === book.id && e.edit.kind === edit.kind),
  );
  entries.push({
    id: `${book.id}:${edit.kind}:${Date.now()}`,
    at: Date.now(),
    bookId: book.id,
    edit,
  });
  await persist(reader);
  changed();

  try {
    const result = await send(token, entries[entries.length - 1]);
    // It landed. Anything else queued for this book is older than the
    // answer we just got, so the answer wins.
    entries = entries.filter((e) => e.bookId !== book.id);
    await persist(reader);
    changed();
    return { book: result.book, pending: false };
  } catch (e) {
    if (e instanceof ApiError && (e.code === "network" || e.status === 401)) {
      return { book: applyLocally(book, edit), pending: true };
    }
    // Refused outright — bad numbers, a book that is gone. Take it back
    // out of the queue and let the editor show why.
    entries = entries.filter(
      (entry) => !(entry.bookId === book.id && entry.edit.kind === edit.kind),
    );
    await persist(reader);
    changed();
    throw e;
  }
}

/**
 * The queue, bound to whoever is signed in.
 *
 * `sync` is called whenever a screen comes back into view: that is the
 * cheapest signal this app has that the phone may be back on the network,
 * and it costs one request that would have happened anyway.
 */
export function useQueue() {
  const { state } = useSessionContext();
  const reader = state.status === "signedIn" ? state.reader.id : null;
  const token = state.status === "signedIn" ? state.token : null;
  const pending = usePending();

  const sync = useCallback(async () => {
    if (!reader || !token) return;
    await flush(reader, token);
  }, [reader, token]);

  return { pending, sync };
}

/**
 * The same edits, laid over a shelf's list.
 *
 * Without this the counter in the header said a change was waiting while
 * the row underneath it showed the old number — true, and useless. A page
 * count ticked off in a tunnel belongs in the list it was ticked off from.
 *
 * A book moved to another shelf leaves this one. Bringing it back on the
 * shelf it moved *to* is the other half, and it needs a row this list has
 * never seen, so it lives in `usePendingRows` where there is somewhere to
 * read one from.
 */
export function applyToList(
  shelf: Shelf,
  rows: ShelfBook[],
  pending: Entry[],
): ShelfBook[] {
  if (pending.length === 0) return rows;

  const movedAway = new Set(
    pending
      .filter((e) => e.edit.kind === "shelf" && e.edit.shelf !== shelf)
      .map((e) => e.bookId),
  );

  return rows
    .filter((row) => !movedAway.has(row.id))
    .map((row) => {
      let next = row;
      for (const entry of pending) {
        if (entry.bookId !== row.id) continue;
        if (entry.edit.kind === "progress") {
          next = {
            ...next,
            pagesRead: entry.edit.pagesRead,
            totalPages: entry.edit.totalPages,
          };
        } else if (entry.edit.kind === "review") {
          next = { ...next, rating: entry.edit.rating };
        }
        // Notes do not show in a list, and a shelf edit landing on this
        // shelf means the book stays exactly where it is.
      }
      return next;
    });
}

/** A book's detail, cut down to what a shelf row needs. */
function asRow(book: BookDetail): ShelfBook {
  return {
    id: book.id,
    shelf: book.shelf,
    addedAt: book.addedAt,
    finishedAt: book.finishedAt,
    pagesRead: book.pagesRead,
    totalPages: book.totalPages,
    rating: book.rating,
    book: book.book,
  };
}

/**
 * Books that belong on this shelf only because of an edit not yet sent.
 *
 * Their rows come from the detail cache — the book screen is where a shelf
 * is changed, so by the time there is a pending move there is a cached
 * copy of the book to build a row from. Where there is not, the book
 * simply appears when the queue lands; better a late row than an invented
 * one.
 */
export function usePendingRows(shelf: Shelf, present: string[]): ShelfBook[] {
  const { state } = useSessionContext();
  const reader = state.status === "signedIn" ? state.reader.id : null;
  const pending = usePending();
  const [rows, setRows] = useState<ShelfBook[]>([]);

  const wanted = pending
    .filter((e) => e.edit.kind === "shelf" && e.edit.shelf === shelf)
    .map((e) => e.bookId)
    .filter((id) => !present.includes(id));
  const key = wanted.join(",");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!reader || wanted.length === 0) {
        if (!cancelled) setRows([]);
        return;
      }
      const found: ShelfBook[] = [];
      for (const id of wanted) {
        const cached = await readCache<BookDetail>(reader, `book:${id}`);
        if (!cached) continue;
        const withEdits = pending
          .filter((e) => e.bookId === id)
          .reduce((acc, e) => applyLocally(acc, e.edit), cached.data);
        found.push(asRow(withEdits));
      }
      if (!cancelled) setRows(found);
    })();
    return () => {
      cancelled = true;
    };
    // `key` stands for the list of ids: an array literal would be a new
    // value every render and this effect would never stop running.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reader, key, shelf]);

  return rows;
}
