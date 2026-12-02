import { beforeEach, describe, expect, it, vi } from "vitest";

const clubFind = vi.fn();
const clubUpdate = vi.fn();
const clubDelete = vi.fn();
const membershipFind = vi.fn();
const membershipUpdate = vi.fn();
const userDelete = vi.fn();

const tx = {
  bookClub: { findMany: clubFind, update: clubUpdate, delete: clubDelete },
  clubMembership: { findFirst: membershipFind, update: membershipUpdate },
  user: { delete: userDelete },
};

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  },
}));

const { deleteReader } = await import("@/lib/account");

const args = { userId: "me", email: "Anna@Chytalnia.local" };

describe("deleteReader", () => {
  beforeEach(() => {
    clubFind.mockReset().mockResolvedValue([]);
    clubUpdate.mockReset();
    clubDelete.mockReset();
    membershipFind.mockReset();
    membershipUpdate.mockReset();
    userDelete.mockReset().mockResolvedValue({});
  });

  it("refuses when the typed address does not match", async () => {
    // The only safety catch on an action with no undo.
    expect(
      await deleteReader({ ...args, confirm: "anna@chytalnia.loca" }),
    ).toEqual({ ok: false, reason: "mismatch" });
    expect(userDelete).not.toHaveBeenCalled();
  });

  it("refuses an empty confirmation", async () => {
    expect(await deleteReader({ ...args, confirm: "   " })).toEqual({
      ok: false,
      reason: "mismatch",
    });
    expect(userDelete).not.toHaveBeenCalled();
  });

  it("accepts the address in any case, with spaces around it", async () => {
    // "Anna@" and "anna@" are not a difference in intent.
    expect(
      await deleteReader({ ...args, confirm: "  ANNA@chytalnia.local " }),
    ).toEqual({ ok: true });
    expect(userDelete).toHaveBeenCalledWith({ where: { id: "me" } });
  });

  it("hands a club with other members to the oldest of them", async () => {
    // A club should not die because one person left it.
    clubFind.mockResolvedValue([{ id: "c1" }]);
    membershipFind.mockResolvedValue({ id: "m2", userId: "friend" });

    await deleteReader({ ...args, confirm: args.email });

    expect(clubUpdate).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { ownerId: "friend" },
    });
    expect(membershipUpdate).toHaveBeenCalledWith({
      where: { id: "m2" },
      data: { role: "OWNER" },
    });
    expect(clubDelete).not.toHaveBeenCalled();
    // The oldest member, not just any member.
    expect(membershipFind.mock.calls[0][0].orderBy).toEqual({
      joinedAt: "asc",
    });
  });

  it("deletes a club nobody else is in", async () => {
    clubFind.mockResolvedValue([{ id: "c1" }]);
    membershipFind.mockResolvedValue(null);

    await deleteReader({ ...args, confirm: args.email });

    expect(clubDelete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(clubUpdate).not.toHaveBeenCalled();
  });

  it("looks at every club before deleting the reader", async () => {
    // Postgres refuses to delete somebody who still owns a club, so a
    // second one left behind would fail the whole transaction.
    clubFind.mockResolvedValue([{ id: "c1" }, { id: "c2" }]);
    membershipFind.mockResolvedValue(null);

    await deleteReader({ ...args, confirm: args.email });

    expect(clubDelete).toHaveBeenCalledTimes(2);
    expect(userDelete).toHaveBeenCalled();
  });
});
