import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Redirect, router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, fetchClubs, type ClubSummary } from "@/lib/api";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

export default function ClubsScreen() {
  const { state, signOut } = useSessionContext();
  const [clubs, setClubs] = useState<ClubSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const token = state.status === "signedIn" ? state.token : null;

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const { clubs } = await fetchClubs(token);
      setClubs(clubs);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await signOut();
        return;
      }
      setClubs([]);
      setError(
        e instanceof ApiError && e.code === "network"
          ? "Немає зв'язку з сервером."
          : "Не вдалося завантажити клуби.",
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

  return (
    <SafeAreaView style={styles.screen}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
        <Text style={styles.backText}>‹ Полиці</Text>
      </Pressable>
      <Text style={styles.title}>Клуби</Text>

      {clubs === null ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : (
        <FlatList
          data={clubs}
          keyExtractor={(club) => club.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {error ??
                // Creating and joining are still web-only, so the empty
                // state says where to go rather than offering a button
                // that is not there.
                "Ти поки не в жодному клубі. Клуб створюють і приєднуються до нього у веб-версії."}
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.row}
              onPress={() =>
                router.push({ pathname: "/club/[id]", params: { id: item.id } })
              }
            >
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.meta}>
                {item.members} {plural(item.members)}
                {item.role === "OWNER" ? " · ти засновниця" : ""}
              </Text>
              {item.book ? (
                <Text style={styles.book} numberOfLines={1}>
                  Читають: {item.book.title}
                </Text>
              ) : (
                <Text style={styles.bookNone}>Книжку ще не обрали</Text>
              )}
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

/** Ukrainian counts three ways, and "5 учасник" reads like a bug. */
function plural(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "учасниця";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return "учасниці";
  }
  return "учасниць";
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  back: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  backText: { fontSize: 16, color: C.green, fontWeight: "600" },
  title: {
    fontSize: 28,
    fontWeight: "700",
    color: C.ink,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  list: { paddingHorizontal: 20, paddingBottom: 32, gap: 20 },
  empty: {
    textAlign: "center",
    color: C.muted,
    fontSize: 15,
    marginTop: 48,
    paddingHorizontal: 12,
    lineHeight: 22,
  },
  row: { gap: 3 },
  name: { fontSize: 17, fontWeight: "600", color: C.ink },
  meta: { fontSize: 13, color: C.muted },
  book: { fontSize: 14, color: C.green, marginTop: 2 },
  bookNone: { fontSize: 14, color: C.hint, marginTop: 2 },
});
