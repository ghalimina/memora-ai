import { useState } from "react";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { formatDate, formatTime, useT } from "@/lib/i18n";
import { sending, useInstinct } from "@/lib/instinct";
import { callFunction, errorCode, supabase } from "@/lib/supabase";
import { Button, Card, Header, Loading, Note, Screen, T, Toggle } from "@/lib/ui";
import { POLICY_VERSION } from "../../../../content/legal.mjs";

export default function Instinct() {
  const { t, lang, tError } = useT(), { link, loading, error: loadError, reload } = useInstinct();
  const [agreed, setAgreed] = useState(false), [key, setKey] = useState<string | null>(null), [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  async function change(f: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await f(); } catch (e) { setError(tError(await errorCode(e))); } finally { reload(); setBusy(false); }
  }
  const connect = () => change(async () => {
    const r = await supabase.rpc("instinct_connect", { p_policy_version: POLICY_VERSION });
    if (r.error) throw r.error;
    setKey(r.data as string); setCopied(false);
  });
  const disconnect = () => change(async () => {
    const r = await supabase.rpc("instinct_disconnect");
    if (r.error) throw r.error;
    setKey(null); setAgreed(false);
    await callFunction("instinct", {}); // audio that still waits to be sent is deleted now
  });
  return (
    <Screen edges={["top", "bottom"]}>
      <Header title={t("instinct")} onBack={() => router.canGoBack() ? router.back() : router.replace("/")} />
      <T tone="soft">{t("instinctInfo")}</T>
      <Note tone="warn" text={t("instinctWarn")} />
      <Note text={error ?? (loadError ? tError(loadError) : null)} />
      {loading ? <Loading /> : link ? (
        <>
          {key ? (
            <Card>
              <T bold>{t("instinctKey")}</T><T size="small" selectable style={{ writingDirection: "ltr", textAlign: "left" }}>{key}</T>
              <Button kind="quiet" icon={copied ? "checkmark" : "copy-outline"} label={copied ? t("copied") : t("copy")} onPress={async () => { await Clipboard.setStringAsync(key); setCopied(true); }} />
              <T size="small" tone="soft">{t("instinctKeyInfo")}</T>
            </Card>
          ) : null}
          {link.last_seen_at ? <T tone={sending(link) ? "good" : "soft"}>{`${t("instinctSeen")}: ${formatDate(link.last_seen_at, lang)} ${formatTime(link.last_seen_at, lang)}`}</T> : <T tone="soft">{t("instinctNever")}</T>}
          {link.last_seen_at && !sending(link) ? <Note tone="warn" text={t("instinctQuiet")} /> : null}
          <Button kind="quiet" label={t("instinctNew")} busy={busy} onPress={connect} />
          <Button kind="danger" label={t("instinctOff")} busy={busy} onPress={disconnect} />
        </>
      ) : (
        <>
          <Toggle label={t("instinctAgree")} value={agreed} onChange={setAgreed} />
          <Button label={t("instinctOn")} busy={busy} disabled={!agreed || Boolean(loadError)} onPress={connect} />
        </>
      )}
    </Screen>
  );
}
