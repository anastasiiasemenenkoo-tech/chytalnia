import "server-only";

import { prisma } from "@/lib/db";

/**
 * What the phone is told about clubs and duels.
 *
 * Narrower than the web on purpose: these endpoints answer only about
 * clubs the reader is **in**. The web lets you look at a club before
 * joining, because that is how an invitation link works; a phone has no
 * such link to follow yet, so there is nothing to gain from a club page
 * that strangers can read, and something to lose.
 */

/** Every club this reader belongs to, newest membership first. */
export async function mobileClubs(userId: string) {
  const memberships = await prisma.clubMembership.findMany({
    where: { userId },
    orderBy: { joinedAt: "desc" },
    select: {
      role: true,
      club: {
        select: {
          id: true,
          name: true,
          currentlyReadingBook: {
            select: { id: true, title: true, author: true, coverUrl: true },
          },
          _count: { select: { memberships: true } },
        },
      },
    },
  });

  return memberships.map((m) => ({
    id: m.club.id,
    name: m.club.name,
    role: m.role,
    members: m.club._count.memberships,
    book: m.club.currentlyReadingBook,
  }));
}

/**
 * One club, or null when the reader is not in it.
 *
 * Note what the members carry: a name, and how far they are through the
 * club's book. Not their notes, not their review — the shape of this query
 * is the privacy policy, and `src/lib/private-columns.test.ts` is what
 * keeps it honest.
 */
export async function mobileClubDetail(userId: string, clubId: string) {
  const club = await prisma.bookClub.findFirst({
    where: { id: clubId, memberships: { some: { userId } } },
    select: {
      id: true,
      name: true,
      description: true,
      ownerId: true,
      currentlyReadingBookId: true,
      currentlyReadingBook: {
        select: { id: true, title: true, author: true, coverUrl: true },
      },
      memberships: {
        orderBy: { joinedAt: "asc" },
        select: {
          role: true,
          user: { select: { id: true, name: true } },
        },
      },
      comments: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          body: true,
          createdAt: true,
          parentId: true,
          author: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!club) return null;

  const memberIds = club.memberships.map((m) => m.user.id);

  // How far everyone has got in the club's book. Named columns, and not
  // one of them private: this is the only question a club gets to ask
  // about somebody else's shelf.
  const progress = club.currentlyReadingBookId
    ? await prisma.userBook.findMany({
        where: {
          bookId: club.currentlyReadingBookId,
          userId: { in: memberIds },
        },
        select: {
          userId: true,
          shelf: true,
          pagesRead: true,
          totalPages: true,
        },
      })
    : [];
  const byUser = new Map(
    // Keyed by the reader, and the key does not travel: the member's id is
    // already on the row above it.
    progress.map((p) => [
      p.userId,
      { shelf: p.shelf, pagesRead: p.pagesRead, totalPages: p.totalPages },
    ]),
  );

  return {
    id: club.id,
    name: club.name,
    description: club.description,
    book: club.currentlyReadingBook,
    members: club.memberships.map((m) => ({
      id: m.user.id,
      name: m.user.name,
      role: m.role,
      isOwner: m.user.id === club.ownerId,
      isYou: m.user.id === userId,
      progress: byUser.get(m.user.id) ?? null,
    })),
    comments: club.comments.map((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.createdAt,
      parentId: c.parentId,
      author: { id: c.author.id, name: c.author.name },
      isYours: c.author.id === userId,
    })),
  };
}

/**
 * Every duel this reader is on either side of.
 *
 * Sorted newest first and handed over whole; which pile each belongs in —
 * waiting on you, waiting on them, running, done — is the screen's
 * business, and it needs the status and both names to decide.
 */
export async function mobileDuels(userId: string) {
  const duels = await prisma.readingDuel.findMany({
    where: { OR: [{ challengerId: userId }, { opponentId: userId }] },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      createdAt: true,
      wonAt: true,
      winnerId: true,
      challenger: { select: { id: true, name: true } },
      opponent: { select: { id: true, name: true } },
      club: { select: { id: true, name: true } },
      book: { select: { id: true, title: true, author: true, coverUrl: true } },
    },
  });

  return duels.map((d) => ({
    ...d,
    /** Whose move it is, from this reader's side. */
    youAreOpponent: d.opponent.id === userId,
    youWon: d.winnerId === userId,
  }));
}
