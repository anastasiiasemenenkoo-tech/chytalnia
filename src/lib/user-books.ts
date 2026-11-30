import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import { settleDuelsForFinishedBook } from "@/actions/duels";
import { notesPatch, reviewPatch } from "@/lib/book-writing";
import { prisma } from "@/lib/db";
import { readingProgressVerdict } from "@/lib/reading-progress";
import { finishedAtForShelf } from "@/lib/shelf";
import type { ShelfValue } from "@/lib/validators";

/**
 * The reader's own pages.
 *
 * Called from server actions and from route handlers; in a handler it marks
 * the paths stale for their next visit rather than rebuilding them now,
 * which is what we want. Progress saved on the phone should not leave the
 * laptop showing page 210 of a book that is finished.
 */
function revalidateOwnPages() {
  revalidatePath("/books");
  revalidatePath("/dashboard");
}

/**
 * The reader's own pages, plus the clubs that can show this book to others.
 *
 * Progress, a rating and a review are all things other members may see on a
 * club page. Private notes are not, which is why they revalidate less.
 */
function revalidateShelves() {
  revalidateOwnPages();
  revalidatePath("/clubs", "layout");
}

/**
 * Put a book on someone's shelf, moving it if it is already there.
 *
 * Deliberately not in a `"use server"` module: every export of one of those
 * becomes a callable endpoint, and this takes a `userId` it does not check.
 */
export async function upsertUserBook(args: {
  userId: string;
  bookId: string;
  shelf: ShelfValue;
}) {
  const where = { userId_bookId: { userId: args.userId, bookId: args.bookId } };

  const existing = await prisma.userBook.findUnique({
    where,
    select: { finishedAt: true },
  });
  // Why the date on record wins is written out in `finishedAtForShelf`,
  // which `applyShelf` below uses too — the two had a copy each, and a copy
  // of this particular rule is a year of someone's reading.
  const finishedAt = finishedAtForShelf({
    shelf: args.shelf,
    finishedAt: existing?.finishedAt ?? null,
    now: new Date(),
  });

  const userBook = await prisma.userBook.upsert({
    where,
    update: { shelf: args.shelf, finishedAt },
    create: {
      userId: args.userId,
      bookId: args.bookId,
      shelf: args.shelf,
      finishedAt,
    },
  });
  if (args.shelf === "READ") {
    await settleDuelsForFinishedBook(args.userId, args.bookId);
  }
  return userBook;
}

export type ProgressResult =
  | { ok: true; promoted: boolean }
  | { ok: false; reason: "notFound" };

/**
 * Write a reader's place in a book, and everything that follows from it.
 *
 * Here rather than in `src/actions/books.ts` because the phone cannot reach
 * a server action — those are an internal RPC keyed to the build — and so
 * `/api/mobile/books/[id]/progress` needs the same work done. What must not
 * drift between the two is the tail of it: the promotion to the read shelf,
 * the finish date, the duels that promotion settles. A second copy of that
 * would pass every test and still leave a duel hanging whenever a reader
 * finished a book away from their laptop.
 *
 * Takes a `userId` it does not authenticate, like everything else in this
 * file: the caller proves who is asking, this decides what they may touch.
 */
export async function applyReadingProgress(args: {
  userId: string;
  userBookId: string;
  pagesRead: number;
  totalPages: number;
}): Promise<ProgressResult> {
  const existing = await prisma.userBook.findUnique({
    where: { id: args.userBookId },
    select: { userId: true, shelf: true, bookId: true },
  });

  // An id is not permission to write to the row it names. Rows for every
  // reader share one table, so a mismatch here is somebody else's book and
  // gets the same answer as a book that does not exist.
  if (!existing || existing.userId !== args.userId) {
    return { ok: false, reason: "notFound" };
  }

  const { promoteToRead } = readingProgressVerdict({
    pagesRead: args.pagesRead,
    totalPages: args.totalPages,
    shelf: existing.shelf,
  });

  await prisma.userBook.update({
    where: { id: args.userBookId },
    data: {
      pagesRead: args.pagesRead,
      totalPages: args.totalPages,
      progressUpdated: new Date(),
      ...(promoteToRead ? { shelf: "READ", finishedAt: new Date() } : {}),
    },
  });

  if (promoteToRead) {
    await settleDuelsForFinishedBook(args.userId, existing.bookId);
  }

  revalidateShelves();

  return { ok: true, promoted: promoteToRead };
}

export type ReviewResult = { ok: true } | { ok: false; reason: "notFound" };

/**
 * Write a reader's verdict on a book: the stars, the review, or both.
 *
 * One function for what the web splits into three actions — `setRating`,
 * `clearRating` and `updateReviewAndRating` — because a form needs a
 * separate endpoint per button and a PATCH does not. All three now come
 * through here, so the ownership check and the pages that go stale are
 * written once instead of three times in a row.
 *
 * Takes a `userId` it does not authenticate, like everything else in this
 * file: the caller proves who is asking, this decides what they may touch.
 */
export async function applyRatingAndReview(args: {
  userId: string;
  userBookId: string;
  rating: number | null;
  /** Absent leaves the review alone; `null` or "" clears it. */
  review?: string | null;
}): Promise<ReviewResult> {
  const existing = await prisma.userBook.findUnique({
    where: { id: args.userBookId },
    select: { userId: true },
  });

  // An id is not permission to write to the row it names.
  if (!existing || existing.userId !== args.userId) {
    return { ok: false, reason: "notFound" };
  }

  await prisma.userBook.update({
    where: { id: args.userBookId },
    data: reviewPatch({
      rating: args.rating,
      review: args.review,
      now: new Date(),
    }),
  });

  revalidateShelves();
  return { ok: true };
}

/**
 * Write the reader's private notes on a book.
 *
 * Deliberately narrower than its neighbours: notes appear on no page but
 * this reader's own, so no club is revalidated. The privacy promise is kept
 * by the queries that never fetch this column; this is the other half of
 * it — not pushing it anywhere either.
 */
export async function applyNotes(args: {
  userId: string;
  userBookId: string;
  notes: string | null | undefined;
}): Promise<ReviewResult> {
  const existing = await prisma.userBook.findUnique({
    where: { id: args.userBookId },
    select: { userId: true },
  });

  // An id is not permission to write to the row it names — and least of all
  // to this column.
  if (!existing || existing.userId !== args.userId) {
    return { ok: false, reason: "notFound" };
  }

  await prisma.userBook.update({
    where: { id: args.userBookId },
    data: notesPatch({ notes: args.notes, now: new Date() }),
  });

  revalidateOwnPages();
  return { ok: true };
}

/**
 * Move a book to another shelf.
 *
 * The web calls this from `moveBookToShelf` and the phone through
 * `/api/mobile/books/[id]/shelf`. What must not drift between them is the
 * tail: the finish date, and the duels that reaching the read shelf
 * settles — the same tail `applyReadingProgress` has, for the same reason.
 *
 * Takes a `userId` it does not authenticate, like everything else here.
 */
export async function applyShelf(args: {
  userId: string;
  userBookId: string;
  shelf: ShelfValue;
}): Promise<ReviewResult> {
  const existing = await prisma.userBook.findUnique({
    where: { id: args.userBookId },
    select: { userId: true, bookId: true, finishedAt: true },
  });

  // An id is not permission to write to the row it names.
  if (!existing || existing.userId !== args.userId) {
    return { ok: false, reason: "notFound" };
  }

  await prisma.userBook.update({
    where: { id: args.userBookId },
    data: {
      shelf: args.shelf,
      finishedAt: finishedAtForShelf({
        shelf: args.shelf,
        finishedAt: existing.finishedAt,
        now: new Date(),
      }),
    },
  });

  if (args.shelf === "READ") {
    await settleDuelsForFinishedBook(args.userId, existing.bookId);
  }

  // Clubs too, unlike the action this replaces: a shelf change is exactly
  // what moves a book in and out of "читає зараз", which is the thing a
  // club page shows about its members.
  revalidateShelves();
  return { ok: true };
}

/**
 * Put a book on a reader's shelf, finding or creating the book itself.
 *
 * Two ways in, one function. With an `olid` the book is Open Library's, and
 * the record is upserted under it — two readers adding the same book share
 * one row, and a title that has since been corrected upstream is corrected
 * here. Without one the reader typed it in, and it gets an id of its own
 * under `manual:` so it can never collide with a catalogue entry or be
 * merged into one by accident.
 *
 * The shelving itself, including the finish date, goes through
 * `upsertUserBook` either way.
 */
export async function addBookForReader(args: {
  userId: string;
  /** Open Library's id, or absent for a book the reader typed in. */
  olid?: string;
  title: string;
  author: string;
  coverUrl?: string | null;
  shelf: ShelfValue;
}): Promise<{ userBookId: string }> {
  const cover = args.coverUrl?.trim() || null;

  const book = args.olid
    ? await prisma.book.upsert({
        where: { olid: args.olid },
        update: { title: args.title, author: args.author, coverUrl: cover },
        create: {
          olid: args.olid,
          title: args.title,
          author: args.author,
          coverUrl: cover,
        },
      })
    : await prisma.book.create({
        data: {
          olid: `manual:${randomUUID()}`,
          title: args.title,
          author: args.author,
          coverUrl: cover,
        },
      });

  const userBook = await upsertUserBook({
    userId: args.userId,
    bookId: book.id,
    shelf: args.shelf,
  });

  revalidateOwnPages();
  return { userBookId: userBook.id };
}
