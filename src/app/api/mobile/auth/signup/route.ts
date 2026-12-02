import { createReader } from "@/lib/auth-flows";
import { prisma } from "@/lib/db";
import { issueMobileToken } from "@/lib/mobile-auth";
import { NO_STORE } from "@/lib/mobile-books";
import { callerAddress } from "@/lib/rate-limit";
import { SignupSchema } from "@/lib/validators";

/**
 * Make an account: `{ email, name, password, passwordConfirm }`.
 *
 * Until this existed, installing the app without already having an account
 * meant a sign-in form and no way past it.
 *
 * `SignupSchema` is the web's own, down to the eight-character minimum and
 * the two passwords having to match, and `createReader` holds the rest —
 * the per-address limit, and the race between two people claiming one
 * address in the same second.
 *
 * Answers with a token, so signing up and being signed in are one step
 * rather than two. The web does the same thing through Auth.js.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    return Response.json(
      { error: "invalidBody" },
      { status: 400, headers: NO_STORE },
    );
  }

  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) {
    const issue =
      ["email", "name", "password", "passwordConfirm"]
        .map((field) => parsed.error.issues.find((i) => i.path[0] === field))
        .find((i) => i !== undefined) ?? parsed.error.issues[0];
    return Response.json(
      { error: issue?.message ?? "invalidBody" },
      { status: 422, headers: NO_STORE },
    );
  }

  const made = await createReader({
    email: parsed.data.email,
    name: parsed.data.name,
    password: parsed.data.password,
    address: await callerAddress(),
  });

  if (!made.ok) {
    return made.reason === "emailTaken"
      ? Response.json(
          { error: "emailTaken" },
          { status: 409, headers: NO_STORE },
        )
      : Response.json(
          {
            error: "tooManySignups",
            retryAfterMinutes: made.retryAfterMinutes,
          },
          { status: 429, headers: NO_STORE },
        );
  }

  const reader = await prisma.user.findUnique({
    where: { id: made.userId },
    select: { id: true, email: true, name: true, yearlyGoal: true },
  });
  if (!reader) {
    return Response.json(
      { error: "unknown" },
      { status: 500, headers: NO_STORE },
    );
  }

  return Response.json(
    { token: issueMobileToken(reader.id), reader },
    { status: 201, headers: NO_STORE },
  );
}
