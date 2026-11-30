import { requireMobileReader } from "@/lib/mobile-auth";
import {
  mobileBookDetail,
  mobileBookNotFound,
  NO_STORE,
} from "@/lib/mobile-books";
import { applyNotes } from "@/lib/user-books";
import { NotesSchema } from "@/lib/validators";

/**
 * The reader's private notes on a book: `{ notes }`.
 *
 * No PATCH subtlety here, unlike its neighbour. The notes box is the only
 * thing that writes this column, so what it submits is what the notes
 * become: text saves, empty deletes. `NotesSchema` is the web's own, down
 * to the four-thousand-character limit.
 *
 * These are the one thing on the record that nobody else may ever see, so
 * the answer carries `no-store` like the others — and the ownership check
 * inside `applyNotes` is what keeps a guessed id from reading them back.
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

  const parsed = NotesSchema.safeParse({
    notes: (body as { notes?: unknown }).notes ?? "",
    userBookId: id,
  });
  if (!parsed.success) {
    const issue =
      parsed.error.issues.find((i) => i.path[0] === "notes") ??
      parsed.error.issues[0];
    return Response.json(
      { error: issue?.message ?? "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const result = await applyNotes({
    userId: gate.reader.id,
    userBookId: parsed.data.userBookId,
    notes: parsed.data.notes ?? "",
  });
  if (!result.ok) return mobileBookNotFound();

  const book = await mobileBookDetail(gate.reader.id, id);
  if (!book) return mobileBookNotFound();

  return Response.json({ book }, { headers: NO_STORE });
}
