import { beforeEach, describe, expect, it, vi } from "vitest";

const duelFind = vi.fn();
const duelUpdate = vi.fn();
const membershipFind = vi.fn();
const commentFind = vi.fn();
const commentCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  prisma: {
    readingDuel: { findUnique: duelFind, update: duelUpdate },
    clubMembership: { findUnique: membershipFind },
    clubComment: { findUnique: commentFind, create: commentCreate },
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { addClubComment, answerDuel } = await import("@/lib/clubs");

describe("answerDuel", () => {
  const args = { userId: "me", duelId: "d1" } as const;

  beforeEach(() => {
    duelFind.mockReset().mockResolvedValue({
      opponentId: "me",
      status: "PENDING",
      clubId: "c1",
    });
    duelUpdate.mockReset().mockResolvedValue({});
  });

  it("accepts a challenge thrown at you", async () => {
    expect(await answerDuel({ ...args, accept: true })).toEqual({
      ok: true,
      status: "ACTIVE",
    });
    expect(duelUpdate.mock.calls[0][0].data.status).toBe("ACTIVE");
    expect(duelUpdate.mock.calls[0][0].data.respondedAt).toBeInstanceOf(Date);
  });

  it("declines one", async () => {
    expect(await answerDuel({ ...args, accept: false })).toEqual({
      ok: true,
      status: "DECLINED",
    });
    expect(duelUpdate.mock.calls[0][0].data.status).toBe("DECLINED");
  });

  it("will not let the challenger answer their own challenge", async () => {
    // Otherwise a duel is won by accepting it on the other reader's behalf.
    duelFind.mockResolvedValue({
      opponentId: "someone-else",
      status: "PENDING",
      clubId: "c1",
    });

    expect(await answerDuel({ ...args, accept: true })).toEqual({
      ok: false,
      reason: "notYours",
    });
    expect(duelUpdate).not.toHaveBeenCalled();
  });

  it("refuses a challenge that was already answered", async () => {
    for (const status of ["ACTIVE", "DECLINED", "FINISHED", "CANCELLED"]) {
      duelUpdate.mockClear();
      duelFind.mockResolvedValue({ opponentId: "me", status, clubId: "c1" });

      expect(await answerDuel({ ...args, accept: true })).toEqual({
        ok: false,
        reason: "alreadyAnswered",
      });
      // A finished duel re-accepted would go back to running, and its
      // winner would keep the win.
      expect(duelUpdate).not.toHaveBeenCalled();
    }
  });

  it("refuses a duel that does not exist", async () => {
    duelFind.mockResolvedValue(null);

    expect(await answerDuel({ ...args, accept: true })).toEqual({
      ok: false,
      reason: "notFound",
    });
  });
});

describe("addClubComment", () => {
  const args = { userId: "me", clubId: "c1", body: "Дочитала." } as const;

  beforeEach(() => {
    membershipFind.mockReset().mockResolvedValue({ id: "m1" });
    commentFind.mockReset();
    commentCreate.mockReset().mockResolvedValue({ id: "cm1" });
  });

  it("posts for a member", async () => {
    expect(await addClubComment(args)).toEqual({ ok: true, commentId: "cm1" });
    expect(commentCreate.mock.calls[0][0].data.parentId).toBeNull();
  });

  it("refuses somebody who is not in the club", async () => {
    // The club's discussion is for its members; this is the only thing
    // standing between it and anyone holding the club's id.
    membershipFind.mockResolvedValue(null);

    expect(await addClubComment(args)).toEqual({
      ok: false,
      reason: "notMember",
    });
    expect(commentCreate).not.toHaveBeenCalled();
  });

  it("replies to a comment of the same club", async () => {
    commentFind.mockResolvedValue({ clubId: "c1", parentId: null });

    expect(await addClubComment({ ...args, parentId: "cm0" })).toEqual({
      ok: true,
      commentId: "cm1",
    });
    expect(commentCreate.mock.calls[0][0].data.parentId).toBe("cm0");
  });

  it("will not reply across clubs", async () => {
    // A reply carries its parent's thread; answering into another club's
    // thread would put this reader's words in a room they are not in.
    commentFind.mockResolvedValue({ clubId: "another", parentId: null });

    expect(await addClubComment({ ...args, parentId: "cm0" })).toEqual({
      ok: false,
      reason: "commentNotFound",
    });
    expect(commentCreate).not.toHaveBeenCalled();
  });

  it("will not reply to a reply", async () => {
    // One level deep. A tree is unreadable on a phone and unanswerable in
    // a list.
    commentFind.mockResolvedValue({ clubId: "c1", parentId: "cm0" });

    expect(await addClubComment({ ...args, parentId: "cm1" })).toEqual({
      ok: false,
      reason: "commentNotFound",
    });
  });

  it("treats an empty parent as no parent", async () => {
    await addClubComment({ ...args, parentId: "" });

    expect(commentFind).not.toHaveBeenCalled();
    expect(commentCreate.mock.calls[0][0].data.parentId).toBeNull();
  });
});
