import { requireMobileReader } from "@/lib/mobile-auth";
import {
  mobileBookDetail,
  mobileBookNotFound,
  NO_STORE,
} from "@/lib/mobile-books";
import { applyRatingAndReview } from "@/lib/user-books";
import { RatingAndReviewSchema } from "@/lib/validators";

/**
 * The reader's verdict on a book: `{ rating, review }`.
 *
 * `rating` is one to five, or `null` to take the stars away. `review` is
 * optional in the proper PATCH sense — leave it out and the review stays as
 * it was, send `null` or "" and it is deleted. That distinction is what the
 * phone needs: tapping a star sends a rating alone, and a review written
 * last week has to survive it.
 *
 * The id comes from the path, never the body, and the whole saved record
 * comes back, for the reasons set out in the progress handler next door.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const gate = await requireMobileReader(request);
  if ("response" in gate) return gate.response;

  const { id } = await params;

  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    return Response.json(
      { error: "invalidBody" },
      { status: 400, headers: NO_STORE },
    );
  }

  const parsed = RatingAndReviewSchema.safeParse({ ...body, userBookId: id });
  if (!parsed.success) {
    const issue =
      ["rating", "review"]
        .map((field) =>
          parsed.error.issues.find((i) => i.path[0] === field),
        )
        .find((i) => i !== undefined) ?? parsed.error.issues[0];

    return Response.json(
      { error: issue?.message ?? "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const result = await applyRatingAndReview({
    userId: gate.reader.id,
    userBookId: parsed.data.userBookId,
    rating: parsed.data.rating,
    // Keep "absent" absent: `?? undefined` would be the same value, but
    // spelling it out says that the key being missing is the message.
    ...("review" in body ? { review: parsed.data.review ?? "" } : {}),
  });
  if (!result.ok) return mobileBookNotFound();

  const book = await mobileBookDetail(gate.reader.id, id);
  if (!book) return mobileBookNotFound();

  return Response.json({ book }, { headers: NO_STORE });
}
