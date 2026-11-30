import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.fn();
const upsert = vi.fn();
const update = vi.fn();
const settle = vi.fn();
const bookUpsert = vi.fn();
const bookCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    userBook: { findUnique, upsert, update },
    book: { upsert: bookUpsert, create: bookCreate },
  },
}));
vi.mock("@/actions/duels", () => ({
  settleDuelsForFinishedBook: settle,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const {
  addBookForReader,
  applyNotes,
  applyRatingAndReview,
  applyReadingProgress,
  applyShelf,
  upsertUserBook,
} = await import("@/lib/user-books");

const args = { userId: "u1", bookId: "b1" } as const;

/** What the upsert was told to write on an existing row. */
function written() {
  return upsert.mock.calls[0][0].update as { finishedAt: Date | null };
}

describe("upsertUserBook", () => {
  beforeEach(() => {
    findUnique.mockReset();
    upsert.mockReset().mockResolvedValue({ id: "ub1" });
    settle.mockReset();
  });

  it("keeps the date a book was actually finished on", async () => {
    // The bug: shelving a book you had already read — from a club, or a
    // second trip through search — stamped today over the real date, and the
    // year in review is built from that column.
    const realDate = new Date("2026-02-14T10:00:00.000Z");
    findUnique.mockResolvedValue({ finishedAt: realDate });

    await upsertUserBook({ ...args, shelf: "READ" });

    expect(written().finishedAt).toEqual(realDate);
  });

  it("stamps a book finished for the first time", async () => {
    findUnique.mockResolvedValue({ finishedAt: null });
    const before = Date.now();

    await upsertUserBook({ ...args, shelf: "READ" });

    const stamped = written().finishedAt;
    expect(stamped).toBeInstanceOf(Date);
    expect(stamped!.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("stamps a book that was not on any shelf yet", async () => {
    findUnique.mockResolvedValue(null);

    await upsertUserBook({ ...args, shelf: "READ" });

    expect(written().finishedAt).toBeInstanceOf(Date);
  });

  it("clears the date when the book leaves the read shelf", async () => {
    findUnique.mockResolvedValue({ finishedAt: new Date("2026-02-14") });

    for (const shelf of ["READING", "WANT_TO_READ", "ABANDONED"] as const) {
      upsert.mockClear();
      await upsertUserBook({ ...args, shelf });
      // Abandoned books must stay out of the yearly goal, which counts rows
      // with a finish date.
      expect(written().finishedAt).toBeNull();
    }
  });

  it("settles a duel only on a finish", async () => {
    findUnique.mockResolvedValue(null);

    await upsertUserBook({ ...args, shelf: "READ" });
    expect(settle).toHaveBeenCalledWith("u1", "b1");

    settle.mockClear();
    await upsertUserBook({ ...args, shelf: "READING" });
    expect(settle).not.toHaveBeenCalled();
  });
});

describe("applyReadingProgress", () => {
  const progress = {
    userId: "u1",
    userBookId: "ub1",
    pagesRead: 100,
    totalPages: 300,
  } as const;

  /** What the update was told to write. */
  function wrote() {
    return update.mock.calls[0][0].data as {
      pagesRead: number;
      totalPages: number;
      progressUpdated: Date;
      shelf?: string;
      finishedAt?: Date;
    };
  }

  beforeEach(() => {
    findUnique.mockReset();
    update.mockReset().mockResolvedValue({ id: "ub1" });
    settle.mockReset();
  });

  it("will not write to another reader's row", async () => {
    // The whole point of the function taking a `userId`. Every reader's
    // shelves share one table, so a cuid from somewhere else would otherwise
    // be an edit to a stranger's book — and the phone sends ids straight
    // from a URL.
    findUnique.mockResolvedValue({
      userId: "someone-else",
      shelf: "READING",
      bookId: "b1",
    });

    const result = await applyReadingProgress(progress);

    expect(result).toEqual({ ok: false, reason: "notFound" });
    expect(update).not.toHaveBeenCalled();
  });

  it("answers a missing row exactly as it answers someone else's", async () => {
    // Same answer, so a caller probing ids learns nothing about which exist.
    findUnique.mockResolvedValue(null);

    expect(await applyReadingProgress(progress)).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("saves the page count part-way through and leaves the shelf alone", async () => {
    findUnique.mockResolvedValue({
      userId: "u1",
      shelf: "READING",
      bookId: "b1",
    });

    const result = await applyReadingProgress(progress);

    expect(result).toEqual({ ok: true, promoted: false });
    expect(wrote().pagesRead).toBe(100);
    expect(wrote().totalPages).toBe(300);
    expect(wrote().progressUpdated).toBeInstanceOf(Date);
    expect(wrote().shelf).toBeUndefined();
    expect(wrote().finishedAt).toBeUndefined();
    expect(settle).not.toHaveBeenCalled();
  });

  it("finishes a book read to its last page, and settles the duel", async () => {
    findUnique.mockResolvedValue({
      userId: "u1",
      shelf: "READING",
      bookId: "b1",
    });

    const result = await applyReadingProgress({ ...progress, pagesRead: 300 });

    expect(result).toEqual({ ok: true, promoted: true });
    expect(wrote().shelf).toBe("READ");
    expect(wrote().finishedAt).toBeInstanceOf(Date);
    // A duel is won by finishing the book, wherever that happens — which is
    // the reason this function exists instead of a second copy for mobile.
    expect(settle).toHaveBeenCalledWith("u1", "b1");
  });

  it("does not re-stamp a book already on the read shelf", async () => {
    findUnique.mockResolvedValue({ userId: "u1", shelf: "READ", bookId: "b1" });

    const result = await applyReadingProgress({ ...progress, pagesRead: 300 });

    // Correcting the page count of a finished book must not overwrite the
    // date it was finished on.
    expect(result).toEqual({ ok: true, promoted: false });
    expect(wrote().finishedAt).toBeUndefined();
    expect(settle).not.toHaveBeenCalled();
  });

  it("does not take a read book off its shelf when pages are corrected down", async () => {
    findUnique.mockResolvedValue({ userId: "u1", shelf: "READ", bookId: "b1" });

    await applyReadingProgress({ ...progress, pagesRead: 10 });

    expect(wrote().shelf).toBeUndefined();
    expect(wrote().finishedAt).toBeUndefined();
  });
});

describe("applyRatingAndReview", () => {
  const args = { userId: "u1", userBookId: "ub1" } as const;

  function wrote() {
    return update.mock.calls[0][0].data as Record<string, unknown>;
  }

  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue({ userId: "u1" });
    update.mockReset().mockResolvedValue({ id: "ub1" });
  });

  it("will not write to another reader's row", async () => {
    findUnique.mockResolvedValue({ userId: "someone-else" });

    expect(await applyRatingAndReview({ ...args, rating: 5 })).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("answers a missing row exactly as it answers someone else's", async () => {
    findUnique.mockResolvedValue(null);

    expect(await applyRatingAndReview({ ...args, rating: 5 })).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("does not touch the review when only the stars were sent", async () => {
    // Tapping a star on the shelf, or on the phone, must not delete the
    // review the reader wrote last week.
    await applyRatingAndReview({ ...args, rating: 4 });

    expect(wrote().rating).toBe(4);
    expect(wrote().ratedAt).toBeInstanceOf(Date);
    expect("review" in wrote()).toBe(false);
    expect("reviewUpdatedAt" in wrote()).toBe(false);
  });

  it("takes the stars and their date away together", async () => {
    await applyRatingAndReview({ ...args, rating: null });

    expect(wrote().rating).toBeNull();
    expect(wrote().ratedAt).toBeNull();
  });

  it("saves stars and words in one write", async () => {
    await applyRatingAndReview({ ...args, rating: 5, review: "  Варто.  " });

    expect(wrote().rating).toBe(5);
    expect(wrote().review).toBe("Варто.");
    expect(wrote().reviewUpdatedAt).toBeInstanceOf(Date);
  });

  it("deletes a review the reader emptied", async () => {
    await applyRatingAndReview({ ...args, rating: 5, review: "" });

    expect(wrote().review).toBeNull();
    expect(wrote().reviewUpdatedAt).toBeNull();
  });
});

describe("applyNotes", () => {
  const args = { userId: "u1", userBookId: "ub1" } as const;

  function wrote() {
    return update.mock.calls[0][0].data as Record<string, unknown>;
  }

  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue({ userId: "u1" });
    update.mockReset().mockResolvedValue({ id: "ub1" });
  });

  it("will not write to another reader's row", async () => {
    // The column this touches is the one the privacy policy is about, so
    // the ownership check matters here more than anywhere.
    findUnique.mockResolvedValue({ userId: "someone-else" });

    expect(await applyNotes({ ...args, notes: "Тихо" })).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("answers a missing row exactly as it answers someone else's", async () => {
    findUnique.mockResolvedValue(null);

    expect(await applyNotes({ ...args, notes: "Тихо" })).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("saves notes with the time they were written", async () => {
    await applyNotes({ ...args, notes: "  Перечитати взимку.  " });

    expect(wrote().notes).toBe("Перечитати взимку.");
    expect(wrote().notesUpdatedAt).toBeInstanceOf(Date);
  });

  it("deletes notes the reader emptied", async () => {
    await applyNotes({ ...args, notes: "   " });

    expect(wrote().notes).toBeNull();
    expect(wrote().notesUpdatedAt).toBeNull();
  });

  it("touches nothing but the notes", async () => {
    // A rating, a review and a reading position are not this function's
    // business, and an accidental key here would quietly wipe one.
    await applyNotes({ ...args, notes: "Тихо" });

    expect(Object.keys(wrote()).sort()).toEqual(["notes", "notesUpdatedAt"]);
  });
});

describe("applyShelf", () => {
  const args = { userId: "u1", userBookId: "ub1" } as const;
  const real = new Date("2026-02-14T10:00:00.000Z");

  function wrote() {
    return update.mock.calls[0][0].data as {
      shelf: string;
      finishedAt: Date | null;
    };
  }

  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue({
      userId: "u1",
      bookId: "b1",
      finishedAt: null,
    });
    update.mockReset().mockResolvedValue({ id: "ub1" });
    settle.mockReset();
  });

  it("will not move another reader's book", async () => {
    findUnique.mockResolvedValue({
      userId: "someone-else",
      bookId: "b1",
      finishedAt: null,
    });

    expect(await applyShelf({ ...args, shelf: "READ" })).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(update).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });

  it("answers a missing row exactly as it answers someone else's", async () => {
    findUnique.mockResolvedValue(null);

    expect(await applyShelf({ ...args, shelf: "READ" })).toEqual({
      ok: false,
      reason: "notFound",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("stamps a book finished and settles the duel", async () => {
    await applyShelf({ ...args, shelf: "READ" });

    expect(wrote().shelf).toBe("READ");
    expect(wrote().finishedAt).toBeInstanceOf(Date);
    expect(settle).toHaveBeenCalledWith("u1", "b1");
  });

  it("keeps the date a book was actually finished on", async () => {
    findUnique.mockResolvedValue({
      userId: "u1",
      bookId: "b1",
      finishedAt: real,
    });

    await applyShelf({ ...args, shelf: "READ" });

    expect(wrote().finishedAt).toEqual(real);
  });

  it("takes the date away when the book leaves the read shelf", async () => {
    findUnique.mockResolvedValue({
      userId: "u1",
      bookId: "b1",
      finishedAt: real,
    });

    for (const shelf of ["READING", "WANT_TO_READ", "ABANDONED"] as const) {
      update.mockClear();
      settle.mockClear();
      await applyShelf({ ...args, shelf });
      // Abandoned books must stay out of the yearly goal, which counts rows
      // with a finish date.
      expect(wrote().finishedAt).toBeNull();
      expect(settle).not.toHaveBeenCalled();
    }
  });
});

describe("addBookForReader", () => {
  const typed = {
    userId: "u1",
    title: "  Місто  ",
    author: "  Валер'ян Підмогильний  ",
    shelf: "READING",
  } as const;

  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue(null);
    upsert.mockReset().mockResolvedValue({ id: "ub1" });
    bookUpsert.mockReset().mockResolvedValue({ id: "b1" });
    bookCreate.mockReset().mockResolvedValue({ id: "b1" });
    settle.mockReset();
  });

  it("finds a catalogue book by its Open Library id", async () => {
    await addBookForReader({ ...typed, olid: "/works/OL123W" });

    // Upsert, not create: two readers adding the same book share one row.
    expect(bookUpsert).toHaveBeenCalled();
    expect(bookUpsert.mock.calls[0][0].where).toEqual({
      olid: "/works/OL123W",
    });
    expect(bookCreate).not.toHaveBeenCalled();
  });

  it("gives a hand-typed book an id of its own", async () => {
    await addBookForReader(typed);

    // Never an upsert without an olid: two readers typing "Місто" must not
    // be merged into one row, and neither must a hand-typed book and the
    // catalogue entry it half resembles.
    expect(bookUpsert).not.toHaveBeenCalled();
    const created = bookCreate.mock.calls[0][0].data as { olid: string };
    expect(created.olid.startsWith("manual:")).toBe(true);
  });

  it("gives every hand-typed book a different id", async () => {
    await addBookForReader(typed);
    await addBookForReader(typed);

    const [first, second] = bookCreate.mock.calls.map(
      (c) => (c[0].data as { olid: string }).olid,
    );
    expect(first).not.toEqual(second);
  });

  it("stores a cover of empty string as no cover", async () => {
    // The web's form sends "" for a book Open Library has no cover for,
    // and an empty string in that column would render as a broken image.
    await addBookForReader({ ...typed, olid: "/works/OL1W", coverUrl: "  " });

    expect(bookUpsert.mock.calls[0][0].create.coverUrl).toBeNull();
  });

  it("shelves the book it found or made", async () => {
    const result = await addBookForReader({ ...typed, olid: "/works/OL1W" });

    expect(upsert).toHaveBeenCalled();
    expect(result).toEqual({ userBookId: "ub1" });
  });
});
