import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, router } from "expo-router";

import { ApiError, login } from "@/lib/api";
import { useSessionContext } from "@/lib/session-context";
import { C } from "@/lib/theme";

/** The server answers with keys; the wording belongs here. */
function messageFor(error: ApiError): string {
  switch (error.code) {
    case "invalidCredentials":
      return "Невірна пошта або пароль.";
    case "tooManyAttempts":
      return error.retryAfterMinutes
        ? `Зачекай ${error.retryAfterMinutes} хв — надто багато спроб.`
        : "Надто багато спроб. Спробуй пізніше.";
    case "network":
      return "Не вдалося зв'язатися з сервером. Він запущений?";
    default:
      return "Щось пішло не так. Спробуй ще раз.";
  }
}

export default function LoginScreen() {
  const { state, signIn } = useSessionContext();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === "signedIn") return <Redirect href="/" />;

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { token, reader } = await login(email.trim(), password);
      await signIn(token, reader);
    } catch (e) {
      setError(e instanceof ApiError ? messageFor(e) : "Щось пішло не так.");
    } finally {
      setBusy(false);
    }
  }

  const ready = email.trim().length > 0 && password.length > 0;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.inner}>
        <Text style={styles.title}>Читальня</Text>
        <Text style={styles.subtitle}>Твої полиці, у кишені.</Text>

        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="Пошта"
          placeholderTextColor={C.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          editable={!busy}
        />
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Пароль"
          placeholderTextColor={C.placeholder}
          secureTextEntry
          textContentType="password"
          editable={!busy}
          onSubmitEditing={submit}
          returnKeyType="go"
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable
          style={[styles.button, (!ready || busy) && styles.buttonOff]}
          onPress={submit}
          disabled={!ready || busy}
        >
          {busy ? (
            <ActivityIndicator color={C.paper} />
          ) : (
            <Text style={styles.buttonText}>Увійти</Text>
          )}
        </Pressable>

        {/* The two ways out of this screen that used to need a browser:
            one for a reader who has no account yet, one for a reader who
            has forgotten the way into theirs. */}
        <Pressable onPress={() => router.push("/signup")} hitSlop={8}>
          <Text style={styles.link}>Уперше тут? Створити акаунт</Text>
        </Pressable>
        <Pressable onPress={() => router.push("/forgot")} hitSlop={8}>
          <Text style={styles.linkQuiet}>Забув(-ла) пароль?</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  inner: { flex: 1, justifyContent: "center", paddingHorizontal: 28, gap: 12 },
  link: {
    fontSize: 15,
    color: C.green,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 14,
  },
  linkQuiet: { fontSize: 14, color: C.muted, textAlign: "center" },
  title: {
    fontSize: 40,
    fontWeight: "700",
    color: C.ink,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 15,
    color: C.muted,
    textAlign: "center",
    marginBottom: 24,
  },
  input: {
    borderWidth: 1,
    borderColor: C.cover,
    backgroundColor: "#fff",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: C.ink,
  },
  error: { color: C.error, fontSize: 14, paddingHorizontal: 4 },
  button: {
    backgroundColor: C.green,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: "center",
    marginTop: 8,
  },
  buttonOff: { opacity: 0.45 },
  buttonText: { color: C.paper, fontSize: 16, fontWeight: "600" },
});
