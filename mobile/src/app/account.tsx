import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, deleteAccount } from "@/lib/api";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

/**
 * Who is signed in, the way out, and the way out for good.
 *
 * Apple requires an app that lets you create an account to let you destroy
 * one from inside it, which is why this screen exists now rather than
 * later — but it is the right thing regardless. Making an account on a
 * phone and having to find a browser to undo it is not a door, it is a
 * trapdoor.
 */
export default function AccountScreen() {
  const { state, signOut } = useSessionContext();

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

      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Text style={styles.title}>Акаунт</Text>

        <View style={styles.block}>
          <Text style={styles.label}>{"Ім'я"}</Text>
          <Text style={styles.value}>{state.reader.name ?? "—"}</Text>
          <Text style={styles.label}>Пошта</Text>
          <Text style={styles.value}>{state.reader.email}</Text>
          <Text style={styles.hint}>
            Змінити їх поки можна лише у веб-версії.
          </Text>
        </View>

        <Pressable onPress={signOut} hitSlop={8} style={styles.signOutRow}>
          <Text style={styles.signOut}>Вийти з акаунта</Text>
        </Pressable>

        <DangerZone
          email={state.reader.email}
          token={state.token}
          onDeleted={signOut}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function DangerZone({
  email,
  token,
  onDeleted,
}: {
  email: string;
  token: string;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(token, confirm);
      // The token is worthless now; drop the session rather than wait to
      // be told so by the next 401. `signOut` also wipes the cache and the
      // unsent queue, which is the point — nothing of a deleted account
      // should be left on the phone.
      onDeleted();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "mismatch"
          ? "Адреса не збігається. Акаунт лишається на місці."
          : e instanceof ApiError && e.code === "network"
            ? "Немає зв'язку з сервером."
            : "Не вдалося видалити акаунт. Спробуй ще раз.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.danger}>
      <Text style={styles.dangerTitle}>Видалити акаунт</Text>
      <Text style={styles.dangerSubtitle}>Назад дороги не буде.</Text>

      {!open ? (
        <Pressable onPress={() => setOpen(true)} hitSlop={8}>
          <Text style={styles.dangerAction}>Видалити акаунт</Text>
        </Pressable>
      ) : (
        <View style={styles.dangerBody}>
          <Text style={styles.dangerText}>
            Зникнуть усі твої полиці, оцінки, відгуки, нотатки, дуелі та
            підписки. Відновити це неможливо.
          </Text>
          <Text style={styles.hint}>
            Клуби, якими ти володієш, не зникнуть: власником стане той, хто
            приєднався найпершим. Порожній клуб буде видалено разом з
            акаунтом.
          </Text>

          <Text style={styles.label}>
            {`Щоб підтвердити, введи ${email}`}
          </Text>
          <TextInput
            value={confirm}
            onChangeText={setConfirm}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            editable={!busy}
            style={styles.input}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <View style={styles.dangerButtons}>
            <Pressable
              onPress={remove}
              disabled={busy || confirm.trim() === ""}
              style={[
                styles.dangerButton,
                (busy || confirm.trim() === "") && styles.buttonOff,
              ]}
            >
              {busy ? (
                <ActivityIndicator color={C.paper} size="small" />
              ) : (
                <Text style={styles.dangerButtonText}>Видалити назавжди</Text>
              )}
            </Pressable>
            <Pressable
              onPress={() => {
                setOpen(false);
                setConfirm("");
                setError(null);
              }}
              disabled={busy}
              hitSlop={8}
            >
              <Text style={styles.cancel}>Скасувати</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  back: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  backText: { fontSize: 16, color: C.green, fontWeight: "600" },
  body: { paddingHorizontal: 20, paddingBottom: 40, gap: 24 },
  title: { fontSize: 28, fontWeight: "700", color: C.ink },
  block: { gap: 4 },
  label: { fontSize: 12, color: C.muted, fontWeight: "600", marginTop: 8 },
  value: { fontSize: 16, color: C.ink },
  hint: { fontSize: 13, color: C.hint, lineHeight: 19, marginTop: 6 },
  signOutRow: { alignSelf: "flex-start" },
  signOut: { fontSize: 16, color: C.green, fontWeight: "600" },
  danger: {
    gap: 6,
    marginTop: 8,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.error,
  },
  dangerTitle: { fontSize: 16, fontWeight: "700", color: C.error },
  dangerSubtitle: { fontSize: 13, color: C.muted },
  dangerAction: {
    fontSize: 15,
    color: C.error,
    fontWeight: "600",
    marginTop: 8,
  },
  dangerBody: { gap: 8, marginTop: 8 },
  dangerText: { fontSize: 14, color: C.ink, lineHeight: 20 },
  input: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    backgroundColor: C.paper,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: C.ink,
  },
  error: { color: C.error, fontSize: 14, lineHeight: 20 },
  dangerButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginTop: 4,
  },
  dangerButton: {
    backgroundColor: C.error,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 11,
    alignItems: "center",
  },
  buttonOff: { opacity: 0.5 },
  dangerButtonText: { color: C.paper, fontSize: 15, fontWeight: "600" },
  cancel: { fontSize: 15, color: C.muted },
});
