import { answerDuel } from "@/lib/clubs";
import { requireMobileReader } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { mobileDuels } from "@/lib/mobile-clubs";

/**
 * Answer a challenge: `{ accept: true | false }`.
 *
 * The guards are in `answerDuel`, which the web's `respondToDuel` calls
 * too. Nobody is told they have been challenged — there are no
 * notifications yet — so until there are, a duels screen in a pocket is
 * the closest thing to being told.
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

  const accept = (body as { accept?: unknown }).accept;
  if (typeof accept !== "boolean") {
    return Response.json(
      { error: "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const result = await answerDuel({
    userId: gate.reader.id,
    duelId: id,
    accept,
  });
  if (!result.ok) {
    return Response.json(
      { error: result.reason },
      { status: result.reason === "notFound" ? 404 : 403, headers: NO_STORE },
    );
  }

  return Response.json(
    { status: result.status, duels: await mobileDuels(gate.reader.id) },
    { headers: NO_STORE },
  );
}
