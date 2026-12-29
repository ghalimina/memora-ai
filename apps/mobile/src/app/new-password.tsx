import { useState } from "react";
import { useT } from "@/lib/i18n";
import { useApp } from "@/lib/session";
import { errorCode, supabase } from "@/lib/supabase";
import { Button, Field, Header, Note, Screen } from "@/lib/ui";

export default function NewPassword() {
  const { t, tError } = useT(), app = useApp();
  const [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    const r = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (r.error) setError(tError(await errorCode(r.error))); else app.endRecovery();
  }
  return (
    <Screen edges={["top", "bottom"]}>
      <Header title={t("newPassword")} />
      <Field label={t("newPassword")} hint={t("passwordHint")} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" textContentType="newPassword" />
      <Note text={error} />
      <Button label={t("savePassword")} busy={busy} disabled={password.length < 10} onPress={save} />
    </Screen>
  );
}
