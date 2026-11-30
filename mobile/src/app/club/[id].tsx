import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  ApiError,
  fetchClub,
  postComment,
  SHELF_LABELS,
  type ClubComment,
  type ClubDetail,
} from "@/lib/api";
import { formatDate, percentRead } from "@/lib/format";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

export default function ClubScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, signOut } = useSessionContext();
  const [club, setClub] = useState<ClubDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const token = state.status === "signedIn" ? state.token : null;

  const load = useCallback(async () => {
    if (!token || !id) return;
    try {
      const { club } = await fetchClub(token, id);
      setClub(club);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await signOut();
        return;
      }
      setError(
        e instanceof ApiError && e.code === "notFound"
          ? "Такого клубу немає, або ти не його учасниця."
          : e instanceof ApiError && e.code === "network"
            ? "Немає зв'язку з сервером."
            : "Не вдалося завантажити клуб.",
      );
    }
  }, [token, id, signOut]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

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
        <Text style={styles.backText}>‹ Клуби</Text>
      </Pressable>

      {error ? (
        <View style={styles.center}>
          <Text style={styles.loadError}>{error}</Text>
        </View>
      ) : !club ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : (
        <Detail club={club} token={state.token} onPosted={setClub} />
      )}
    </SafeAreaView>
  );
}

function Detail({
  club,
  token,
  onPosted,
}: {
  club: ClubDetail;
  token: string;
  onPosted: (club: ClubDetail) => void;
}) {
  const roots = club.comments.filter((c) => c.parentId === null);
  const repliesOf = (id: string) =>
    club.comments.filter((c) => c.parentId === id);

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={styles.title}>{club.name}</Text>
      {club.description ? (
        <Text style={styles.description}>{club.description}</Text>
      ) : null}

      <Section title="Читаємо">
        {club.book ? (
          <View style={styles.bookRow}>
            {club.book.coverUrl ? (
              <Image
                source={{ uri: club.book.coverUrl }}
                style={styles.cover}
                alt={club.book.title}
              />
            ) : (
              <View style={[styles.cover, styles.coverBlank]}>
                <Text style={styles.coverLetter}>
                  {club.book.title.slice(0, 1).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.bookText}>
              <Text style={styles.bookTitle}>{club.book.title}</Text>
              <Text style={styles.bookAuthor}>{club.book.author}</Text>
            </View>
          </View>
        ) : (
          <Text style={styles.hint}>
            Книжку ще не обрали. Це робиться у веб-версії.
          </Text>
        )}
      </Section>

      <Section title="Учасниці">
        {club.members.map((member) => {
          const pct = member.progress
            ? percentRead(member.progress.pagesRead, member.progress.totalPages)
            : null;
          return (
            <View key={member.id} style={styles.member}>
              <Text style={styles.memberName}>
                {member.name ?? "Без імені"}
                {member.isYou ? " · ти" : ""}
                {member.isOwner ? " · засновниця" : ""}
              </Text>
              {member.progress ? (
                <Text style={styles.memberMeta}>
                  {SHELF_LABELS[member.progress.shelf]}
                  {pct !== null ? ` · ${pct}%` : ""}
                </Text>
              ) : (
                <Text style={styles.memberMetaOff}>Ще не на полиці</Text>
              )}
            </View>
          );
        })}
      </Section>

      <Section title="Розмова">
        {roots.length === 0 ? (
          <Text style={styles.hint}>Тут поки тихо. Скажи щось перша.</Text>
        ) : (
          roots.map((comment) => (
            <Comment
              key={comment.id}
              comment={comment}
              replies={repliesOf(comment.id)}
              club={club}
              token={token}
              onPosted={onPosted}
            />
          ))
        )}
        <CommentBox club={club} token={token} onPosted={onPosted} />
      </Section>
    </ScrollView>
  );
}

function Comment({
  comment,
  replies,
  club,
  token,
  onPosted,
}: {
  comment: ClubComment;
  replies: ClubComment[];
  club: ClubDetail;
  token: string;
  onPosted: (club: ClubDetail) => void;
}) {
  const [replying, setReplying] = useState(false);

  return (
    <View style={styles.comment}>
      <Text style={styles.commentHead}>
        {comment.author.name ?? "Без імені"}
        {comment.isYours ? " · ти" : ""}
        <Text style={styles.commentWhen}>
          {"  "}
          {formatDate(comment.createdAt)}
        </Text>
      </Text>
      <Text style={styles.commentBody}>{comment.body}</Text>

      {replies.map((reply) => (
        <View key={reply.id} style={styles.reply}>
          <Text style={styles.commentHead}>
            {reply.author.name ?? "Без імені"}
            {reply.isYours ? " · ти" : ""}
          </Text>
          <Text style={styles.commentBody}>{reply.body}</Text>
        </View>
      ))}

      {replying ? (
        <CommentBox
          club={club}
          token={token}
          parentId={comment.id}
          onPosted={(saved) => {
            setReplying(false);
            onPosted(saved);
          }}
          onCancel={() => setReplying(false)}
        />
      ) : (
        <Pressable onPress={() => setReplying(true)} hitSlop={8}>
          <Text style={styles.replyAction}>Відповісти</Text>
        </Pressable>
      )}
    </View>
  );
}

function CommentBox({
  club,
  token,
  parentId,
  onPosted,
  onCancel,
}: {
  club: ClubDetail;
  token: string;
  parentId?: string;
  onPosted: (club: ClubDetail) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!draft.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const { club: saved } = await postComment(
        token,
        club.id,
        draft,
        parentId,
      );
      setDraft("");
      onPosted(saved);
    } catch (e) {
      setError(
        (e instanceof ApiError ? MESSAGES[e.code] : null) ??
          "Не вдалося надіслати.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.box}>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        multiline
        maxLength={2000}
        editable={!saving}
        placeholder={parentId ? "Відповідь…" : "Що скажеш?"}
        placeholderTextColor={C.placeholder}
        style={styles.input}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.boxButtons}>
        <Pressable
          onPress={send}
          disabled={saving || !draft.trim()}
          style={[
            styles.button,
            (saving || !draft.trim()) && styles.buttonOff,
          ]}
        >
          {saving ? (
            <ActivityIndicator color={C.paper} size="small" />
          ) : (
            <Text style={styles.buttonText}>Надіслати</Text>
          )}
        </Pressable>
        {onCancel ? (
          <Pressable onPress={onCancel} disabled={saving} hitSlop={8}>
            <Text style={styles.cancel}>Скасувати</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The server's own keys, in the web's own words. */
const MESSAGES: Record<string, string> = {
  commentEmpty: "Порожній коментар нічого не скаже.",
  commentTooLong: "Задовгий коментар — до 2000 символів.",
  notMember: "Спершу приєднайся до клубу — тоді й поговоримо.",
  commentNotFound: "Такого коментаря вже немає.",
  network: "Немає зв'язку з сервером.",
};

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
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
  title: { fontSize: 26, fontWeight: "700", color: C.ink },
  description: { fontSize: 15, color: C.muted, lineHeight: 22, marginTop: -16 },
  section: { gap: 10 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: C.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  bookRow: { flexDirection: "row", gap: 14 },
  cover: { width: 56, height: 84, borderRadius: 6, backgroundColor: C.cover },
  coverBlank: { alignItems: "center", justifyContent: "center" },
  coverLetter: { fontSize: 24, color: C.placeholder, fontWeight: "700" },
  bookText: { flex: 1, gap: 3 },
  bookTitle: { fontSize: 16, fontWeight: "600", color: C.ink },
  bookAuthor: { fontSize: 14, color: C.muted },
  hint: { fontSize: 14, color: C.hint, lineHeight: 20 },
  member: { gap: 2 },
  memberName: { fontSize: 15, color: C.ink },
  memberMeta: { fontSize: 13, color: C.muted },
  memberMetaOff: { fontSize: 13, color: C.hint },
  comment: { gap: 4, paddingBottom: 6 },
  commentHead: { fontSize: 14, fontWeight: "600", color: C.ink },
  commentWhen: { fontSize: 12, fontWeight: "400", color: C.hint },
  commentBody: { fontSize: 15, lineHeight: 22, color: C.ink },
  reply: {
    gap: 3,
    marginTop: 8,
    paddingLeft: 14,
    borderLeftWidth: 2,
    borderLeftColor: C.border,
  },
  replyAction: { fontSize: 14, color: C.green, fontWeight: "600", marginTop: 4 },
  box: { gap: 8, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    backgroundColor: C.panel,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 72,
    textAlignVertical: "top",
    fontSize: 15,
    lineHeight: 21,
    color: C.ink,
  },
  boxButtons: { flexDirection: "row", alignItems: "center", gap: 16 },
  button: {
    backgroundColor: C.green,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
    minWidth: 120,
    alignItems: "center",
  },
  buttonOff: { opacity: 0.5 },
  buttonText: { color: C.paper, fontSize: 15, fontWeight: "600" },
  cancel: { fontSize: 15, color: C.muted },
  error: { color: C.error, fontSize: 14 },
});
