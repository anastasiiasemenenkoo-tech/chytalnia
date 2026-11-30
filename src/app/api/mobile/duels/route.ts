import { requireMobileReader } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { mobileDuels } from "@/lib/mobile-clubs";

/** Every duel this reader is on either side of. */
export async function GET(request: Request) {
  const gate = await requireMobileReader(request);
  if ("response" in gate) return gate.response;

  return Response.json(
    { duels: await mobileDuels(gate.reader.id) },
    { headers: NO_STORE },
  );
}
