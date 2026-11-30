import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  addBook,
  ApiError,
  searchBooks,
  SHELF_LABELS,
  SHELVES,
  type SearchHit,
  type Shelf,
} from "@/lib/api";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

type Added = { title: string; shelf: Shelf };

export default function AddScreen() {
  const { state, signOut } = useSessionContext();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searchedAs, setSearchedAs] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState(false);

  const token = state.status === "signedIn" ? state.token : null;

  const search = useCallback(async () => {
    const q = query.trim();
    if (!token || !q || searching) return;
    setSearching(true);
    setError(null);
    setManual(false);
    try {
      const result = await searchBooks(token, q);
      setHits(result.hits);
      setSearchedAs(result.searchedAs);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await signOut();
        return;
      }
      setHits([]);
      setError(
        e instanceof ApiError && e.code === "tooManySearches"
          ? "Забагато пошуків поспіль. Спробуй за кілька хвилин."
          : e instanceof ApiError && e.code === "network"
            ? "Немає зв'язку з сервером."
            : "Пошук не вдався. Спробуй ще раз.",
      );
    } finally {
      setSearching(false);
    }
  }, [token, query, searching, signOut]);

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

      <View style={styles.searchRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Назва або автор"
          placeholderTextColor={C.placeholder}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={search}
          editable={!searching}
          style={styles.input}
        />
        <Pressable
          onPress={search}
          disabled={searching || !query.trim()}
          style={[
            styles.button,
            (searching || !query.trim()) && styles.buttonOff,
          ]}
        >
          {searching ? (
            <ActivityIndicator color={C.paper} size="small" />
          ) : (
            <Text style={styles.buttonText}>Шукати</Text>
          )}
        </Pressable>
      </View>

      {manual ? (
        <ManualForm
          token={state.token}
          onDone={() => {
            setManual(false);
            setHits(null);
            setQuery("");
          }}
          onCancel={() => setManual(false)}
        />
      ) : (
        <FlatList
          data={hits ?? []}
          keyExtractor={(hit) => hit.olid}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            searchedAs ? (
              // The web says this out loud too: a Cyrillic query that found
              // nothing was retried in English, and showing the results
              // without saying so is how a reader ends up doubting the app.
              <Text style={styles.note}>
                Українською нічого не знайшлося, тож шукали «{searchedAs}».
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                {error ??
                  (hits === null
                    ? "Знайди книжку за назвою або автором."
                    : "Нічого не знайшлося.")}
              </Text>
              {/* Offered before the first search too: a reader who already
                  knows the catalogue has never heard of their book should
                  not have to prove it by searching for it. */}
              {!error ? (
                <Pressable onPress={() => setManual(true)} hitSlop={8}>
                  <Text style={styles.action}>Додати вручну</Text>
                </Pressable>
              ) : null}
            </View>
          }
          ListFooterComponent={
            hits && hits.length > 0 ? (
              <Pressable
                onPress={() => setManual(true)}
                hitSlop={8}
                style={styles.footer}
              >
                <Text style={styles.action}>Немає в списку? Додати вручну</Text>
              </Pressable>
            ) : undefined
          }
          renderItem={({ item }) => (
            <HitRow hit={item} token={state.token} />
          )}
        />
      )}
    </SafeAreaView>
  );
}

/**
 * One result, with the shelves folded away until it is tapped.
 *
 * Four shelves beside every result would be a wall; a book is chosen first
 * and shelved second, which is also the order the question comes in.
 */
function HitRow({ hit, token }: { hit: SearchHit; token: string }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<Shelf | null>(null);
  const [added, setAdded] = useState<Added | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(shelf: Shelf) {
    if (saving) return;
    setSaving(shelf);
    setError(null);
    try {
      await addBook(token, {
        olid: hit.olid,
        title: hit.title,
        author: hit.author,
        coverUrl: hit.coverUrl,
        shelf,
      });
      setAdded({ title: hit.title, shelf });
      setOpen(false);
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "network"
          ? "Немає зв'язку з сервером."
          : "Не вдалося додати книжку.",
      );
    } finally {
      setSaving(null);
    }
  }

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        style={styles.rowTop}
        disabled={saving !== null}
      >
        {hit.coverUrl ? (
          <Image
            source={{ uri: hit.coverUrl }}
            style={styles.cover}
            alt={hit.title}
          />
        ) : (
          <View style={[styles.cover, styles.coverBlank]}>
            <Text style={styles.coverLetter}>
              {hit.title.slice(0, 1).toUpperCase()}
            </Text>
          </View>
        )}
        <View style={styles.rowBody}>
          <Text style={styles.title} numberOfLines={2}>
            {hit.title}
          </Text>
          <Text style={styles.author} numberOfLines={1}>
            {hit.author}
          </Text>
          {added ? (
            <Text style={styles.addedNote}>
              Додано на «{SHELF_LABELS[added.shelf]}»
            </Text>
          ) : null}
        </View>
      </Pressable>

      {open ? (
        <View style={styles.shelves}>
          {SHELVES.map((shelf) => (
            <Pressable
              key={shelf}
              onPress={() => add(shelf)}
              disabled={saving !== null}
              style={[styles.pill, saving === shelf && styles.busy]}
            >
              <Text style={styles.pillText}>{SHELF_LABELS[shelf]}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/** For the books the catalogue has never heard of. */
function ManualForm({
  token,
  onDone,
  onCancel,
}: {
  token: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [shelf, setShelf] = useState<Shelf>("WANT_TO_READ");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Added | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await addBook(token, { title, author, shelf });
      setAdded({ title, shelf });
      setTitle("");
      setAuthor("");
    } catch (e) {
      setError(
        (e instanceof ApiError ? MANUAL_MESSAGES[e.code] : null) ??
          "Не вдалося додати книжку.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={styles.form}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={styles.formTitle}>Додати вручну</Text>
      <Text style={styles.note}>
        Для книжок, яких немає в каталозі.
      </Text>

      <Text style={styles.label}>Назва</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        editable={!saving}
        maxLength={300}
        style={styles.input}
      />

      <Text style={styles.label}>Автор</Text>
      <TextInput
        value={author}
        onChangeText={setAuthor}
        editable={!saving}
        maxLength={300}
        style={styles.input}
      />

      <Text style={styles.label}>Полиця</Text>
      <View style={styles.shelves}>
        {SHELVES.map((option) => {
          const current = option === shelf;
          return (
            <Pressable
              key={option}
              onPress={() => setShelf(option)}
              disabled={saving}
              style={[styles.pill, current && styles.pillOn]}
            >
              <Text style={[styles.pillText, current && styles.pillTextOn]}>
                {SHELF_LABELS[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {added ? (
        <Text style={styles.addedNote}>
          «{added.title}» — на полиці «{SHELF_LABELS[added.shelf]}».
        </Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.formButtons}>
        <Pressable
          onPress={save}
          disabled={saving || !title.trim() || !author.trim()}
          style={[
            styles.button,
            (saving || !title.trim() || !author.trim()) && styles.buttonOff,
          ]}
        >
          {saving ? (
            <ActivityIndicator color={C.paper} size="small" />
          ) : (
            <Text style={styles.buttonText}>Додати</Text>
          )}
        </Pressable>
        <Pressable onPress={added ? onDone : onCancel} hitSlop={8}>
          <Text style={styles.cancel}>{added ? "Готово" : "Скасувати"}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

/** The server's own keys, in the web's own words. */
const MANUAL_MESSAGES: Record<string, string> = {
  titleRequired: "Без назви книжку не знайти. Напиши її.",
  titleTooLong: "Назва задовга — до 300 символів.",
  authorRequired: "А хто це написав? Без автора не обійтися.",
  authorTooLong: "Ім’я автора задовге — до 300 символів.",
  shelfInvalid: "Такої полиці немає. Обери одну зі списку.",
  network: "Немає зв'язку з сервером.",
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  back: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  backText: { fontSize: 16, color: C.green, fontWeight: "600" },
  searchRow: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    backgroundColor: C.paper,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: C.ink,
  },
  button: {
    backgroundColor: C.green,
    borderRadius: 10,
    paddingHorizontal: 18,
    justifyContent: "center",
    alignItems: "center",
    minWidth: 96,
  },
  buttonOff: { opacity: 0.5 },
  buttonText: { color: C.paper, fontSize: 15, fontWeight: "600" },
  cancel: { fontSize: 15, color: C.muted },
  list: { paddingHorizontal: 20, paddingBottom: 32, gap: 18 },
  note: { fontSize: 13, color: C.hint, lineHeight: 18 },
  empty: { alignItems: "center", gap: 12, marginTop: 48 },
  emptyText: {
    textAlign: "center",
    color: C.muted,
    fontSize: 15,
    paddingHorizontal: 24,
  },
  footer: { paddingTop: 8, alignItems: "center" },
  action: { fontSize: 15, color: C.green, fontWeight: "600" },
  row: { gap: 10 },
  rowTop: { flexDirection: "row", gap: 14 },
  cover: { width: 56, height: 84, borderRadius: 6, backgroundColor: C.cover },
  coverBlank: { alignItems: "center", justifyContent: "center" },
  coverLetter: { fontSize: 24, color: C.placeholder, fontWeight: "700" },
  rowBody: { flex: 1, gap: 3 },
  title: { fontSize: 16, fontWeight: "600", color: C.ink },
  author: { fontSize: 14, color: C.muted },
  addedNote: { fontSize: 13, color: C.green, marginTop: 2 },
  shelves: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    backgroundColor: C.pill,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  pillOn: { backgroundColor: C.green },
  pillText: { fontSize: 14, color: C.pillText, fontWeight: "500" },
  pillTextOn: { color: C.paper },
  busy: { opacity: 0.6 },
  error: { color: C.error, fontSize: 14 },
  form: { paddingHorizontal: 20, paddingBottom: 40, gap: 8 },
  formTitle: { fontSize: 20, fontWeight: "700", color: C.ink },
  label: { fontSize: 12, color: C.muted, fontWeight: "600", marginTop: 8 },
  formButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginTop: 16,
  },
});
