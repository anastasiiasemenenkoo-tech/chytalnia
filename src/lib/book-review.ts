/**
 * What a rating and a review turn into on the row, worked out without a
 * database in sight.
 *
 * Three small rules live here, and each of them has a way of going wrong
 * that no type catches:
 *
 * A review of spaces is not a review. Trimmed to nothing it becomes `null`,
 * and `reviewUpdatedAt` goes with it — a cleared review that keeps its
 * timestamp shows up later as "edited just now" beside nothing at all.
 *
 * Taking the stars away clears `ratedAt` too, for the same reason.
 *
 * And a review that is not mentioned is not a review that was emptied. The
 * phone taps a star without sending the review text, and the difference
 * between "leave it" and "clear it" is the one thing a form cannot express
 * and a PATCH must.
 */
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

  const text = args.review?.trim() || null;
  patch.review = text;
  patch.reviewUpdatedAt = text ? args.now : null;
  return patch;
}
