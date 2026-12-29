import { useState } from "react";
import { Text } from "react-native";
import { Link, router, useLocalSearchParams } from "expo-router";
import { useT } from "@/lib/i18n";
import { errorCode, supabase } from "@/lib/supabase";
import { Button, C, Field, Header, Note, Screen, T } from "@/lib/ui";

const REDIRECT = "memora://auth";

export default function SignIn() {
  const { t, tError, lang } = useT();
  const [isNew, setIsNew] = useState(useLocalSearchParams<{ mode?: string }>().mode === "new");
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false), [note, setNote] = useState<{ text: string; tone: "bad" | "good" } | null>(null);

  async function run(action: () => Promise<{ error: unknown }>, done?: string) {
    setBusy(true); setNote(null);
    try {
      const { error } = await action();
      if (error) setNote({ text: tError(await errorCode(error)), tone: "bad" });
      else if (done) { setNote({ text: done, tone: "good" }); setIsNew(false); }
    } finally { setBusy(false); }
  }
  const submit = () => isNew
    ? run(async () => {
        const r = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: REDIRECT, data: { display_name: name.trim(), language: lang } } });
        // For an address that already has an account, the server answers normally but with no identity.
        return { error: r.error ?? (r.data.user && !r.data.user.identities?.length ? { code: "user_already_exists" } : null) };
      }, t("confirmSent"))
    : run(() => supabase.auth.signInWithPassword({ email: email.trim(), password }));
  const link = { color: C.accent };

  return (
    <Screen edges={["top", "bottom"]}>
      <Header title={isNew ? t("signUp") : t("signIn")} onBack={() => router.canGoBack() ? router.back() : router.replace("/welcome")} />
      {isNew ? <Field label={t("name")} value={name} onChangeText={setName} autoComplete="name" textContentType="name" maxLength={100} /> : null}
      <Field label={t("email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="username" />
      <Field label={t("password")} hint={isNew ? t("passwordHint") : undefined} value={password} onChangeText={setPassword} secureTextEntry autoComplete={isNew ? "new-password" : "current-password"} textContentType={isNew ? "newPassword" : "password"} onSubmitEditing={submit} />
      <Note text={note?.text} tone={note?.tone} />
      <Button label={isNew ? t("signUp") : t("signIn")} busy={busy} disabled={!email.includes("@") || password.length < (isNew ? 10 : 1)} onPress={submit} />
      {isNew
        ? <T size="small" tone="soft">{t("agree")} <Link href="/legal/terms"><Text style={link}>{t("terms")}</Text></Link> {t("and")} <Link href="/legal/privacy"><Text style={link}>{t("privacy")}</Text></Link></T>
        : <Button kind="link" label={t("forgot")} disabled={!email.includes("@")} onPress={() => run(() => supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: REDIRECT }), t("resetSent"))} />}
      <Button kind="link" label={isNew ? t("haveAccount") : t("getStarted")} onPress={() => { setIsNew(!isNew); setNote(null); }} />
    </Screen>
  );
}
