import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  NotesEditor,
  ProgressEditor,
  RatingStars,
  ReviewEditor,
} from "@/components/book-edit";
import { ApiError, fetchBook, SHELF_LABELS, type BookDetail } from "@/lib/api";
import { formatDate, percentRead } from "@/lib/format";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

export default function BookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, signOut } = useSessionContext();
  const [book, setBook] = useState<BookDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const token = state.status === "signedIn" ? state.token : null;

  const load = useCallback(async () => {
    if (!token || !id) return;
    try {
      const { book } = await fetchBook(token, id);
      setBook(book);
      // Cleared here and not before the request: setting state in the body
      // of an effect runs a second render for nothing, and a retry that
      // succeeds is the only thing that should clear the message anyway.
      setError(null);
    } catch (e) {
      // A 401 here is the token itself going bad — thirty days gone by, or
      // an account that no longer exists. The launch check in `useSession`
      // only runs at launch, so without this the reader sits in front of a
      // screen that will never load and a "Вийти" button they have no
      // reason to press. Still only a 401: being unreachable is not being
      // unauthorised.
      if (e instanceof ApiError && e.status === 401) {
        await signOut();
        return;
      }
      setError(
        e instanceof ApiError && e.code === "notFound"
          ? "Такої книжки на твоїх полицях немає."
          : e instanceof ApiError && e.code === "network"
            ? "Немає зв'язку з сервером."
            : "Не вдалося завантажити книжку.",
      );
    }
  }, [token, id, signOut]);

  useEffect(() => {
    // `react-hooks/set-state-in-effect` follows the call into `load` and
    // sees the setState calls, but every one of them is on the far side of
    // an `await` — a response, not a render. The rule is about state set
    // while the effect body is still running, and nothing here does that.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Hooks above, redirects below — returning a <Redirect> before the effects
  // would change the hook count between renders.
  if (state.status === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (state.status === "signedOut") return <Redirect href="/login" />;

  return (
    <SafeAreaView style={styles.screen}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <Text style={styles.backText}>‹ Полиці</Text>
      </Pressable>

      {error ? (
        <View style={styles.center}>
          <Text style={styles.loadError}>{error}</Text>
        </View>
      ) : !book ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : (
        <Detail book={book} token={state.token} onSaved={setBook} />
      )}
    </SafeAreaView>
  );
}

function Detail({
  book,
  token,
  onSaved,
}: {
  book: BookDetail;
  token: string;
  onSaved: (book: BookDetail) => void;
}) {
  const [promoted, setPromoted] = useState(false);

  const pct = percentRead(book.pagesRead, book.totalPages);
  const added = formatDate(book.addedAt);
  const finished = formatDate(book.finishedAt);

  // Only a book being read can have its progress set, and only a book the
  // reader has actually opened can be rated. Both rules are the web's
  // (`book-card.tsx`), kept rather than reinvented: two surfaces offering
  // different edits on the same book is worse than one offering fewer.
  const trackable = book.shelf === "READING";
  const ratable = book.shelf !== "WANT_TO_READ";

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      // Without this, the first tap on "Зберегти" only dismisses the
      // keyboard and the second one saves.
      keyboardShouldPersistTaps="handled"
      // Lifts the content above the keyboard, so the review box is not
      // written blind.
      automaticallyAdjustKeyboardInsets
    >
      <View style={styles.head}>
        {book.book.coverUrl ? (
          <Image
            source={{ uri: book.book.coverUrl }}
            style={styles.cover}
            alt={book.book.title}
          />
        ) : (
          <View style={[styles.cover, styles.coverBlank]}>
            <Text style={styles.coverLetter}>
              {book.book.title.slice(0, 1).toUpperCase()}
            </Text>
          </View>
        )}

        <View style={styles.headText}>
          <Text style={styles.title}>{book.book.title}</Text>
          <Text style={styles.author}>{book.book.author}</Text>
          <View style={styles.shelfPill}>
            <Text style={styles.shelfPillText}>{SHELF_LABELS[book.shelf]}</Text>
          </View>
        </View>
      </View>

      {trackable || pct !== null ? (
        <Section title="Прогрес читання">
          {pct !== null ? (
            <>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${pct}%` }]} />
              </View>
              <Text style={styles.meta}>
                {book.pagesRead} / {book.totalPages} стор. · {pct}%
              </Text>
            </>
          ) : null}
          {trackable ? (
            <ProgressEditor
              book={book}
              token={token}
              onSaved={(saved, justPromoted) => {
                onSaved(saved);
                setPromoted(justPromoted);
              }}
            />
          ) : null}
          {/* Lives here rather than in the editor: finishing the book takes
              it off the "Читаю зараз" shelf, which unmounts the editor
              along with anything it was trying to say. */}
          {promoted ? (
            <Text style={styles.promoted}>
              Книжку перенесено на полицю «Прочитане».
            </Text>
          ) : null}
        </Section>
      ) : null}

      {ratable || book.rating ? (
        <Section title="Оцінка">
          {ratable ? (
            <RatingStars book={book} token={token} onSaved={onSaved} />
          ) : (
            <Text style={styles.stars}>
              {"★".repeat(book.rating ?? 0)}
              <Text style={styles.starsOff}>
                {"★".repeat(Math.max(0, 5 - (book.rating ?? 0)))}
              </Text>
            </Text>
          )}
        </Section>
      ) : null}

      {ratable || book.review ? (
        <Section title="Відгук">
          {book.review ? (
            <Text style={styles.prose}>{book.review}</Text>
          ) : null}
          {ratable ? (
            <ReviewEditor book={book} token={token} onSaved={onSaved} />
          ) : null}
        </Section>
      ) : null}

      {/* On every shelf, unlike the rest: a book you have not started is
          exactly the sort of thing to leave yourself a note about, and the
          web's notes dialog has no shelf condition either. */}
      <Section title="Нотатки" badge="Приватне">
        {book.notes ? (
          <Text style={styles.prose}>{book.notes}</Text>
        ) : null}
        <NotesEditor book={book} token={token} onSaved={onSaved} />
      </Section>

      <View style={styles.dates}>
        {added ? <Text style={styles.meta}>Додано {added}</Text> : null}
        {finished ? (
          <Text style={styles.meta}>Прочитано {finished}</Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Section({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  loadError: { color: C.error, fontSize: 15, textAlign: "center" },
  back: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  backText: { fontSize: 16, color: C.green, fontWeight: "600" },
  body: { paddingHorizontal: 20, paddingBottom: 40, gap: 24 },
  head: { flexDirection: "row", gap: 16 },
  cover: { width: 96, height: 144, borderRadius: 8, backgroundColor: C.cover },
  coverBlank: { alignItems: "center", justifyContent: "center" },
  coverLetter: { fontSize: 40, color: C.placeholder, fontWeight: "700" },
  headText: { flex: 1, gap: 6 },
  title: { fontSize: 22, fontWeight: "700", color: C.ink, lineHeight: 28 },
  author: { fontSize: 15, color: C.muted },
  shelfPill: {
    alignSelf: "flex-start",
    backgroundColor: C.pill,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginTop: 2,
  },
  shelfPillText: { fontSize: 13, color: C.pillText, fontWeight: "500" },
  section: { gap: 8 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: C.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  badge: {
    backgroundColor: C.badge,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 11, color: C.muted, fontWeight: "600" },
  track: {
    height: 6,
    borderRadius: 999,
    backgroundColor: C.track,
    overflow: "hidden",
  },
  fill: { height: 6, borderRadius: 999, backgroundColor: C.green },
  meta: { fontSize: 13, color: C.muted, fontVariant: ["tabular-nums"] },
  promoted: { fontSize: 13, color: C.green },
  stars: { fontSize: 20, color: C.star },
  starsOff: { color: C.starOff },
  prose: { fontSize: 15, lineHeight: 23, color: C.ink },
  dates: { gap: 4, paddingTop: 4 },
});
