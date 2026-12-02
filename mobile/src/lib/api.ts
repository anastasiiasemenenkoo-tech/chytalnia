import Constants from "expo-constants";

/**
 * The one place that knows where the server is.
 *
 * In the simulator `localhost` is the Mac the dev server runs on, so no port
 * forwarding and no LAN address are needed. On a real device it has to be
 * either the Mac's LAN address or the deployed app, which is what `apiUrl`
 * in `app.json` -> `extra` is for: set it there and this stops guessing.
 */
const PRODUCTION = "https://dashboard-course-tau.vercel.app";

/**
 * Only a non-empty string counts as a configured address.
 *
 * `??` is not enough here, and the way it failed is worth writing down.
 * `extra: { apiUrl: null }` in app.json does not reach the app as `null`:
 * Expo builds the manifest and hands it over as `{}`, an empty object. An
 * empty object is not nullish, so `?? fallback` kept it, and interpolating
 * it into a template string produced "[object Object]". Every request then
 * went to a *relative* URL, which React Native resolves against the
 * bundle's origin — so the app quietly asked Metro on :8081 for
 * `/api/mobile/auth/login` and showed the reader a 404 nothing could
 * explain. Checking the type is what makes a wrong config loud instead.
 */
const configured = Constants.expoConfig?.extra?.apiUrl;

export const API_BASE: string =
  typeof configured === "string" && configured.length > 0
    ? configured
    : __DEV__
      ? "http://localhost:3000"
      : PRODUCTION;

export type Shelf = "WANT_TO_READ" | "READING" | "READ" | "ABANDONED";

export const SHELVES: Shelf[] = ["READING", "WANT_TO_READ", "READ", "ABANDONED"];

/**
 * Shelf names, taken from the web app's own dictionary
 * (`src/i18n/dictionaries/uk.ts`, the `shelves` block) rather than invented
 * here. Two surfaces of one product calling the same shelf different names
 * is the kind of difference nobody reports and everybody notices.
 */
export const SHELF_LABELS: Record<Shelf, string> = {
  READING: "Читаю зараз",
  WANT_TO_READ: "Хочу прочитати",
  READ: "Прочитане",
  ABANDONED: "Недочитано",
};

export type Reader = {
  id: string;
  email: string;
  name: string | null;
  yearlyGoal: number | null;
};

export type ShelfBook = {
  id: string;
  shelf: Shelf;
  addedAt: string;
  finishedAt: string | null;
  pagesRead: number | null;
  totalPages: number | null;
  rating: number | null;
  book: {
    id: string;
    olid: string;
    title: string;
    author: string;
    coverUrl: string | null;
  };
};

/**
 * A failed call, carrying the server's own error key.
 *
 * The server answers with keys rather than sentences (`invalidCredentials`,
 * `tooManyAttempts`) precisely so the wording lives in the client — which
 * means the screens here own the Ukrainian, and the API stays free to be
 * called by something else later.
 */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly retryAfterMinutes?: number,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

async function call<T>(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<T> {
  const { token, ...rest } = init;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...rest,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...rest.headers,
      },
    });
  } catch {
    // No response at all: the phone is offline, or the dev server is not
    // running. Worth its own code, because "wrong password" and "cannot
    // reach the server" need very different advice on screen.
    throw new ApiError("network", 0);
  }

  const body = (await response.json().catch(() => null)) as
    | (Partial<T> & { error?: string; retryAfterMinutes?: number })
    | null;

  if (!response.ok) {
    throw new ApiError(
      body?.error ?? "unknown",
      response.status,
      body?.retryAfterMinutes,
    );
  }

  return body as T;
}

/**
 * One book with everything on the record — including `review` and `notes`,
 * which the shelf list does not carry. Only `/api/mobile/books/[id]`
 * returns this shape.
 */
export type BookDetail = ShelfBook & {
  progressUpdated: string | null;
  ratedAt: string | null;
  review: string | null;
  reviewUpdatedAt: string | null;
  notes: string | null;
  notesUpdatedAt: string | null;
};

export function login(email: string, password: string) {
  return call<{ token: string; reader: Reader }>("/api/mobile/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function fetchMe(token: string) {
  return call<{ reader: Reader; shelves: Partial<Record<Shelf, number>> }>(
    "/api/mobile/me",
    { token },
  );
}

export function fetchBooks(token: string, shelf?: Shelf) {
  const query = shelf ? `?shelf=${shelf}` : "";
  return call<{ books: ShelfBook[] }>(`/api/mobile/books${query}`, { token });
}

export function fetchBook(token: string, id: string) {
  return call<{ book: BookDetail }>(
    `/api/mobile/books/${encodeURIComponent(id)}`,
    { token },
  );
}

/**
 * Save where the reader has got to.
 *
 * Answers with the whole saved record, not an acknowledgement: reaching the
 * last page moves the book to the read shelf and stamps a finish date, and
 * the screen should show what the server decided rather than guess at it.
 * `promoted` says whether that move just happened, which is worth a word to
 * the reader.
 *
 * Fails with the server's own validation keys — `pagesReadRange`,
 * `totalPagesRange`, `pagesExceedTotal` — the same ones the web form is
 * checked against. The wording for them lives on the screen.
 */
export function updateProgress(
  token: string,
  id: string,
  pagesRead: number,
  totalPages: number,
) {
  return call<{ book: BookDetail; promoted: boolean }>(
    `/api/mobile/books/${encodeURIComponent(id)}/progress`,
    {
      token,
      method: "PATCH",
      body: JSON.stringify({ pagesRead, totalPages }),
    },
  );
}

/**
 * Save the reader's verdict: the stars, the review, or both.
 *
 * `rating` of `null` takes the stars away. Leaving `review` out leaves the
 * review alone — which is what tapping a star does, and why this is not two
 * arguments of the same kind. Sending an empty string deletes it.
 *
 * Fails with the server's own keys: `ratingInvalid`, `reviewTooLong`, and
 * `reviewNeedsRating` for a review written with no stars, which the web
 * refuses too.
 */
export function updateReview(
  token: string,
  id: string,
  rating: number | null,
  review?: string,
) {
  return call<{ book: BookDetail }>(
    `/api/mobile/books/${encodeURIComponent(id)}/review`,
    {
      token,
      method: "PATCH",
      body: JSON.stringify(
        review === undefined ? { rating } : { rating, review },
      ),
    },
  );
}

/**
 * Save the reader's private notes on a book.
 *
 * Simpler than the review: the notes box is the only writer, so what it
 * sends is what the notes become — text saves, "" deletes. Fails with
 * `notesTooLong` past four thousand characters, the web's own limit.
 */
export function updateNotes(token: string, id: string, notes: string) {
  return call<{ book: BookDetail }>(
    `/api/mobile/books/${encodeURIComponent(id)}/notes`,
    { token, method: "PATCH", body: JSON.stringify({ notes }) },
  );
}

/**
 * Move a book to another shelf.
 *
 * Reaching "Прочитане" stamps a finish date and settles any duel over the
 * book; leaving it takes the date away. Both are the server's doing, which
 * is why this answers with the whole saved record.
 */
export function updateShelf(token: string, id: string, shelf: Shelf) {
  return call<{ book: BookDetail }>(
    `/api/mobile/books/${encodeURIComponent(id)}/shelf`,
    { token, method: "PATCH", body: JSON.stringify({ shelf }) },
  );
}

/** A book as Open Library describes it, before it is on any shelf. */
export type SearchHit = {
  olid: string;
  title: string;
  author: string;
  coverUrl: string | null;
};

/**
 * Search the catalogue.
 *
 * `searchedAs` is the name the results were actually found under, when a
 * Cyrillic query found nothing and was retried in English. The screen says
 * so out loud rather than showing books under a title nobody asked for.
 *
 * Fails with `tooManySearches` when the reader has been at it too hard —
 * this endpoint is a proxy to somebody else's API, and it is rate limited.
 */
export function searchBooks(token: string, query: string) {
  return call<{ hits: SearchHit[]; searchedAs: string | null }>(
    `/api/mobile/search?q=${encodeURIComponent(query)}`,
    { token },
  );
}

/**
 * Put a book on a shelf.
 *
 * With an `olid` it is a catalogue book; without one the reader typed it in
 * and the server gives it an id of its own. A book already on a shelf moves
 * rather than doubling, and keeps the date it was finished on.
 */
export function addBook(
  token: string,
  book: {
    olid?: string;
    title: string;
    author: string;
    coverUrl?: string | null;
    shelf: Shelf;
  },
) {
  return call<{ book: BookDetail }>("/api/mobile/books", {
    token,
    method: "POST",
    body: JSON.stringify({ ...book, coverUrl: book.coverUrl ?? "" }),
  });
}

export type ClubBook = {
  id: string;
  title: string;
  author: string;
  coverUrl: string | null;
};

export type ClubSummary = {
  id: string;
  name: string;
  role: "OWNER" | "MEMBER";
  members: number;
  book: ClubBook | null;
};

export type ClubMember = {
  id: string;
  name: string | null;
  role: "OWNER" | "MEMBER";
  isOwner: boolean;
  isYou: boolean;
  progress: {
    shelf: Shelf;
    pagesRead: number | null;
    totalPages: number | null;
  } | null;
};

export type ClubComment = {
  id: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  author: { id: string; name: string | null };
  isYours: boolean;
};

export type ClubDetail = {
  id: string;
  name: string;
  description: string | null;
  book: ClubBook | null;
  members: ClubMember[];
  comments: ClubComment[];
};

export type DuelStatus =
  | "PENDING"
  | "ACTIVE"
  | "DECLINED"
  | "CANCELLED"
  | "FINISHED";

export type Duel = {
  id: string;
  status: DuelStatus;
  createdAt: string;
  wonAt: string | null;
  winnerId: string | null;
  challenger: { id: string; name: string | null };
  opponent: { id: string; name: string | null };
  club: { id: string; name: string };
  book: ClubBook;
  /** You are the one who was challenged, so answering is yours to do. */
  youAreOpponent: boolean;
  youWon: boolean;
};

/** The clubs this reader belongs to. Joining one is still web-only. */
export function fetchClubs(token: string) {
  return call<{ clubs: ClubSummary[] }>("/api/mobile/clubs", { token });
}

/** One club. A club the reader is not in answers 404, like one that is not there. */
export function fetchClub(token: string, id: string) {
  return call<{ club: ClubDetail }>(
    `/api/mobile/clubs/${encodeURIComponent(id)}`,
    { token },
  );
}

/** Say something in a club; answers with the club as it now reads. */
export function postComment(
  token: string,
  clubId: string,
  body: string,
  parentId?: string | null,
) {
  return call<{ club: ClubDetail }>(
    `/api/mobile/clubs/${encodeURIComponent(clubId)}/comments`,
    {
      token,
      method: "POST",
      body: JSON.stringify({ body, parentId: parentId ?? "" }),
    },
  );
}

export function fetchDuels(token: string) {
  return call<{ duels: Duel[] }>("/api/mobile/duels", { token });
}

/** Accept or decline a challenge; answers with every duel, freshly read. */
export function answerDuel(token: string, id: string, accept: boolean) {
  return call<{ status: "ACTIVE" | "DECLINED"; duels: Duel[] }>(
    `/api/mobile/duels/${encodeURIComponent(id)}/respond`,
    { token, method: "POST", body: JSON.stringify({ accept }) },
  );
}

/**
 * Make an account and be signed in, in one step.
 *
 * Fails with the web's own keys — `invalidEmail`, `passwordTooShort`,
 * `passwordsDontMatch`, `nameRequired` — plus `emailTaken` for an address
 * already here and `tooManySignups` when a place has made too many.
 */
export function signup(input: {
  email: string;
  name: string;
  password: string;
  passwordConfirm: string;
}) {
  return call<{ token: string; reader: Reader }>("/api/mobile/auth/signup", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/**
 * Ask for a letter with a way back in.
 *
 * Answers the same whether or not the address is registered: the app will
 * not tell a stranger which addresses have accounts here.
 */
export function requestPasswordReset(email: string) {
  return call<{ sent: boolean }>("/api/mobile/auth/reset", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

/**
 * Close this account for good.
 *
 * `confirm` must be the account's own address — the one safety catch on an
 * action with no undo. Fails with `mismatch` when it is not.
 *
 * After this the token is worthless; the caller is expected to drop its
 * session rather than wait to be told so by the next 401.
 */
export function deleteAccount(token: string, confirm: string) {
  return call<{ deleted: boolean }>("/api/mobile/account/delete", {
    token,
    method: "POST",
    body: JSON.stringify({ confirm }),
  });
}
