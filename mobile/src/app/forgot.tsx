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
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, requestPasswordReset } from "@/lib/api";
import { C } from "@/lib/theme";

/**
 * Asking for a way back in.
 *
 * The letter carries a link to the web page that sets the new password.
 * Setting it inside the app would need that link to open the app, which is
 * its own piece of work; asking for the letter is the part a phone can do
 * today, and it is the part that was missing.
 */
export default function ForgotScreen() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "tooManyResets"
          ? `Ми вже надіслали стільки листів, скільки могли. Пошукай їх у пошті або спробуй за ${e.retryAfterMinutes} хв.`
          : e instanceof ApiError && e.code === "invalidEmail"
            ? "За такою адресою лист не дійде. Треба щось на кшталт chytach@poshta.com."
            : e instanceof ApiError && e.code === "network"
              ? "Немає зв'язку з сервером."
              : "Не вдалося надіслати. Спробуй ще раз.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Text style={styles.title}>Відновлення пароля</Text>
        <Text style={styles.subtitle}>
          Вкажи свою пошту — надішлемо посилання для скидання пароля.
        </Text>

        {sent ? (
          // The same answer whether or not the address is registered. This
          // form must not become a way of asking the app who reads here.
          <View style={styles.doneBlock}>
            <Text style={styles.done}>
              Якщо акаунт з такою поштою існує, ми надіслали лист із
              посиланням для скидання пароля.
            </Text>
            <Text style={styles.hint}>
              Посилання відкриється у браузері — застосунок поки не вміє
              приймати його на себе.
            </Text>
          </View>
        ) : (
          <>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Електронна пошта"
              placeholderTextColor={C.placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="send"
              onSubmitEditing={submit}
              editable={!busy}
              style={styles.input}
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable
              onPress={submit}
              disabled={busy || email.trim() === ""}
              style={[
                styles.button,
                (busy || email.trim() === "") && styles.buttonOff,
              ]}
            >
              {busy ? (
                <ActivityIndicator color={C.paper} />
              ) : (
                <Text style={styles.buttonText}>Надіслати посилання</Text>
              )}
            </Pressable>
          </>
        )}

        <Pressable onPress={() => router.replace("/login")} hitSlop={8}>
          <Text style={styles.link}>До входу</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  body: { paddingHorizontal: 24, paddingTop: 48, paddingBottom: 40, gap: 12 },
  title: { fontSize: 30, fontWeight: "700", color: C.ink, textAlign: "center" },
  subtitle: {
    fontSize: 15,
    color: C.muted,
    textAlign: "center",
    marginBottom: 12,
    lineHeight: 21,
  },
  input: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    backgroundColor: C.paper,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: C.ink,
  },
  error: { color: C.error, fontSize: 14, lineHeight: 20 },
  doneBlock: { gap: 10 },
  done: { fontSize: 15, color: C.ink, lineHeight: 22 },
  hint: { fontSize: 13, color: C.hint, lineHeight: 19 },
  button: {
    backgroundColor: C.green,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: 8,
  },
  buttonOff: { opacity: 0.5 },
  buttonText: { color: C.paper, fontSize: 16, fontWeight: "600" },
  link: {
    fontSize: 15,
    color: C.green,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 20,
  },
});
