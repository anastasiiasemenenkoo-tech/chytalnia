import { describe, expect, it } from "vitest";

import { notesPatch, reviewPatch } from "@/lib/book-writing";

const now = new Date("2026-11-29T10:00:00.000Z");

describe("reviewPatch", () => {
  it("stamps the moment a book was rated", () => {
    expect(reviewPatch({ rating: 4, now })).toEqual({
      rating: 4,
      ratedAt: now,
    });
  });

  it("leaves the review alone when none was sent", () => {
    // Tapping a star sends the rating and nothing else. A review the reader
    // wrote last week must survive that.
    const patch = reviewPatch({ rating: 5, now });
    expect("review" in patch).toBe(false);
    expect("reviewUpdatedAt" in patch).toBe(false);
  });

  it("clears the date along with the stars", () => {
    expect(reviewPatch({ rating: null, now })).toEqual({
      rating: null,
      ratedAt: null,
    });
  });

  it("saves a review trimmed, with the time it was written", () => {
    expect(reviewPatch({ rating: 5, review: "  Варто.  ", now })).toEqual({
      rating: 5,
      ratedAt: now,
      review: "Варто.",
      reviewUpdatedAt: now,
    });
  });

  it("treats a review of spaces as no review", () => {
    expect(reviewPatch({ rating: 3, review: "   \n  ", now })).toEqual({
      rating: 3,
      ratedAt: now,
      review: null,
      reviewUpdatedAt: null,
    });
  });

  it("clears the timestamp when the review is emptied", () => {
    // The bug this is here for: keeping `reviewUpdatedAt` on an emptied
    // review, so the book reads "відгук оновлено" beside nothing.
    expect(reviewPatch({ rating: 3, review: "", now }).reviewUpdatedAt).toBeNull();
    expect(reviewPatch({ rating: 3, review: null, now }).reviewUpdatedAt).toBeNull();
  });

  it("can take the stars away and keep the review", () => {
    const patch = reviewPatch({ rating: null, now });
    expect(patch.rating).toBeNull();
    expect("review" in patch).toBe(false);
  });
});

describe("notesPatch", () => {
  it("saves notes trimmed, with the time they were written", () => {
    expect(notesPatch({ notes: "  Перечитати взимку.  ", now })).toEqual({
      notes: "Перечитати взимку.",
      notesUpdatedAt: now,
    });
  });

  it("treats notes of spaces as no notes", () => {
    expect(notesPatch({ notes: "   \n ", now })).toEqual({
      notes: null,
      notesUpdatedAt: null,
    });
  });

  it("clears the timestamp when the notes are emptied", () => {
    // Same trap as the review: notes deleted but still dated read as
    // "edited just now" beside an empty box.
    expect(notesPatch({ notes: "", now }).notesUpdatedAt).toBeNull();
    expect(notesPatch({ notes: null, now }).notesUpdatedAt).toBeNull();
    expect(notesPatch({ notes: undefined, now }).notes).toBeNull();
  });
});
