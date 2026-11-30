import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";

/**
 * The two things a reader does in a club that belong on a phone: answering
 * a challenge, and saying something.
 *
 * Here rather than in `src/actions/` because the phone cannot reach a
 * server action, and because the guards are the whole substance of both.
 * Each takes a `userId` it does not authenticate: the caller proves who is
 * asking, this decides what they may do.
 */

export type DuelAnswer =
  | { ok: true; status: "ACTIVE" | "DECLINED" }
  | { ok: false; reason: "notFound" | "notYours" | "alreadyAnswered" };

export async function answerDuel(args: {
  userId: string;
  duelId: string;
  accept: boolean;
}): Promise<DuelAnswer> {
  const duel = await prisma.readingDuel.findUnique({
    where: { id: args.duelId },
    select: { opponentId: true, status: true, clubId: true },
  });
  if (!duel) return { ok: false, reason: "notFound" };

  // Only the reader who was challenged may answer, and the answer is told
  // apart from "no such duel" on purpose: a challenge is not a secret from
  // the person who threw it, and saying "not yours" to someone holding a
  // real id tells them nothing they did not already know.
  if (duel.opponentId !== args.userId) return { ok: false, reason: "notYours" };
  if (duel.status !== "PENDING") return { ok: false, reason: "alreadyAnswered" };

  const status = args.accept ? "ACTIVE" : "DECLINED";
  await prisma.readingDuel.update({
    where: { id: args.duelId },
    data: { status, respondedAt: new Date() },
  });

  revalidatePath("/duels");
  revalidatePath(`/clubs/${duel.clubId}`);
  return { ok: true, status };
}

export type CommentResult =
  | { ok: true; commentId: string }
  | { ok: false; reason: "notMember" | "commentNotFound" };

export async function addClubComment(args: {
  userId: string;
  clubId: string;
  body: string;
  /** The comment being replied to, for a reply one level deep. */
  parentId?: string | null;
}): Promise<CommentResult> {
  const membership = await prisma.clubMembership.findUnique({
    where: { userId_clubId: { userId: args.userId, clubId: args.clubId } },
    select: { id: true },
  });
  if (!membership) return { ok: false, reason: "notMember" };

  const parentId = args.parentId || null;
  if (parentId) {
    const parent = await prisma.clubComment.findUnique({
      where: { id: parentId },
      select: { clubId: true, parentId: true },
    });
    // The parent must be in this club, and must itself be a top-level
    // comment: one level of replies, not a tree nobody can read on a phone.
    if (!parent || parent.clubId !== args.clubId || parent.parentId !== null) {
      return { ok: false, reason: "commentNotFound" };
    }
  }

  const comment = await prisma.clubComment.create({
    data: {
      clubId: args.clubId,
      authorId: args.userId,
      parentId,
      body: args.body,
    },
    select: { id: true },
  });

  revalidatePath(`/clubs/${args.clubId}`);
  return { ok: true, commentId: comment.id };
}
