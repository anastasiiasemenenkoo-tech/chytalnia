"use server";

import { revalidatePath } from "next/cache";

import { getDictionary } from "@/i18n";
import { firstMessage } from "@/i18n/validation";
import { addClubComment } from "@/lib/clubs";
import { prisma } from "@/lib/db";
import { requireCurrentUser } from "@/lib/session";
import { ClubCommentSchema, DeleteClubCommentSchema } from "@/lib/validators";
import type { ActionResult } from "@/actions/books";

export async function postClubComment(formData: FormData): Promise<ActionResult> {
  const user = await requireCurrentUser();
  const dict = await getDictionary();
  const parsed = ClubCommentSchema.safeParse({
    clubId: formData.get("clubId"),
    body: formData.get("body"),
    parentId: formData.get("parentId") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, error: firstMessage(parsed.error, dict, ["body"]) };
  }

  const result = await addClubComment({
    userId: user.id,
    clubId: parsed.data.clubId,
    body: parsed.data.body,
    parentId: parsed.data.parentId,
  });
  if (!result.ok) {
    return {
      ok: false,
      error: {
        notMember: dict.clubs.mustJoinToComment,
        commentNotFound: dict.clubs.commentNotFound,
      }[result.reason],
    };
  }
  return { ok: true };
}

export async function deleteClubComment(formData: FormData): Promise<ActionResult> {
  const user = await requireCurrentUser();
  const dict = await getDictionary();
  const parsed = DeleteClubCommentSchema.safeParse({
    clubId: formData.get("clubId"),
    commentId: formData.get("commentId"),
  });
  if (!parsed.success) return { ok: false, error: dict.clubs.invalid };

  const comment = await prisma.clubComment.findUnique({
    where: { id: parsed.data.commentId },
    select: { authorId: true, clubId: true, club: { select: { ownerId: true } } },
  });
  if (!comment || comment.clubId !== parsed.data.clubId) {
    return { ok: false, error: dict.clubs.commentNotFound };
  }
  if (comment.authorId !== user.id && comment.club.ownerId !== user.id) {
    return { ok: false, error: dict.clubs.commentDeleteDenied };
  }

  await prisma.clubComment.delete({ where: { id: parsed.data.commentId } });

  revalidatePath(`/clubs/${parsed.data.clubId}`);
  return { ok: true };
}
