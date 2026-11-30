import { requireMobileReader } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { mobileClubDetail } from "@/lib/mobile-clubs";

/**
 * One club: its book, its members and what they have said.
 *
 * Membership is the security boundary and it is inside the query — a club
 * the reader is not in is indistinguishable here from a club that does not
 * exist, which is the only honest answer to give somebody holding an id
 * they were not given.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const gate = await requireMobileReader(request);
  if ("response" in gate) return gate.response;

  const { id } = await params;
  const club = await mobileClubDetail(gate.reader.id, id);
  if (!club) {
    return Response.json(
      { error: "notFound" },
      { status: 404, headers: NO_STORE },
    );
  }

  return Response.json({ club }, { headers: NO_STORE });
}
