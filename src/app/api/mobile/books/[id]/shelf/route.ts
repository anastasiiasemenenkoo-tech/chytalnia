import { requireMobileReader } from "@/lib/mobile-auth";
import {
  mobileBookDetail,
  mobileBookNotFound,
  NO_STORE,
} from "@/lib/mobile-books";
import { applyShelf } from "@/lib/user-books";
import { MoveBookSchema } from "@/lib/validators";

/**
 * Move a book to another shelf: `{ shelf }`.
 *
 * `MoveBookSchema` is the web's own, so the four shelf names are one list
 * rather than two, and a fifth answers `shelfInvalid` either way.
 *
 * Reaching the read shelf stamps a finish date and settles any duel over
 * the book; leaving it takes the date away. Both are the server's decision,
 * which is why the whole saved record comes back rather than an
 * acknowledgement — the screen has no business re-deriving either.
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

  const parsed = MoveBookSchema.safeParse({ ...body, userBookId: id });
  if (!parsed.success) {
    const issue =
      parsed.error.issues.find((i) => i.path[0] === "shelf") ??
      parsed.error.issues[0];
    return Response.json(
      { error: issue?.message ?? "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const result = await applyShelf({
    userId: gate.reader.id,
    userBookId: parsed.data.userBookId,
    shelf: parsed.data.shelf,
  });
  if (!result.ok) return mobileBookNotFound();

  const book = await mobileBookDetail(gate.reader.id, id);
  if (!book) return mobileBookNotFound();

  return Response.json({ book }, { headers: NO_STORE });
}
