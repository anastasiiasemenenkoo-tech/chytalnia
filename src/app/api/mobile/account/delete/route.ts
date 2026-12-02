import { deleteReader } from "@/lib/account";
import { requireMobileReader } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { DeleteAccountSchema } from "@/lib/validators";

/**
 * Close this account for good: `{ confirm }`, which must be the account's
 * own address.
 *
 * Apple requires an app that lets you create an account to let you destroy
 * it from inside the app, and that is why this exists — but it is the
 * right thing regardless: making an account on a phone and having to find
 * a browser to undo it is not a door, it is a trapdoor.
 *
 * A POST rather than a DELETE with a body. The verb would be more honest,
 * but bodies on DELETE are the kind of thing proxies drop, and this is a
 * poor request to have arrive half-formed.
 *
 * There is no undo, and the token is useless the moment this returns.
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

  const parsed = DeleteAccountSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "mismatch" },
      { status: 422, headers: NO_STORE },
    );
  }

  const removed = await deleteReader({
    userId: gate.reader.id,
    email: gate.reader.email,
    confirm: parsed.data.confirm,
  });

  if (!removed.ok) {
    return Response.json(
      { error: "mismatch" },
      { status: 422, headers: NO_STORE },
    );
  }

  return Response.json({ deleted: true }, { headers: NO_STORE });
}
