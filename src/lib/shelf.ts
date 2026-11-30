import type { ShelfValue } from "@/lib/validators";

/**
 * The finish date a book should carry once it sits on a given shelf.
 *
 * One rule, two callers that both got it wrong once: shelving a book you
 * had already read — from a club, from a second trip through search, or by
 * picking "Прочитане" again — must not stamp today over the year you
 * actually read it in. The year in review and the yearly goal are both
 * built from this column, and it is the one thing here that cannot be
 * recovered once overwritten.
 *
 * Off the read shelf the date goes, and that is deliberate rather than
 * careless: a reader moving a book back to "Читаю зараз" is saying it is
 * not finished. (An automatic move never does this — correcting a page
 * count downwards leaves a finished book finished. Only an explicit choice
 * takes the date away.)
 */
export function finishedAtForShelf(args: {
  shelf: ShelfValue;
  /** What the row carries now, if anything. */
  finishedAt: Date | null;
  now: Date;
}): Date | null {
  if (args.shelf !== "READ") return null;
  return args.finishedAt ?? args.now;
}
