import "server-only";

import { prisma } from "@/lib/db";

/**
 * Closing an account for good.
 *
 * Here rather than in `src/actions/account.ts` because the phone cannot
 * reach a server action, and because Apple requires an app that lets you
 * make an account to let you destroy it from inside the app. Two doors to
 * the same irreversible thing is exactly the sort of pair that drifts, and
 * the part that would drift is the careful bit below.
 *
 * Neither caller signs anybody out: the web hands off to Auth.js, the
 * phone drops its own token. That is the only difference between them.
 */
export type DeleteOutcome = { ok: true } | { ok: false; reason: "mismatch" };

export async function deleteReader(args: {
  userId: string;
  /** The account's own address, to check the typed confirmation against. */
  email: string;
  /** What the reader typed to say they mean it. */
  confirm: string;
}): Promise<DeleteOutcome> {
  // Typing your own address is the whole safety catch on an action with no
  // undo. Compared loosely on case and spacing, because the difference
  // between "Anna@..." and "anna@..." is not a difference in intent.
  if (args.confirm.trim().toLowerCase() !== args.email.toLowerCase()) {
    return { ok: false, reason: "mismatch" };
  }

  await prisma.$transaction(async (tx) => {
    // `BookClub.owner` is a required relation with no `onDelete`, so
    // Postgres refuses to delete a reader who still owns one. A club with
    // other people in it should not die because one of them left, so it
    // changes hands — to whoever has been a member longest. Only an empty
    // one goes with its owner.
    const owned = await tx.bookClub.findMany({
      where: { ownerId: args.userId },
      select: { id: true },
    });

    for (const club of owned) {
      const heir = await tx.clubMembership.findFirst({
        where: { clubId: club.id, userId: { not: args.userId } },
        orderBy: { joinedAt: "asc" },
        select: { id: true, userId: true },
      });

      if (heir) {
        await tx.bookClub.update({
          where: { id: club.id },
          data: { ownerId: heir.userId },
        });
        await tx.clubMembership.update({
          where: { id: heir.id },
          data: { role: "OWNER" },
        });
      } else {
        await tx.bookClub.delete({ where: { id: club.id } });
      }
    }

    // Everything else hanging off the reader cascades: shelves, ratings,
    // reviews, private notes, memberships, comments, duels, follows,
    // password reset tokens.
    await tx.user.delete({ where: { id: args.userId } });
  });

  return { ok: true };
}
