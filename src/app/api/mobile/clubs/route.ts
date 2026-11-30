import { requireMobileReader } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { mobileClubs } from "@/lib/mobile-clubs";

/** The clubs this reader belongs to. */
export async function GET(request: Request) {
  const gate = await requireMobileReader(request);
  if ("response" in gate) return gate.response;

  return Response.json(
    { clubs: await mobileClubs(gate.reader.id) },
    { headers: NO_STORE },
  );
}
