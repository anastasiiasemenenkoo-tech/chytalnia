import { addClubComment } from "@/lib/clubs";
import { requireMobileReader } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { mobileClubDetail } from "@/lib/mobile-clubs";
import { ClubCommentSchema } from "@/lib/validators";

/**
 * Say something in a club: `{ body, parentId? }`.
 *
 * `ClubCommentSchema` is the web's own, down to the two-thousand-character
 * limit, and `addClubComment` holds the guards — you must be in the club,
 * and a reply must answer a top-level comment of that same club.
 *
 * Answers with the club as it now reads, so the screen shows the thread
 * including the comment just posted rather than appending its own guess.
 */
export async function POST(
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

  const parsed = ClubCommentSchema.safeParse({
    ...body,
    clubId: id,
    parentId: (body as { parentId?: unknown }).parentId ?? "",
  });
  if (!parsed.success) {
    const issue =
      parsed.error.issues.find((i) => i.path[0] === "body") ??
      parsed.error.issues[0];
    return Response.json(
      { error: issue?.message ?? "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const result = await addClubComment({
    userId: gate.reader.id,
    clubId: id,
    body: parsed.data.body,
    parentId: parsed.data.parentId,
  });
  if (!result.ok) {
    return Response.json(
      { error: result.reason },
      { status: result.reason === "notMember" ? 403 : 404, headers: NO_STORE },
    );
  }

  const club = await mobileClubDetail(gate.reader.id, id);
  if (!club) {
    return Response.json(
      { error: "notFound" },
      { status: 404, headers: NO_STORE },
    );
  }

  return Response.json({ club }, { status: 201, headers: NO_STORE });
}
