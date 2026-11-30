/**
 * What the parts of a book a reader writes — the stars, the review, the
 * private notes — turn into on the row, worked out without a database in
 * sight.
 *
 * A few small rules live here, and each has a way of going wrong that no
 * type catches:
 *
 * Text of spaces is not text. Trimmed to nothing it becomes `null`, and its
 * timestamp goes with it — a cleared review that keeps `reviewUpdatedAt`
 * shows up later as "edited just now" beside nothing at all.
 *
 * Taking the stars away clears `ratedAt` too, for the same reason.
 *
 * And a review that is not mentioned is not a review that was emptied. The
 * phone taps a star without sending the review text, and the difference
 * between "leave it" and "clear it" is the one thing a form cannot express
 * and a PATCH must.
 */

/** Trimmed text, or null — spaces are nothing, and nothing has no date. */
function written(text: string | null | undefined): string | null {
  return text?.trim() || null;
}
export type ReviewPatch = {
  rating: number | null;
  ratedAt: Date | null;
  review?: string | null;
  reviewUpdatedAt?: Date | null;
};

export function reviewPatch(args: {
  rating: number | null;
  /** Absent (`undefined`) leaves the review alone; `null` or "" clears it. */
  review?: string | null;
  now: Date;
}): ReviewPatch {
  const patch: ReviewPatch = {
    rating: args.rating,
    ratedAt: args.rating === null ? null : args.now,
  };

  if (args.review === undefined) return patch;

  const text = written(args.review);
  patch.review = text;
  patch.reviewUpdatedAt = text ? args.now : null;
  return patch;
}

export type NotesPatch = {
  notes: string | null;
  notesUpdatedAt: Date | null;
};

/**
 * The reader's private notes.
 *
 * Simpler than the review: the notes box is the only thing that ever writes
 * this column, so there is no "left alone" case to tell apart from "emptied"
 * — what the editor submits is what the notes become.
 */
export function notesPatch(args: {
  notes: string | null | undefined;
  now: Date;
}): NotesPatch {
  const text = written(args.notes);
  return { notes: text, notesUpdatedAt: text ? args.now : null };
}
