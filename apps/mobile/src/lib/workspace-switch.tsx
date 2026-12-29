import { useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useT } from "./i18n";
import { useApp, type Workspace } from "./session";
import { Button, C, Icon, S, Sheet, T } from "./ui";

export function useWorkspaceName() {
  const { t } = useT();
  return (w: Workspace | null) => (!w ? "" : w.kind === "personal" ? t("personal") : w.name);
}

/** Always visible at the top, so it is never in doubt whose memories these are. */
export function WorkspaceSwitch() {
  const { t } = useT(), { workspace, workspaces, choose } = useApp(), nameOf = useWorkspaceName();
  const [open, setOpen] = useState(false);
  const icon = (w: Workspace | null) => (w?.kind === "business" ? "briefcase-outline" : "person-outline");
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t("workspace")}: ${nameOf(workspace)}`} onPress={() => setOpen(true)}
        style={({ pressed }) => [S.row, S.outline, { gap: 8, minHeight: 44, borderRadius: 22, paddingHorizontal: 14, maxWidth: 190 }, pressed && { backgroundColor: C.raised }]}>
        <Icon name={icon(workspace)} size={18} color={C.accent} /><T size="small" bold numberOfLines={1} style={{ flexShrink: 1 }}>{nameOf(workspace)}</T><Icon name="chevron-down" size={16} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("workspace")}>
        {workspaces.map((w) => (
          <Pressable key={w.id} accessibilityRole="radio" accessibilityState={{ checked: w.id === workspace?.id }} accessibilityLabel={nameOf(w)} onPress={() => { choose(w.id); setOpen(false); }} style={[S.row, S.card, { backgroundColor: C.raised }, w.id === workspace?.id && { borderColor: C.accent }]}>
            <Icon name={icon(w)} color={C.accent} /><View style={{ flex: 1 }}><T>{nameOf(w)}</T></View>{w.id === workspace?.id ? <Icon name="checkmark" color={C.accent} /> : null}
          </Pressable>
        ))}
        <T size="small" tone="soft">{t("workspacesInfo")}</T>
        <Button kind="link" label={t("newWorkspace")} onPress={() => { setOpen(false); router.push("/workspaces"); }} />
      </Sheet>
    </>
  );
}
