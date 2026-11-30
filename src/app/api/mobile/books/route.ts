import { prisma } from "@/lib/db";
import { requireMobileReader } from "@/lib/mobile-auth";
import {
  mobileBookDetail,
  mobileBookNotFound,
  NO_STORE,
} from "@/lib/mobile-books";
import { addBookForReader } from "@/lib/user-books";
import { MobileAddBookSchema, ShelfEnum } from "@/lib/validators";

/**
 * The reader's own shelves, optionally one shelf at a time.
 *
 * Note the explicit `select`. These are the caller's own rows, so their
 * private notes would be theirs to read — but the payload leaves `notes` and
 * `review` out anyway, because no screen in the app shows them yet and the
 * cheapest way to not leak a column over the network is to not fetch it.
 * `src/lib/private-columns.test.ts` is what keeps this honest; see the long
 * comment at the top of that file for the bug that earned the rule.
 */
export async function GET(request: Request) {
  const gate = await requireMobileReader(request);
  if ("response" in gate) return gate.response;

  const requested = new URL(request.url).searchParams.get("shelf");
  const shelf = requested ? ShelfEnum.safeParse(requested) : null;
  if (shelf && !shelf.success) {
    return Response.json(
      { error: "shelfInvalid" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const books = await prisma.userBook.findMany({
    where: {
      userId: gate.reader.id,
      ...(shelf?.success ? { shelf: shelf.data } : {}),
    },
    select: {
      id: true,
      shelf: true,
      addedAt: true,
      finishedAt: true,
      pagesRead: true,
      totalPages: true,
      rating: true,
      book: {
        select: {
          id: true,
          olid: true,
          title: true,
          author: true,
          coverUrl: true,
        },
      },
    },
    // Newest first: the shelf screen is read from the top and "what did I
    // just add" is the question it answers most often.
    orderBy: { addedAt: "desc" },
  });

  return Response.json(
    { books },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Put a book on a shelf.
 *
 * With an `olid` the book comes from the catalogue; without one the reader
 * typed it in and the server mints an id. Both go through
 * `addBookForReader`, which the web's two add actions use as well.
 *
 * A book already on a shelf is moved rather than duplicated, and keeps the
 * date it was finished on — that is `upsertUserBook`'s doing, and the
 * reason adding a book twice has never cost anyone a year of their reading.
 *
 * Answers with the saved record, so the phone can show the book it just
 * added without asking again.
 */
export async function POST(request: Request) {
  const gate = await requireMobileReader(request);
  if ("response" in gate) return gate.response;

  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    return Response.json(
      { error: "invalidBody" },
      { status: 400, headers: NO_STORE },
    );
  }

  const parsed = MobileAddBookSchema.safeParse(body);
  if (!parsed.success) {
    const issue =
      ["title", "author", "shelf", "coverUrl", "olid"]
        .map((field) => parsed.error.issues.find((i) => i.path[0] === field))
        .find((i) => i !== undefined) ?? parsed.error.issues[0];
    return Response.json(
      { error: issue?.message ?? "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const { userBookId } = await addBookForReader({
    userId: gate.reader.id,
    ...parsed.data,
  });

  const book = await mobileBookDetail(gate.reader.id, userBookId);
  if (!book) return mobileBookNotFound();

  return Response.json({ book }, { status: 201, headers: NO_STORE });
}
