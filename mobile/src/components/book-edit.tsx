import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  ApiError,
  SHELF_LABELS,
  SHELVES,
  type BookDetail,
  type Shelf,
} from "@/lib/api";
import { saveEdit, type Edit } from "@/lib/queue";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

/**
 * The three things a reader can change about a book from the phone.
 *
 * They live here rather than on the screen because the screen's job is the
 * layout — cover, sections, dates — and these three each carry a draft, a
 * request and an error of their own. Every one of them hands the saved
 * record back up through `onSaved`: the server decides what the row now
 * says, including the parts it changed on its own, and the screen shows
 * that rather than its own guess.
 */
export type Saved = (book: BookDetail) => void;

/**
 * Every editor saves through here.
 *
 * The queue is the only path, with a signal or without one, so the
 * offline route is the one exercised every day rather than the one
 * nobody tries until a tunnel.
 */
function useSave() {
  const { state } = useSessionContext();
  const reader = state.status === "signedIn" ? state.reader.id : null;
  const token = state.status === "signedIn" ? state.token : null;

  return async (book: BookDetail, edit: Edit) => {
    if (!reader || !token) throw new ApiError("unauthorized", 401);
    return saveEdit(reader, token, book, edit);
  };
}

/**
 * The wording for the server's error keys.
 *
 * The API answers with keys rather than sentences so the Ukrainian lives in
 * the client. These are the same sentences the web shows
 * (`src/i18n/dictionaries/uk.ts`): one rule, told the same way on both.
 */
const MESSAGES: Record<string, string> = {
  pagesReadRange: "Сторінки — це ціле число від 0 до 100 000.",
  totalPagesRange: "Усього сторінок — ціле число від 1 до 100 000.",
  pagesExceedTotal: "Прочитано більше, ніж є в книжці. Приємно, але перевір числа.",
  ratingInvalid: "Оцінка — від однієї зірки до п’яти.",
  reviewTooLong: "Відгук задовгий — до 2000 символів. Коротше — влучніше.",
  reviewNeedsRating: "Без зірок відгук не зарахується. Скільки їх?",
  notesTooLong: "Нотатки задовгі — до 4000 символів.",
  shelfInvalid: "Такої полиці немає. Обери одну зі списку.",
  notFound: "Такої книжки на твоїх полицях немає.",
  network: "Немає зв'язку з сервером.",
};

function message(error: unknown, fallback: string): string {
  return (error instanceof ApiError ? MESSAGES[error.code] : null) ?? fallback;
}

/**
 * The four shelves, with the book's own one filled in.
 *
 * Tapping another moves the book there and then — no confirm step, because
 * nothing here is lost by a wrong tap: the next tap puts it back. The one
 * thing that is not reversible, the date a book was finished, is kept by
 * the server precisely so that a round trip through the wrong shelf does
 * not cost it.
 */
export function ShelfPicker({
  book,
  onSaved,
}: {
  book: BookDetail;
  onSaved: Saved;
}) {
  const [saving, setSaving] = useState<Shelf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = useSave();

  async function move(shelf: Shelf) {
    if (saving || shelf === book.shelf) return;
    setSaving(shelf);
    setError(null);
    try {
      const { book: saved } = await commit(book, { kind: "shelf", shelf });
      onSaved(saved);
    } catch (e) {
      setError(message(e, "Не вдалося перекласти книжку."));
    } finally {
      setSaving(null);
    }
  }

  return (
    <View style={styles.shelfBlock}>
      <View style={styles.shelves}>
        {SHELVES.map((shelf) => {
          const current = shelf === book.shelf;
          return (
            <Pressable
              key={shelf}
              onPress={() => move(shelf)}
              disabled={saving !== null}
              style={[
                styles.shelfPill,
                current && styles.shelfPillOn,
                saving === shelf && styles.busy,
              ]}
            >
              <Text
                style={[styles.shelfText, current && styles.shelfTextOn]}
              >
                {SHELF_LABELS[shelf]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function ProgressEditor({
  book,
  onSaved,
}: {
  book: BookDetail;
  onSaved: (book: BookDetail, promoted: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pagesRead, setPagesRead] = useState("");
  const [totalPages, setTotalPages] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commit = useSave();

  function start() {
    // Prefilled from the record each time it opens, so a cancelled edit
    // leaves nothing behind.
    setPagesRead(book.pagesRead != null ? String(book.pagesRead) : "0");
    setTotalPages(book.totalPages != null ? String(book.totalPages) : "");
    setError(null);
    setOpen(true);
  }

  async function save() {
    const read = Number(pagesRead.trim());
    const total = Number(totalPages.trim());
    // A local check only for what is not a number at all — every limit and
    // the "more pages than the book has" rule belong to the server, which
    // is the only copy of them either surface trusts.
    if (!Number.isFinite(read) || !Number.isFinite(total)) {
      setError("Сторінки — це числа.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const { book: saved, pending } = await commit(book, {
        kind: "progress",
        pagesRead: read,
        totalPages: total,
      });
      setOpen(false);
      // A book finished offline is not announced as finished: the move to
      // the read shelf is the server's to make, and it has not been asked
      // yet. The sync says so when it happens.
      onSaved(saved, !pending && saved.shelf === "READ" && book.shelf !== "READ");
    } catch (e) {
      setError(message(e, "Не вдалося зберегти прогрес."));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Pressable onPress={start} hitSlop={8} style={styles.closed}>
        <Text style={styles.action}>
          {book.pagesRead != null && book.totalPages
            ? "Змінити прогрес"
            : "Відмітити прогрес"}
        </Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.panel}>
      <View style={styles.fields}>
        <Field label="Прочитано">
          <TextInput
            value={pagesRead}
            onChangeText={setPagesRead}
            keyboardType="number-pad"
            maxLength={6}
            selectTextOnFocus
            editable={!saving}
            style={styles.input}
          />
        </Field>
        <Field label="Усього">
          <TextInput
            value={totalPages}
            onChangeText={setTotalPages}
            keyboardType="number-pad"
            maxLength={6}
            selectTextOnFocus
            editable={!saving}
            placeholder="320"
            placeholderTextColor={C.placeholder}
            style={styles.input}
          />
        </Field>
      </View>

      <Text style={styles.hint}>
        Дочитаєш до останньої сторінки — книжка сама стане прочитаною.
      </Text>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Buttons saving={saving} onSave={save} onCancel={() => setOpen(false)} />
    </View>
  );
}

/**
 * Five stars that save as they are tapped.
 *
 * Tapping the star a book already has takes the rating away, which is what
 * the same widget does on the web. No confirm step: one tap sets it, the
 * same tap again undoes it.
 */
export function RatingStars({
  book,
  onSaved,
}: {
  book: BookDetail;
  onSaved: Saved;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commit = useSave();

  async function pick(value: number) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      // No review argument: the stars must not disturb words the reader
      // wrote. The endpoint — and the queue entry — leave out what they
      // are not told about.
      const { book: saved } = await commit(book, {
        kind: "review",
        rating: value === book.rating ? null : value,
      });
      onSaved(saved);
    } catch (e) {
      setError(message(e, "Не вдалося зберегти оцінку."));
    } finally {
      setSaving(false);
    }
  }

  const rating = book.rating ?? 0;

  return (
    <View style={styles.starsBlock}>
      <View style={[styles.stars, saving && styles.busy]}>
        {[1, 2, 3, 4, 5].map((value) => (
          <Pressable
            key={value}
            onPress={() => pick(value)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`${value} з 5`}
          >
            <Text
              style={[styles.star, value > rating && styles.starOff]}
            >
              ★
            </Text>
          </Pressable>
        ))}
        {saving ? <ActivityIndicator size="small" style={styles.starsBusy} /> : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function ReviewEditor({
  book,
  onSaved,
}: {
  book: BookDetail;
  onSaved: Saved;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commit = useSave();

  function start() {
    setDraft(book.review ?? "");
    setError(null);
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const { book: saved } = await commit(book, {
        kind: "review",
        rating: book.rating,
        review: draft,
      });
      setOpen(false);
      onSaved(saved);
    } catch (e) {
      setError(message(e, "Не вдалося зберегти відгук."));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Pressable onPress={start} hitSlop={8} style={styles.closed}>
        <Text style={styles.action}>
          {book.review ? "Редагувати відгук" : "Написати відгук"}
        </Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.panel}>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        multiline
        maxLength={2000}
        editable={!saving}
        placeholder="Що ти про неї думаєш?"
        placeholderTextColor={C.placeholder}
        style={[styles.input, styles.textarea]}
      />

      <Text style={styles.hint}>
        {book.rating
          ? "Відгук побачать учасники клубу, де читають цю книжку."
          : // Said before the request rather than after it: the rule itself
            // still lives on the server, this is only fair warning.
            "Спершу постав зірки — без них відгук не збережеться."}
      </Text>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Buttons saving={saving} onSave={save} onCancel={() => setOpen(false)} />
    </View>
  );
}

/**
 * The private notes.
 *
 * Same shape as the review editor on purpose — a reader should not have to
 * learn two ways of writing something down — but it never asks for stars,
 * and what it says about who can see it is the opposite.
 */
export function NotesEditor({
  book,
  onSaved,
}: {
  book: BookDetail;
  onSaved: Saved;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const commit = useSave();

  function start() {
    setDraft(book.notes ?? "");
    setError(null);
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const { book: saved } = await commit(book, {
        kind: "notes",
        notes: draft,
      });
      setOpen(false);
      onSaved(saved);
    } catch (e) {
      setError(message(e, "Не вдалося зберегти нотатки."));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Pressable onPress={start} hitSlop={8} style={styles.closed}>
        <Text style={styles.action}>
          {book.notes ? "Редагувати нотатки" : "Написати нотатки"}
        </Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.panel}>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        multiline
        maxLength={4000}
        editable={!saving}
        placeholder="Усе, що хочеш запам'ятати…"
        placeholderTextColor={C.placeholder}
        style={[styles.input, styles.textarea]}
      />

      <Text style={styles.hint}>
        Видно тільки тобі — ні клубам, ні іншим читачам.
      </Text>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Buttons saving={saving} onSave={save} onCancel={() => setOpen(false)} />
    </View>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function Buttons({
  saving,
  onSave,
  onCancel,
}: {
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.buttons}>
      <Pressable
        onPress={onSave}
        disabled={saving}
        style={[styles.button, saving && styles.busy]}
      >
        {saving ? (
          <ActivityIndicator color={C.paper} size="small" />
        ) : (
          <Text style={styles.buttonText}>Зберегти</Text>
        )}
      </Pressable>
      <Pressable onPress={onCancel} disabled={saving} hitSlop={8}>
        <Text style={styles.cancel}>Скасувати</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  closed: { marginTop: 2, alignSelf: "flex-start" },
  action: { fontSize: 15, color: C.green, fontWeight: "600" },
  panel: {
    gap: 10,
    marginTop: 6,
    padding: 14,
    borderRadius: 12,
    backgroundColor: C.panel,
  },
  fields: { flexDirection: "row", gap: 12 },
  field: { flex: 1, gap: 4 },
  label: { fontSize: 12, color: C.muted, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    backgroundColor: C.paper,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 17,
    color: C.ink,
    fontVariant: ["tabular-nums"],
  },
  textarea: {
    minHeight: 120,
    textAlignVertical: "top",
    fontSize: 16,
    lineHeight: 22,
    fontVariant: [],
  },
  hint: { fontSize: 12, color: C.hint, lineHeight: 17 },
  error: { color: C.error, fontSize: 14 },
  buttons: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 2 },
  button: {
    backgroundColor: C.green,
    borderRadius: 10,
    paddingHorizontal: 20,
    paddingVertical: 11,
    minWidth: 120,
    alignItems: "center",
  },
  busy: { opacity: 0.6 },
  buttonText: { color: C.paper, fontSize: 15, fontWeight: "600" },
  cancel: { fontSize: 15, color: C.muted },
  shelfBlock: { gap: 6 },
  shelves: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  shelfPill: {
    backgroundColor: C.pill,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  shelfPillOn: { backgroundColor: C.green },
  shelfText: { fontSize: 14, color: C.pillText, fontWeight: "500" },
  shelfTextOn: { color: C.paper },
  starsBlock: { gap: 6 },
  stars: { flexDirection: "row", alignItems: "center", gap: 6 },
  starsBusy: { marginLeft: 8 },
  star: { fontSize: 30, color: C.star, lineHeight: 36 },
  starOff: { color: C.starOff },
});
