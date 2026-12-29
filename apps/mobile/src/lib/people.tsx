import { View } from "react-native";
import { useT } from "./i18n";
import { Choice, T } from "./ui";

export type People = "auto" | "2" | "3" | "4" | "5" | "6";
/** Knowing how many people talk makes telling them apart much more reliable than counting voices. */
export function PeopleChoice({ value, onChange }: { value: People; onChange: (v: People) => void }) {
  const { t } = useT();
  return (
    <View style={{ gap: 6 }}>
      <Choice label={t("people")} value={value} onChange={onChange} options={(["auto", "2", "3", "4", "5", "6"] as const).map((v) => ({ value: v, label: v === "auto" ? t("autoShort") : v }))} />
      <T size="small" tone="soft">{t("peopleInfo")}</T>
    </View>
  );
}
