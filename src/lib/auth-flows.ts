import "server-only";

import bcrypt from "bcryptjs";

import { getDictionary } from "@/i18n";
import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/mailer";
import { consume, limits } from "@/lib/rate-limit";
import { createToken, TOKEN_TTL_MS } from "@/lib/tokens";

/**
 * Making an account, and asking for a way back into one.
 *
 * Here rather than in `src/actions/auth.ts` because the phone cannot reach
 * a server action, and because what matters in both is not the happy path
 * but the guards around it: the rate limit that keeps an open form from
 * filling a database, the race between two people claiming one address,
 * and the rule that a reset request must answer the same whether or not
 * the address is registered.
 *
 * Neither of these signs anyone in. The web hands off to Auth.js and the
 * phone mints a bearer token, and those are different enough that each
 * caller does its own.
 */

/** Postgres' "that unique column already has that value". */
function isTaken(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

export type SignupOutcome =
  | { ok: true; userId: string }
  | { ok: false; reason: "emailTaken" }
  | { ok: false; reason: "tooManySignups"; retryAfterMinutes: number };

export async function createReader(args: {
  email: string;
  name: string;
  password: string;
  /** The caller's address, for the limit that counts sign-ups per place. */
  address: string;
}): Promise<SignupOutcome> {
  // Counted before the row is written: an open sign-up form is how a
  // database fills with accounts nobody asked for.
  const gate = await consume(limits.signUp(args.address));
  if (!gate.ok) {
    return {
      ok: false,
      reason: "tooManySignups",
      retryAfterMinutes: gate.retryAfterMinutes,
    };
  }

  const existing = await prisma.user.findUnique({
    where: { email: args.email },
    select: { id: true },
  });
  if (existing) return { ok: false, reason: "emailTaken" };

  const hashedPassword = await bcrypt.hash(args.password, 10);
  try {
    const user = await prisma.user.create({
      data: { email: args.email, name: args.name, hashedPassword },
      select: { id: true },
    });
    return { ok: true, userId: user.id };
  } catch (error) {
    // The check above is a different statement from this one: two people
    // claiming the same address in the same second both pass it, and the
    // loser used to get a crash page instead of "that address is taken".
    if (isTaken(error)) return { ok: false, reason: "emailTaken" };
    throw error;
  }
}

export type ResetOutcome =
  | { ok: true }
  | { ok: false; reason: "tooManyResets"; retryAfterMinutes: number };

/**
 * Send someone a way back into their account.
 *
 * Answers `ok` whether or not the address is registered. Saying "no such
 * reader" would turn this form into a way of asking the app which of a
 * list of addresses have accounts here, which is nobody's business but
 * the owner's.
 *
 * The letter carries a web link. A phone asking for it is still a phone
 * asking for a letter; where that letter is opened is the reader's affair.
 */
export async function requestPasswordReset(args: {
  email: string;
  address: string;
}): Promise<ResetOutcome> {
  // Every one of these sends a letter, so the ceiling is also this app's
  // email quota — and the form is otherwise a way to have it send mail to
  // somebody else's address, over and over, at this app's expense.
  const gate = await consume(limits.passwordReset(args.email, args.address));
  if (!gate.ok) {
    return {
      ok: false,
      reason: "tooManyResets",
      retryAfterMinutes: gate.retryAfterMinutes,
    };
  }

  const user = await prisma.user.findUnique({
    where: { email: args.email },
    select: { id: true, email: true },
  });

  if (user) {
    const token = createToken();
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: token.hash,
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
      },
    });

    const dict = await getDictionary();
    const resetUrl = `${appUrl()}/reset-password?token=${token.raw}`;

    try {
      await sendEmail({
        to: user.email,
        subject: dict.auth.resetEmailSubject,
        html: `<p>${dict.auth.resetEmailHeading}</p><p><a href="${resetUrl}">${dict.auth.resetEmailCta}</a></p><p style="color:#888;font-size:12px">${dict.auth.resetEmailIgnore}</p>`,
      });
    } catch (err) {
      // Delivery is not configured everywhere yet. The token is in the
      // database either way, so a missing letter must not fail the
      // request — and in development the link is worth printing.
      console.error("Failed to send password reset email:", err);
      if (process.env.NODE_ENV !== "production") {
        console.log(`[dev] Password reset link: ${resetUrl}`);
      }
    }
  }

  return { ok: true };
}
