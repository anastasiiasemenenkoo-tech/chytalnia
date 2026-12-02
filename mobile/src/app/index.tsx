import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Redirect, router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { StaleNote } from "@/components/stale-note";
import {
  fetchBooks,
  SHELF_LABELS,
  SHELVES,
  type Shelf,
  type ShelfBook,
} from "@/lib/api";
import { applyToList, usePendingRows, useQueue } from "@/lib/queue";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";
import { useCached } from "@/lib/use-cached";

export default function ShelvesScreen() {
  const { state } = useSessionContext();
  const [shelf, setShelf] = useState<Shelf>("READING");
  const [refreshing, setRefreshing] = useState(false);

  const fetcher = useCallback(
    async (token: string) => (await fetchBooks(token, shelf)).books,
    [shelf],
  );

  const { data: books, stale, error, reload } = useCached<ShelfBook[]>(
    `books:${shelf}`,
    fetcher,
    "Не вдалося завантажити полицю.",
  );

  const { pending, sync } = useQueue();

  // What the server last said, with everything still waiting to be sent
  // laid over it — a page count ticked off in a tunnel belongs in the list
  // it was ticked off from, and a book moved off this shelf should stop
  // being on it.
  const fetched = books ?? [];
  const extras = usePendingRows(
    shelf,
    fetched.map((row) => row.id),
  );
  const shown = [...extras, ...applyToList(shelf, fetched, pending)];

  // Reloaded on focus, not only on mount. Progress saved on the book screen
  // changes the numbers on this one, and coming back to a page count that is
  // quietly out of date is the kind of wrong that makes an app feel broken.
  //
  // And the queue goes out first: coming back to this screen is the
  // cheapest hint the app has that the phone might be on the network
  // again, and anything waiting should land before the list is read.
  useFocusEffect(
    useCallback(() => {
      void sync().then(reload);
    }, [sync, reload]),
  );

  // Hooks first, redirects after — a `<Redirect>` returned above `useEffect`
  // would change the number of hooks between renders and crash the screen.
  if (state.status === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (state.status === "signedOut") return <Redirect href="/login" />;

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hello}>
            {state.reader.name ?? state.reader.email}
          </Text>
          <Text style={styles.title}>Читальня</Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable onPress={() => router.push("/add")} hitSlop={10}>
            <Text style={styles.add}>+ Додати</Text>
          </Pressable>
          {/* Signing out moved onto the account screen, where closing the
              account for good lives as well — somewhere a reader can
              find it, which is also where a reviewer looks for it. */}
          <Pressable onPress={() => router.push("/account")} hitSlop={10}>
            <Text style={styles.signOut}>Акаунт</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.elsewhere}>
        <Pressable onPress={() => router.push("/clubs")} hitSlop={10}>
          <Text style={styles.elsewhereLink}>Клуби</Text>
        </Pressable>
        <Pressable onPress={() => router.push("/duels")} hitSlop={10}>
          <Text style={styles.elsewhereLink}>Дуелі</Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabs}
      >
        {SHELVES.map((option) => {
          const active = option === shelf;
          return (
            <Pressable
              key={option}
              // No clearing here any more: changing the key is enough, and
              // the hook puts up whatever it has cached for that shelf
              // before the request goes out.
              onPress={() => setShelf(option)}
              style={[styles.tab, active && styles.tabActive]}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {SHELF_LABELS[option]}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {pending.length > 0 ? (
        <Text style={styles.waiting}>
          {pending.length === 1
            ? "Одна зміна чекає на зв'язок"
            : `${pending.length} змін чекають на зв'язок`}
        </Text>
      ) : null}
      {stale ? <StaleNote at={stale} /> : null}

      {/* The spinner is for waiting, not for failing. A shelf never opened
          while online has nothing cached, and without `!error` here it span
          forever on a train instead of saying so — and hid the row that was
          waiting to be sent. */}
      {books === null && !error ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refresh} />
          }
          ListEmptyComponent={
            <Text style={styles.empty}>
              {error ?? "Тут поки порожньо."}
            </Text>
          }
          renderItem={({ item }) => <BookRow item={item} />}
        />
      )}
    </SafeAreaView>
  );
}

function BookRow({ item }: { item: ShelfBook }) {
  const { pagesRead, totalPages } = item;
  const share =
    pagesRead && totalPages && totalPages > 0
      ? Math.min(1, pagesRead / totalPages)
      : null;

  return (
    <Pressable
      style={styles.row}
      // Typed routes are on, so the route literal is checked against the
      // files in src/app — a renamed screen breaks the build, not the app.
      onPress={() =>
        router.push({ pathname: "/book/[id]", params: { id: item.id } })
      }
    >
      {item.book.coverUrl ? (
        <Image
          source={{ uri: item.book.coverUrl }}
          style={styles.cover}
          alt={item.book.title}
        />
      ) : (
        // No cover: the spine stands in, so the row keeps its rhythm instead
        // of collapsing to text width.
        <View style={[styles.cover, styles.coverBlank]}>
          <Text style={styles.coverLetter}>
            {item.book.title.slice(0, 1).toUpperCase()}
          </Text>
        </View>
      )}

      <View style={styles.rowBody}>
        <Text style={styles.bookTitle} numberOfLines={2}>
          {item.book.title}
        </Text>
        <Text style={styles.bookAuthor} numberOfLines={1}>
          {item.book.author}
        </Text>

        {item.rating ? (
          <Text style={styles.rating}>
            {"★".repeat(item.rating)}
            <Text style={styles.ratingOff}>
              {"★".repeat(Math.max(0, 5 - item.rating))}
            </Text>
          </Text>
        ) : null}

        {share !== null ? (
          <View style={styles.progressRow}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${share * 100}%` }]} />
            </View>
            <Text style={styles.progressText}>
              {pagesRead}/{totalPages}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 12,
  },
  hello: { fontSize: 13, color: C.muted },
  title: { fontSize: 28, fontWeight: "700", color: C.ink },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 16 },
  elsewhere: {
    flexDirection: "row",
    gap: 20,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  elsewhereLink: { fontSize: 15, color: C.green, fontWeight: "600" },
  waiting: {
    fontSize: 12,
    color: C.green,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  add: { fontSize: 15, color: C.green, fontWeight: "600" },
  signOut: { fontSize: 15, color: C.muted },
  // A horizontal ScrollView inside a flex column grows to fill the column
  // unless told not to: the row of shelf pills stretched to half the screen
  // because nothing capped it. `flexGrow: 0` makes it as tall as its content,
  // and `alignItems` keeps each pill its own height rather than the row's.
  tabsScroll: { flexGrow: 0, flexShrink: 0 },
  tabs: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    gap: 8,
    alignItems: "center",
  },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: C.pill,
  },
  tabActive: { backgroundColor: C.green },
  tabText: { fontSize: 14, color: C.pillText, fontWeight: "500" },
  tabTextActive: { color: C.paper },
  list: { paddingHorizontal: 20, paddingBottom: 32, gap: 16 },
  empty: {
    textAlign: "center",
    color: C.muted,
    fontSize: 15,
    marginTop: 48,
  },
  row: { flexDirection: "row", gap: 14 },
  cover: {
    width: 56,
    height: 84,
    borderRadius: 6,
    backgroundColor: C.cover,
  },
  coverBlank: { alignItems: "center", justifyContent: "center" },
  coverLetter: { fontSize: 24, color: C.placeholder, fontWeight: "700" },
  rowBody: { flex: 1, gap: 3 },
  bookTitle: { fontSize: 16, fontWeight: "600", color: C.ink },
  bookAuthor: { fontSize: 14, color: C.muted },
  rating: { fontSize: 13, color: C.star, marginTop: 2 },
  ratingOff: { color: C.starOff },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  track: {
    flex: 1,
    height: 5,
    borderRadius: 999,
    backgroundColor: C.track,
    overflow: "hidden",
  },
  fill: { height: 5, borderRadius: 999, backgroundColor: C.green },
  progressText: { fontSize: 12, color: C.muted, fontVariant: ["tabular-nums"] },
});
