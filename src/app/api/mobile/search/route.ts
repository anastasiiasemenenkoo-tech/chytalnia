import { requireMobileReader } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { findBooks } from "@/lib/openlibrary";
import { consume, limits } from "@/lib/rate-limit";

/**
 * Search Open Library: `?q=`.
 *
 * Behind the token for the same reason the web keeps its search behind the
 * session — this app is not a free proxy to somebody else's API — and
 * behind a rate limit on top, because a JSON endpoint is a great deal
 * easier to point a script at than a form is.
 *
 * `searchedAs` comes back untouched: a Cyrillic query that finds nothing
 * is retried under an English name, and the reader is owed the name their
 * results were actually found under rather than a silent substitution.
 */
export async function GET(request: Request) {
  const gate = await requireMobileReader(request);
  if ("response" in gate) return gate.response;

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (!query) {
    return Response.json(
      { hits: [], searchedAs: null },
      { headers: NO_STORE },
    );
  }

  const limit = await consume(limits.bookSearch(gate.reader.id));
  if (!limit.ok) {
    return Response.json(
      { error: "tooManySearches", retryAfterMinutes: limit.retryAfterMinutes },
      {
        status: 429,
        headers: {
          ...NO_STORE,
          "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)),
        },
      },
    );
  }

  const { hits, searchedAs } = await findBooks(query);
  return Response.json({ hits, searchedAs }, { headers: NO_STORE });
}
