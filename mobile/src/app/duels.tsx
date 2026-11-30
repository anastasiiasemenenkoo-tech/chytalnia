import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Redirect, router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { answerDuel, ApiError, fetchDuels, type Duel } from "@/lib/api";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

export default function DuelsScreen() {
  const { state, signOut } = useSessionContext();
  const [duels, setDuels] = useState<Duel[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const token = state.status === "signedIn" ? state.token : null;

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const { duels } = await fetchDuels(token);
      setDuels(duels);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await signOut();
        return;
      }
      setDuels([]);
      setError(
        e instanceof ApiError && e.code === "network"
          ? "Немає зв'язку з сервером."
          : "Не вдалося завантажити дуелі.",
      );
    }
  }, [token, signOut]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (state.status === "loading") {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (state.status === "signedOut") return <Redirect href="/login" />;

  // Waiting on you first. Nobody is told they have been challenged — there
  // are no notifications yet — so this screen is where a challenge is
  // found, and it should be the first thing on it.
  const incoming = duels?.filter((d) => d.status === "PENDING" && d.youAreOpponent) ?? [];
  const outgoing = duels?.filter((d) => d.status === "PENDING" && !d.youAreOpponent) ?? [];
  const active = duels?.filter((d) => d.status === "ACTIVE") ?? [];
  const over = duels?.filter((d) =>
    ["FINISHED", "DECLINED", "CANCELLED"].includes(d.status),
  ) ?? [];

  return (
    <SafeAreaView style={styles.screen}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <Text style={styles.backText}>‹ Полиці</Text>
      </Pressable>
      <Text style={styles.title}>Дуелі</Text>
      <Text style={styles.subtitle}>Хто перший дочитає — той і виграв.</Text>

      {duels === null ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : duels.length === 0 ? (
        <Text style={styles.empty}>
          {error ??
            "Жодної дуелі. Найкращі суперники — ті, кого ще не викликано."}
        </Text>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          <Group title="Тобі кинули виклик" duels={incoming}>
            {(duel) => (
              <Answer
                duel={duel}
                token={state.token}
                onAnswered={setDuels}
              />
            )}
          </Group>
          <Group title="Твої виклики" duels={outgoing} />
          <Group title="Триває зараз" duels={active} />
          <Group title="Завершені" duels={over} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Group({
  title,
  duels,
  children,
}: {
  title: string;
  duels: Duel[];
  children?: (duel: Duel) => React.ReactNode;
}) {
  if (duels.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      {duels.map((duel) => (
        <View key={duel.id} style={styles.duel}>
          <Text style={styles.book} numberOfLines={2}>
            {duel.book.title}
          </Text>
          <Text style={styles.versus}>
            {duel.challenger.name ?? "Хтось"} проти{" "}
            {duel.opponent.name ?? "Хтось"} · {duel.club.name}
          </Text>
          <Text style={styles.state}>{stateOf(duel)}</Text>
          {children?.(duel)}
        </View>
      ))}
    </View>
  );
}

/** Each duel's standing, said from this reader's side. */
function stateOf(duel: Duel): string {
  switch (duel.status) {
    case "PENDING":
      return duel.youAreOpponent
        ? "Чекає на твою відповідь"
        : "Чекаємо на відповідь";
    case "ACTIVE":
      return "Дочитай книгу першою, щоб виграти.";
    case "FINISHED":
      return duel.youWon ? "Перемога твоя" : "Цього разу програш";
    case "DECLINED":
      return "Виклик відхилено";
    case "CANCELLED":
      return "Виклик забрано";
  }
}

function Answer({
  duel,
  token,
  onAnswered,
}: {
  duel: Duel;
  token: string;
  onAnswered: (duels: Duel[]) => void;
}) {
  const [saving, setSaving] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    if (saving) return;
    setSaving(accept ? "yes" : "no");
    setError(null);
    try {
      const { duels } = await answerDuel(token, duel.id, accept);
      onAnswered(duels);
    } catch (e) {
      setError(
        (e instanceof ApiError ? MESSAGES[e.code] : null) ??
          "Не вдалося відповісти.",
      );
    } finally {
      setSaving(null);
    }
  }

  return (
    <View style={styles.answerBlock}>
      <View style={styles.answer}>
        <Pressable
          onPress={() => answer(true)}
          disabled={saving !== null}
          style={[styles.button, saving === "yes" && styles.busy]}
        >
          {saving === "yes" ? (
            <ActivityIndicator color={C.paper} size="small" />
          ) : (
            <Text style={styles.buttonText}>Прийняти</Text>
          )}
        </Pressable>
        <Pressable
          onPress={() => answer(false)}
          disabled={saving !== null}
          hitSlop={8}
        >
          <Text style={styles.decline}>Відхилити</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const MESSAGES: Record<string, string> = {
  notFound: "Такої дуелі немає.",
  notYours: "Це не твій виклик.",
  alreadyAnswered: "На цей виклик уже відповіли.",
  network: "Немає зв'язку з сервером.",
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  back: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  backText: { fontSize: 16, color: C.green, fontWeight: "600" },
  title: { fontSize: 28, fontWeight: "700", color: C.ink, paddingHorizontal: 20 },
  subtitle: {
    fontSize: 14,
    color: C.muted,
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  list: { paddingHorizontal: 20, paddingBottom: 32, gap: 24 },
  empty: {
    textAlign: "center",
    color: C.muted,
    fontSize: 15,
    marginTop: 48,
    paddingHorizontal: 24,
    lineHeight: 22,
  },
  group: { gap: 14 },
  groupTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: C.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  duel: { gap: 3 },
  book: { fontSize: 16, fontWeight: "600", color: C.ink },
  versus: { fontSize: 13, color: C.muted },
  state: { fontSize: 14, color: C.green, marginTop: 2 },
  answerBlock: { gap: 6, marginTop: 8 },
  answer: { flexDirection: "row", alignItems: "center", gap: 16 },
  button: {
    backgroundColor: C.green,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 9,
    minWidth: 110,
    alignItems: "center",
  },
  busy: { opacity: 0.6 },
  buttonText: { color: C.paper, fontSize: 15, fontWeight: "600" },
  decline: { fontSize: 15, color: C.muted },
  error: { color: C.error, fontSize: 14 },
});
