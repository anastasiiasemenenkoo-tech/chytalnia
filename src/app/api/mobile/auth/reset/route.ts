import { requestPasswordReset } from "@/lib/auth-flows";
import { NO_STORE } from "@/lib/mobile-books";
import { callerAddress } from "@/lib/rate-limit";
import { RequestPasswordResetSchema } from "@/lib/validators";

/**
 * Ask for a way back into an account: `{ email }`.
 *
 * Answers `{ sent: true }` whether or not the address is registered.
 * Saying "no such reader" would make this a way of asking the app which
 * addresses have accounts here, which is nobody's business but the
 * owner's — and the phone must not be a softer way to ask than the web.
 *
 * The letter carries a link to the web page that actually sets the new
 * password. Resetting it inside the app would need that link to open the
 * app, which is a separate piece of work; asking for the letter is the
 * part a phone can do today, and it is the part that was missing.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    return Response.json(
      { error: "invalidBody" },
      { status: 400, headers: NO_STORE },
    );
  }

  const parsed = RequestPasswordResetSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const asked = await requestPasswordReset({
    email: parsed.data.email,
    address: await callerAddress(),
  });

  if (!asked.ok) {
    return Response.json(
      { error: "tooManyResets", retryAfterMinutes: asked.retryAfterMinutes },
      { status: 429, headers: NO_STORE },
    );
  }

  return Response.json({ sent: true }, { headers: NO_STORE });
}
