import { describe, expect, it } from "vitest";

import { finishedAtForShelf } from "@/lib/shelf";

const now = new Date("2026-11-30T12:00:00.000Z");
const real = new Date("2026-02-14T10:00:00.000Z");

describe("finishedAtForShelf", () => {
  it("stamps a book finished for the first time", () => {
    expect(finishedAtForShelf({ shelf: "READ", finishedAt: null, now })).toEqual(
      now,
    );
  });

  it("keeps the date a book was actually finished on", () => {
    // The bug this exists for: shelving a book you had already read rewrote
    // the year it was read in, and the year in review is built from it.
    expect(finishedAtForShelf({ shelf: "READ", finishedAt: real, now })).toEqual(
      real,
    );
  });

  it("clears the date on every other shelf", () => {
    for (const shelf of ["READING", "WANT_TO_READ", "ABANDONED"] as const) {
      expect(finishedAtForShelf({ shelf, finishedAt: real, now })).toBeNull();
    }
  });

  it("leaves an unfinished book on another shelf without a date", () => {
    expect(
      finishedAtForShelf({ shelf: "READING", finishedAt: null, now }),
    ).toBeNull();
  });
});
