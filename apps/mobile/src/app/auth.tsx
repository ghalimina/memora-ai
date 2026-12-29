// Where the links in our emails open the app. Also where the app lands when it has no other screen to show,
// so it always moves on to the right first screen.
import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useT } from "@/lib/i18n";
import { useApp } from "@/lib/session";
import { errorCode, supabase } from "@/lib/supabase";
import { Button, Loading, Note, Screen } from "@/lib/ui";

export default function Auth() {
  const { code, error_description } = useLocalSearchParams<{ code?: string; error_description?: string }>();
  const { t, tError } = useT(), { user, recovering, consented } = useApp();
  const [error, setError] = useState<string | null>(error_description ? "internal" : null), [used, setUsed] = useState(false);
  const home = !user ? "/welcome" : recovering ? "/new-password" : consented ? "/" : "/consent";
  useEffect(() => {
    if (code) supabase.auth.exchangeCodeForSession(code).then(async (r) => { if (r.error) setError(await errorCode(r.error)); setUsed(true); });
  }, [code]);
  useEffect(() => { if (!error && (!code || used)) router.replace(home); }, [home, error, used, code]);
  return <Screen>{error ? <><Note text={tError(error)} /><Button label={t("ok")} onPress={() => { setError(null); setUsed(true); }} /></> : <Loading />}</Screen>;
}
