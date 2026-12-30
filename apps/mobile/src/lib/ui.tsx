import { useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextProps, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { clock, facts, useT } from "./i18n";

export const C = { bg: "#0c1018", card: "#151b27", raised: "#1d2535", line: "#2a3347", text: "#eef1f8", soft: "#a9b3c7", accent: "#8b8cf8", onAccent: "#0c1018", bad: "#ff9a9a", good: "#7fd6a8", warn: "#f3c677", rec: "#ff6b6b" };
export type IconName = ComponentProps<typeof Ionicons>["name"];

const SIZES = { title: { fontSize: 28, lineHeight: 38, fontWeight: "700" }, heading: { fontSize: 19, lineHeight: 28, fontWeight: "600" }, body: { fontSize: 16, lineHeight: 25 }, small: { fontSize: 14, lineHeight: 21 } } as const;
type Tone = "text" | "soft" | "accent" | "bad" | "good" | "warn" | "onAccent";

/** Text in the app's own language. `content` is for what people said, whose direction follows its own letters. */
export function T({ size = "body", tone = "text", bold, content, style, ...p }: TextProps & { size?: keyof typeof SIZES; tone?: Tone; bold?: boolean; content?: string }) {
  const { rtl } = useT();
  const right = content === undefined ? rtl : isRtl(content, rtl);
  return <Text {...p} style={[SIZES[size], { color: C[tone], writingDirection: right ? "rtl" : "ltr", textAlign: right === rtl ? "auto" : right ? "right" : "left" }, bold && { fontWeight: "600" }, style]}>{content ?? p.children}</Text>;
}
export function isRtl(s: string, otherwise: boolean) {
  const first = /[A-Za-z\u0600-\u06FF]/.exec(s)?.[0];
  return first ? first > "z" : otherwise;
}

export function Icon({ name, size = 22, color = C.soft }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} accessible={false} />;
}

/** Keeps its content above the keyboard. Android no longer moves the screen by itself, so without this the keyboard covers what is being typed. */
export function KeyboardRoom({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const view = useRef<ComponentRef<typeof View>>(null), keyboardTop = useRef<number | null>(null), [covered, setCovered] = useState(0);
  const measure = () => {
    if (keyboardTop.current === null) return setCovered(0);
    view.current?.measureInWindow((_x, y, _width, height) => { if (keyboardTop.current !== null) setCovered(Math.max(0, Math.round(y + height - keyboardTop.current))); });
  };
  useEffect(() => {
    if (Platform.OS === "web") return;
    const [show, hide] = Platform.OS === "ios" ? ["keyboardWillShow", "keyboardWillHide"] as const : ["keyboardDidShow", "keyboardDidHide"] as const;
    const listeners = [Keyboard.addListener(show, (e) => { keyboardTop.current = e.endCoordinates.screenY; measure(); }), Keyboard.addListener(hide, () => { keyboardTop.current = null; measure(); })];
    return () => listeners.forEach((l) => l.remove());
  }, []);
  return <View ref={view} onLayout={measure} collapsable={false} style={[{ flex: 1 }, style]}><View style={{ flex: 1, paddingBottom: covered }}>{children}</View></View>;
}

export function Screen({ children, scroll = true, edges = ["top"], footer, style }: { children: ReactNode; scroll?: boolean; edges?: ("top" | "bottom")[]; footer?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <KeyboardRoom style={{ backgroundColor: C.bg }}><SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: C.bg }}>
      {scroll
        ? <ScrollView contentContainerStyle={[{ padding: 20, paddingBottom: 40, gap: 16 }, style]} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        : <View style={[{ flex: 1 }, style]}>{children}</View>}
      {footer}
    </SafeAreaView></KeyboardRoom>
  );
}

export function Button({ label, onPress, kind = "main", icon, busy, disabled, style }: { label: string; onPress: () => unknown; kind?: "main" | "quiet" | "danger" | "link"; icon?: IconName; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const color = kind === "main" ? C.onAccent : kind === "danger" ? C.bad : kind === "link" ? C.accent : C.text;
  const off = busy || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, busy }} disabled={off} onPress={() => void onPress()}
      style={({ pressed }) => [S.button, kind === "main" && { backgroundColor: C.accent }, kind === "quiet" && S.outline, kind === "danger" && S.outline, kind === "link" && { minHeight: 44, paddingHorizontal: 4 }, (pressed || off) && { opacity: off ? 0.5 : 0.75 }, style]}>
      {busy ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} size={20} color={color} /> : null}
      <Text style={{ color, fontSize: 16, lineHeight: 24, fontWeight: kind === "link" ? "500" : "600", flexShrink: 1, textAlign: "center" }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ name, label, onPress, color = C.text, size }: { name: IconName; label: string; onPress: () => unknown; color?: string; size?: number }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => void onPress()} style={({ pressed }) => [S.icon, pressed && { backgroundColor: C.raised }]}><Icon name={name} color={color} size={size} /></Pressable>;
}

export function Card({ children, onPress, label, style }: { children: ReactNode; onPress?: () => void; label?: string; style?: StyleProp<ViewStyle> }) {
  if (!onPress) return <View style={[S.card, style]}>{children}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [S.card, pressed && { backgroundColor: C.raised }, style]}>{children}</Pressable>;
}

export function Field({ label, hint, style, ...p }: TextInputProps & { label: string; hint?: string }) {
  const { rtl } = useT();
  const [focused, setFocused] = useState(false);
  const right = isRtl(String(p.value ?? ""), rtl && !p.keyboardType && !p.secureTextEntry);
  return (
    <View style={{ gap: 6 }}>
      <T size="small" tone="soft">{label}</T>
      <TextInput accessibilityLabel={label} placeholderTextColor={C.soft} {...p} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={[S.input, { textAlign: right ? "right" : "left", writingDirection: right ? "rtl" : "ltr" }, focused && { borderColor: C.accent }, style]} />
      {hint ? <T size="small" tone="soft">{hint}</T> : null}
    </View>
  );
}

export function Toggle({ label, info, value, onChange }: { label: string; info?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={[S.card, S.row, value && { borderColor: C.accent }]}>
      <Icon name={value ? "checkbox" : "square-outline"} size={26} color={value ? C.accent : C.soft} />
      <View style={{ flex: 1 }}><T>{label}</T>{info ? <T size="small" tone="soft">{info}</T> : null}</View>
    </Pressable>
  );
}

export function Choice<V extends string>({ label, options, value, onChange }: { label?: string; options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={{ gap: 8 }}>
      {label ? <T size="small" tone="soft">{label}</T> : null}
      <View accessibilityRole="radiogroup" style={S.choices}>
        {options.map((o) => (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: o.value === value }} accessibilityLabel={o.label} onPress={() => onChange(o.value)} style={[S.choice, o.value === value && { backgroundColor: C.raised }]}>
            <T size="small" bold={o.value === value} tone={o.value === value ? "text" : "soft"} style={{ textAlign: "center" }}>{o.label}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function Note({ text, tone = "bad" }: { text?: string | null; tone?: "bad" | "good" | "warn" | "soft" }) {
  return text ? <T accessibilityRole="alert" accessibilityLiveRegion="polite" tone={tone}>{text}</T> : null;
}

export function Empty({ icon, title, info, children }: { icon: IconName; title: string; info?: string; children?: ReactNode }) {
  return <View style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 12, gap: 8 }}><Icon name={icon} size={36} color={C.accent} /><T size="heading" style={{ textAlign: "center" }}>{title}</T>{info ? <T tone="soft" style={{ textAlign: "center" }}>{info}</T> : null}{children}</View>;
}

export function Loading() {
  const { t } = useT();
  return <View style={{ padding: 40 }}><ActivityIndicator color={C.accent} accessibilityLabel={t("loading")} /></View>;
}

/** What was really said: the sentence, and where it is in the conversation. */
export function Quote({ text, where, ms, onPress }: { text: string; where?: string; ms: number; onPress: () => void }) {
  const { rtl, t } = useT();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${t("source")}: ${text}`} onPress={onPress} style={({ pressed }) => [S.quote, pressed && { opacity: 0.7 }]}>
      <T size="small" tone="soft" content={text} numberOfLines={3} />
      <View style={[S.row, { gap: 6 }]}><Icon name="play-skip-forward-outline" size={14} color={C.accent} /><Text style={{ color: C.accent, fontSize: 13, writingDirection: rtl ? "rtl" : "ltr" }} numberOfLines={1}>{facts(clock(ms), where)}</Text></View>
    </Pressable>
  );
}

export function Header({ title, onBack, children }: { title?: string; onBack?: () => void; children?: ReactNode }) {
  const { t, rtl } = useT();
  return (
    <View style={[S.row, { minHeight: 44, marginBottom: 4 }]}>
      {onBack ? <IconButton name={rtl ? "chevron-forward" : "chevron-back"} label={t("back")} onPress={onBack} /> : null}
      <T size={onBack ? "heading" : "title"} accessibilityRole="header" style={{ flex: 1 }}>{title}</T>
      {children}
    </View>
  );
}

/** A panel from the bottom for confirming or typing one thing. The same on every platform. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { t } = useT();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}><KeyboardRoom>
      <Pressable accessibilityLabel={t("cancel")} style={{ flex: 1, backgroundColor: "#000a" }} onPress={onClose} />
      <SafeAreaView edges={["bottom"]} style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "85%", flexShrink: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14 }}><T size="heading" accessibilityRole="header">{title}</T>{children}</ScrollView>
      </SafeAreaView>
    </KeyboardRoom></Modal>
  );
}
export function Confirm({ open, onClose, title, info, action, onConfirm, disabled, children }: { open: boolean; onClose: () => void; title: string; info?: string; action: string; onConfirm: () => Promise<unknown> | unknown; disabled?: boolean; children?: ReactNode }) {
  const { t, tError } = useT();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {info ? <T tone="soft">{info}</T> : null}
      {children}
      <Note text={error} />
      <Button kind="danger" label={action} busy={busy} disabled={disabled} onPress={async () => { setBusy(true); setError(null); try { await onConfirm(); onClose(); } catch (e: any) { setError(tError(e?.code ?? "internal")); } finally { setBusy(false); } }} />
      <Button kind="quiet" label={t("cancel")} onPress={onClose} />
    </Sheet>
  );
}

export const S = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, paddingHorizontal: 18, borderRadius: 14 },
  outline: { borderWidth: 1, borderColor: C.line },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 16, gap: 6 },
  input: { minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.text, fontSize: 16, paddingHorizontal: 14, paddingVertical: 12 },
  choices: { flexDirection: "row", backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 4 },
  choice: { flex: 1, minHeight: 44, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  quote: { borderStartWidth: 3, borderStartColor: C.accent, paddingStart: 12, paddingVertical: 4, gap: 4 },
});
