import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
} from "react-native";
import { Redirect, router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError, signup } from "@/lib/api";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

/**
 * Making an account, which until now could only be done in a browser.
 *
 * Someone who installed the app without already having one met a sign-in
 * form and no way past it — the first screen was a wall.
 */
export default function SignupScreen() {
  const { state, signIn } = useSessionContext();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { token, reader } = await signup({
        email,
        name,
        password,
        passwordConfirm,
      });
      // Signed in by the same answer that made the account: one step, as
      // on the web, rather than a form that sends you back to another one.
      await signIn(token, reader);
    } catch (e) {
      setError(
        (e instanceof ApiError ? message(e) : null) ??
          "Не вдалося створити акаунт. Спробуй ще раз.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (state.status === "signedIn") return <Redirect href="/" />;

  const ready =
    email.trim() !== "" &&
    name.trim() !== "" &&
    password !== "" &&
    passwordConfirm !== "";

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Text style={styles.title}>Створи акаунт</Text>
        <Text style={styles.subtitle}>
          Почни стежити за своїм читанням і долучайся до клубів.
        </Text>

        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Ім'я"
          placeholderTextColor={C.placeholder}
          autoCapitalize="words"
          editable={!busy}
          style={styles.input}
        />
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="Електронна пошта"
          placeholderTextColor={C.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          editable={!busy}
          style={styles.input}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Пароль"
          placeholderTextColor={C.placeholder}
          secureTextEntry
          editable={!busy}
          style={styles.input}
        />
        <TextInput
          value={passwordConfirm}
          onChangeText={setPasswordConfirm}
          placeholder="Повтори пароль"
          placeholderTextColor={C.placeholder}
          secureTextEntry
          editable={!busy}
          style={styles.input}
        />
        <Text style={styles.hint}>Від 8 символів. Довший — спокійніший сон.</Text>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable
          onPress={submit}
          disabled={busy || !ready}
          style={[styles.button, (busy || !ready) && styles.buttonOff]}
        >
          {busy ? (
            <ActivityIndicator color={C.paper} />
          ) : (
            <Text style={styles.buttonText}>Створити акаунт</Text>
          )}
        </Pressable>

        <Pressable onPress={() => router.replace("/login")} hitSlop={8}>
          <Text style={styles.link}>Вже маєш акаунт? Увійти</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

/** The server's own keys, in the web's own words. */
function message(e: ApiError): string | null {
  return (
    {
      invalidEmail:
        "За такою адресою лист не дійде. Треба щось на кшталт chytach@poshta.com.",
      nameRequired: "А як до тебе звертатися? Без імені не пустимо.",
      nameLettersOnly:
        "Тільки літери, будь ласка — цифри лишимо для номерів сторінок.",
      passwordTooShort:
        "Це радше анотація, ніж пароль. Треба хоча б 8 символів.",
      passwordConfirmRequired: "Ще раз пароль — для певності.",
      passwordsDontMatch:
        "Паролі різні, як дві редакції однієї книги. Введи той самий пароль в обидва поля.",
      emailTaken: "Ця пошта вже записана до читальні. Може, тобі на вхід?",
      network: "Немає зв'язку з сервером.",
    }[e.code] ??
    (e.code === "tooManySignups"
      ? `Забагато реєстрацій з цього пристрою. Спробуй за ${e.retryAfterMinutes} хв.`
      : null)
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
  hint: { fontSize: 12, color: C.hint, paddingHorizontal: 4 },
  error: { color: C.error, fontSize: 14, lineHeight: 20 },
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
    marginTop: 12,
  },
});
