import { useState } from "react";
import type { ReactNode } from "react";
import {
  ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, font, radius, shadow, space } from "../theme";
import { STATUS_LABEL } from "../types";
import type { VerificationStatus } from "../types";
import { pickPhotos } from "../lib/media";
import { useToast } from "../context/Toast";

type IconName = keyof typeof Ionicons.glyphMap;

// ---------- layout ----------
/** Safe-area, keyboard-aware, scrollable screen. `footer` is pinned above the keyboard. */
export function Screen({ children, scroll = true, footer, bottomEdge = true, style, refresh }: { children: ReactNode; scroll?: boolean; footer?: ReactNode; bottomEdge?: boolean; style?: StyleProp<ViewStyle>; refresh?: { refreshing: boolean; onRefresh: () => void } }) {
  const body = scroll ? (
    <ScrollView contentContainerStyle={[styles.screenPad, style]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
      refreshControl={refresh ? <RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} colors={[colors.blue]} /> : undefined}>{children}</ScrollView>
  ) : <View style={[styles.screenPad, { flex: 1 }, style]}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={bottomEdge ? ["bottom", "left", "right"] : ["left", "right"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {body}
        {footer && <View style={styles.footer}>{footer}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export const Stack = ({ children, gap = space.lg, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) => <View style={[{ gap }, style]}>{children}</View>;
export const Row = ({ children, gap = space.sm, style, between, wrap = true }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; between?: boolean; wrap?: boolean }) => (
  <View style={[{ flexDirection: "row", alignItems: "center", gap, flexWrap: wrap ? "wrap" : "nowrap" }, between && { justifyContent: "space-between" }, style]}>{children}</View>
);

export function Card({ children, style, flat }: { children: ReactNode; style?: StyleProp<ViewStyle>; flat?: boolean }) {
  return <View style={[styles.card, !flat && shadow, style]}>{children}</View>;
}

// ---------- text ----------
export const H1 = ({ children }: { children: ReactNode }) => <Text style={styles.h1} accessibilityRole="header">{children}</Text>;
export const H2 = ({ children }: { children: ReactNode }) => <Text style={styles.h2} accessibilityRole="header">{children}</Text>;
export const Body = ({ children, muted, small, bold, style }: { children: ReactNode; muted?: boolean; small?: boolean; bold?: boolean; style?: StyleProp<import("react-native").TextStyle> }) => (
  <Text style={[{ fontSize: small ? font.sm : font.md, color: muted ? colors.muted : colors.ink, lineHeight: small ? 20 : 23 }, bold && { fontWeight: "700" }, style]}>{children}</Text>
);

// ---------- buttons ----------
type Variant = "primary" | "cta" | "ghost" | "danger" | "success";
export function Button({ title, onPress, variant = "primary", loading, disabled, icon, style, small }: { title: string; onPress?: () => void; variant?: Variant; loading?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const v = {
    primary: { bg: colors.blue, fg: "#fff", bd: colors.blue },
    cta: { bg: colors.orange, fg: colors.ink, bd: colors.orange }, // charcoal text keeps contrast on orange
    ghost: { bg: "#fff", fg: colors.blue, bd: colors.blue },
    danger: { bg: "#fff", fg: colors.red, bd: colors.red },
    success: { bg: colors.green, fg: "#fff", bd: colors.green }, // availability only
  }[variant];
  const off = disabled || loading;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!loading }} disabled={off} onPress={onPress}
      android_ripple={{ color: "rgba(0,0,0,.12)" }}
      style={({ pressed }) => [styles.btn, { backgroundColor: v.bg, borderColor: v.bd, minHeight: small ? 44 : 52, opacity: off ? 0.55 : pressed ? 0.88 : 1 }, style]}>
      {loading ? <ActivityIndicator color={v.fg} /> : icon ? <Ionicons name={icon} size={20} color={v.fg} /> : null}
      <Text style={{ color: v.fg, fontWeight: "700", fontSize: font.md }}>{title}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, color = colors.muted }: { icon: IconName; onPress: () => void; label: string; color?: string }) {
  return <Pressable accessibilityLabel={label} accessibilityRole="button" onPress={onPress} hitSlop={8} style={{ padding: 8 }}><Ionicons name={icon} size={22} color={color} /></Pressable>;
}

// ---------- form fields ----------
function FieldShell({ label, error, hint, optional, required, children }: { label: string; error?: string; hint?: string; optional?: boolean; required?: boolean; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}{optional && <Text style={styles.opt}> (optional)</Text>}{required && <Text style={styles.req} accessibilityLabel="required"> *</Text>}</Text>
      {children}
      {hint && !error ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? <Text style={styles.err} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
}

export function TextField(p: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; optional?: boolean; required?: boolean; keyboard?: "default" | "numeric" | "phone-pad" | "email-address"; secure?: boolean; maxLength?: number; placeholder?: string; prefix?: string; multiline?: boolean; lines?: number; autoComplete?: "name" | "email" | "new-password" | "current-password" | "tel" | "off" }) {
  const [focus, setFocus] = useState(false);
  return (
    <FieldShell label={p.label} error={p.error} hint={p.hint} optional={p.optional} required={p.required}>
      <View style={{ flexDirection: "row" }}>
        {p.prefix ? <View style={styles.prefix}><Text style={{ fontWeight: "700", color: colors.ink }}>{p.prefix}</Text></View> : null}
        <TextInput
          accessibilityLabel={p.label} value={p.value} onChangeText={p.onChange} keyboardType={p.keyboard ?? "default"} secureTextEntry={p.secure}
          maxLength={p.maxLength} placeholder={p.placeholder} placeholderTextColor="#8A97A3" multiline={p.multiline} numberOfLines={p.lines}
          autoComplete={p.autoComplete} autoCapitalize={p.secure || p.keyboard === "email-address" ? "none" : "sentences"} autoCorrect={false}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} textAlignVertical={p.multiline ? "top" : "center"}
          style={[styles.input, p.prefix ? { borderTopLeftRadius: 0, borderBottomLeftRadius: 0, flex: 1 } : { flex: 1 }, p.multiline && { minHeight: 24 * (p.lines ?? 3) + 24 }, focus && { borderColor: colors.blue }, !!p.error && { borderColor: colors.red }]}
        />
      </View>
    </FieldShell>
  );
}

/** Native-feeling bottom-sheet picker (avoids web <select>). */
export function SelectField(p: { label: string; value: string; onChange: (v: string) => void; options: string[]; error?: string; optional?: boolean; required?: boolean; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <FieldShell label={p.label} error={p.error} optional={p.optional} required={p.required}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${p.label}: ${p.value || "not chosen"}`} onPress={() => setOpen(true)} style={[styles.input, { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, !!p.error && { borderColor: colors.red }]}>
        <Text style={{ fontSize: font.md, color: p.value ? colors.ink : "#8A97A3" }}>{p.value || p.placeholder || "Select..."}</Text>
        <Ionicons name="chevron-down" size={20} color={colors.muted} />
      </Pressable>
      <Sheet visible={open} title={p.label} onClose={() => setOpen(false)}>
        <FlatList data={p.options} keyExtractor={(o) => o} style={{ maxHeight: 380 }} renderItem={({ item }) => (
          <Pressable onPress={() => { p.onChange(item); setOpen(false); }} style={styles.opt2} accessibilityRole="button">
            <Text style={{ fontSize: font.md, color: colors.ink, flex: 1, fontWeight: item === p.value ? "700" : "400" }}>{item}</Text>
            {item === p.value && <Ionicons name="checkmark" size={20} color={colors.blue} />}
          </Pressable>
        )} />
      </Sheet>
    </FieldShell>
  );
}

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <SafeAreaView edges={["bottom"]} style={styles.sheet}>
        <Row between wrap={false} style={{ marginBottom: space.sm }}><H2>{title}</H2><IconButton icon="close" label="Close" onPress={onClose} /></Row>
        {children}
      </SafeAreaView>
    </Modal>
  );
}

/** Full-height sheet for longer forms; keyboard-aware. */
export function FullSheet({ visible, title, onClose, children, footer }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <Row between wrap={false} style={{ padding: space.lg, backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: colors.line }}><H2>{title}</H2><IconButton icon="close" label="Close" onPress={onClose} /></Row>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={styles.screenPad} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          {footer && <View style={styles.footer}>{footer}</View>}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function SwitchRow({ title, desc, value, onChange, disabled }: { title: string; desc?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row between wrap={false} style={{ paddingVertical: space.sm }}>
      <View style={{ flex: 1 }}><Text style={{ fontSize: font.md, fontWeight: "700", color: colors.ink }}>{title}</Text>{desc ? <Text style={styles.hint}>{desc}</Text> : null}</View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={title} trackColor={{ false: "#9AA8B4", true: colors.green }} thumbColor="#fff" />
    </Row>
  );
}

export function Chips({ options, value, onChange }: { options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <Pressable key={o} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
            style={[styles.chip, on && { backgroundColor: colors.blue, borderColor: colors.blue }]}>
            {on && <Ionicons name="checkmark" size={14} color="#fff" />}
            <Text style={{ color: on ? "#fff" : colors.ink, fontWeight: "600" }}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Single-choice chips. */
export function ChoiceChips({ options, value, onChange, format }: { options: (string | number)[]; value: string | number; onChange: (v: never) => void; format?: (o: never) => string }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable key={String(o)} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => (onChange as (v: unknown) => void)(o)} style={[styles.chip, on && { backgroundColor: colors.blue, borderColor: colors.blue }]}>
            <Text style={{ color: on ? "#fff" : colors.ink, fontWeight: "600" }}>{format ? format(o as never) : String(o)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const LabelBlock = ({ label, error, children, hint, required }: { label: string; error?: string; hint?: string; required?: boolean; children: ReactNode }) => <FieldShell label={label} error={error} hint={hint} required={required}>{children}</FieldShell>;

// ---------- feedback ----------
const TONE: Record<string, { bg: string; fg: string }> = {
  grey: { bg: colors.greySoft, fg: "#3E4C59" }, blue: { bg: colors.blueSoft, fg: colors.blueDark }, green: { bg: colors.greenSoft, fg: colors.green },
  red: { bg: colors.redSoft, fg: colors.red }, orange: { bg: colors.orangeSoft, fg: "#9A4A00" },
};
export function Badge({ children, tone = "grey" }: { children: ReactNode; tone?: keyof typeof TONE }) {
  return <View style={{ backgroundColor: TONE[tone].bg, paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, alignSelf: "flex-start" }}><Text style={{ color: TONE[tone].fg, fontWeight: "700", fontSize: font.xs + 1 }}>{children}</Text></View>;
}
const STATUS_TONE: Record<VerificationStatus, string> = { profile_incomplete: "grey", verification_pending: "blue", approved: "green", rejected: "red", additional_info_required: "orange" };
export const StatusBadge = ({ status }: { status: VerificationStatus }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;

export function Notice({ tone = "blue", title, children }: { tone?: "blue" | "orange" | "red" | "green"; title?: string; children: ReactNode }) {
  const c = { blue: colors.blue, orange: colors.orange, red: colors.red, green: colors.green }[tone];
  const bg = { blue: colors.blueSoft, orange: colors.orangeSoft, red: colors.redSoft, green: colors.greenSoft }[tone];
  // A sentence with a value in it ("Your profile is {status}.") arrives as an array of pieces, not one string.
  const isText = [children].flat().every((x) => typeof x === "string" || typeof x === "number");
  return (
    <View style={{ backgroundColor: bg, borderLeftWidth: 5, borderLeftColor: c, padding: space.md, borderRadius: radius.md, gap: 2 }} accessibilityRole="alert">
      {title ? <Text style={{ fontWeight: "800", color: colors.ink, fontSize: font.md }}>{title}</Text> : null}
      {isText ? <Text style={{ color: colors.ink, fontSize: font.sm + 1, lineHeight: 21 }}>{children}</Text> : children}
    </View>
  );
}

export function Spinner({ label = "Loading..." }: { label?: string }) {
  return <View style={{ alignItems: "center", gap: space.sm, padding: space.xl * 2 }}><ActivityIndicator size="large" color={colors.blue} /><Text style={{ color: colors.muted }}>{label}</Text></View>;
}

export function Empty({ icon = "file-tray-outline", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <View style={{ alignItems: "center", padding: space.xl, gap: 6 }}>
      <Ionicons name={icon} size={44} color={colors.blue} style={{ opacity: 0.7 }} />
      <Text style={{ fontSize: font.lg, fontWeight: "800", color: colors.ink, textAlign: "center" }}>{title}</Text>
      {children ? <Text style={{ color: colors.muted, textAlign: "center", lineHeight: 22 }}>{children}</Text> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <Card><Empty icon="cloud-offline-outline" title="Something went wrong">{message}</Empty><Button title="Try again" variant="ghost" onPress={onRetry} /></Card>;
}

export function Stat({ icon, label, value, tone = "blue" }: { icon: IconName; label: string; value: ReactNode; tone?: "blue" | "orange" | "green" | "grey" }) {
  const t = { blue: [colors.blueSoft, colors.blue], orange: [colors.orangeSoft, "#B45A0C"], green: [colors.greenSoft, colors.green], grey: [colors.greySoft, "#3E4C59"] }[tone];
  return (
    <Card style={{ flexBasis: "47%", flexGrow: 1, gap: space.sm, padding: space.md }}>
      <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: t[0], alignItems: "center", justifyContent: "center" }}><Ionicons name={icon} size={22} color={t[1]} /></View>
      <Text style={{ fontSize: font.xl, fontWeight: "800", color: colors.ink }}>{value}</Text>
      <Text style={{ fontSize: font.xs + 1, color: colors.muted }}>{label}</Text>
    </Card>
  );
}

// ---------- photos ----------
/** Renders a stored photo. `sample:` values are clearly-labelled demo placeholders. */
export function PhotoThumb({ uri, size = 88, round, onPress }: { uri: string; size?: number; round?: boolean; onPress?: () => void }) {
  const r = round ? size / 2 : radius.md;
  if (uri.startsWith("sample:")) {
    const [, label, colour] = uri.split(":");
    return (
      <Pressable onPress={onPress} style={{ width: size, height: size * 0.75, borderRadius: r, backgroundColor: colour, alignItems: "center", justifyContent: "center", padding: 4 }} accessibilityLabel={`Sample photo: ${label}`}>
        <Text style={{ color: "#fff", fontSize: 10, fontWeight: "800" }}>SAMPLE PHOTO</Text>
        <Text style={{ color: "#fff", fontSize: 11, textAlign: "center" }} numberOfLines={2}>{label}</Text>
      </Pressable>
    );
  }
  return <Pressable onPress={onPress}><Image source={{ uri }} style={{ width: size, height: round ? size : size * 0.75, borderRadius: r, backgroundColor: colors.line }} accessibilityLabel="Photo" /></Pressable>;
}

export function PhotoGallery({ uris }: { uris: string[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!uris.length) return <Text style={styles.hint}>No photographs uploaded.</Text>;
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>{uris.map((u, i) => <PhotoThumb key={i} uri={u} onPress={() => setOpen(u)} />)}</View>
      <Modal visible={!!open} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,.9)", alignItems: "center", justifyContent: "center", padding: space.lg }} onPress={() => setOpen(null)}>
          {open && (open.startsWith("sample:") ? <PhotoThumb uri={open} size={300} /> : <Image source={{ uri: open }} style={{ width: "100%", height: "80%" }} resizeMode="contain" />)}
        </Pressable>
      </Modal>
    </>
  );
}

/** Camera / gallery uploader. Permissions are requested only when the user taps. */
export function PhotoPicker({ label, values, onChange, max = 1, error, hint, optional, required, round }: { label: string; values: string[]; onChange: (v: string[]) => void; max?: number; error?: string; hint?: string; optional?: boolean; required?: boolean; round?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const size = round ? 104 : 92;
  const pick = async (source: "camera" | "gallery") => {
    setMenu(false);
    setBusy(true);
    try {
      const got = await pickPhotos(source, max === 1 ? 1 : max - values.length);
      if (got.length) onChange(max === 1 ? got.slice(0, 1) : [...values, ...got]);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const canAdd = max === 1 ? values.length === 0 : values.length < max;
  return (
    <FieldShell label={label} error={error} hint={hint} optional={optional} required={required}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {values.map((v, i) => (
          <View key={i}>
            <PhotoThumb uri={v} size={size} round={round} />
            <Pressable accessibilityLabel="Remove photo" onPress={() => onChange(values.filter((_, j) => j !== i))} style={styles.photoX}><Ionicons name="close" size={14} color="#fff" /></Pressable>
          </View>
        ))}
        {canAdd && (
          <Pressable accessibilityRole="button" accessibilityLabel={`Add photo: ${label}`} onPress={() => setMenu(true)} disabled={busy}
            style={{ width: size, height: round ? size : size * 0.75, borderRadius: round ? size / 2 : radius.md, borderWidth: 2, borderStyle: "dashed", borderColor: error ? colors.red : colors.blue, backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center", gap: 2 }}>
            {busy ? <ActivityIndicator color={colors.blue} /> : <Ionicons name="camera" size={24} color={colors.blue} />}
            <Text style={{ color: colors.blue, fontWeight: "700", fontSize: font.xs }}>{busy ? "Adding..." : "Add photo"}</Text>
          </Pressable>
        )}
      </View>
      <Sheet visible={menu} title="Add a photo" onClose={() => setMenu(false)}>
        <Stack gap={space.sm}>
          <Button title="Take a photo with camera" icon="camera" onPress={() => pick("camera")} />
          <Button title="Choose from gallery" icon="images" variant="ghost" onPress={() => pick("gallery")} />
        </Stack>
      </Sheet>
    </FieldShell>
  );
}

/** Whether a mechanic can tap-to-call: uses the system dialer, no permission needed. */
export const styles = StyleSheet.create({
  screenPad: { padding: space.lg, gap: space.lg, paddingBottom: space.xl * 2 },
  footer: { padding: space.md, backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: colors.line, flexDirection: "row", gap: space.sm },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: colors.line, gap: space.sm },
  h1: { fontSize: font.xxl - 4, fontWeight: "800", color: colors.ink, letterSpacing: -0.3 },
  h2: { fontSize: font.lg + 1, fontWeight: "800", color: colors.ink },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: radius.md, borderWidth: 2, paddingHorizontal: space.lg, flexGrow: 1 },
  label: { fontSize: font.sm + 1, fontWeight: "700", color: colors.ink },
  opt: { fontWeight: "400", color: colors.muted },
  req: { fontWeight: "800", color: colors.red },
  hint: { fontSize: font.sm - 1, color: colors.muted, lineHeight: 18 },
  err: { fontSize: font.sm, color: colors.red, fontWeight: "600" },
  input: { minHeight: 50, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10, fontSize: font.md, color: colors.ink, backgroundColor: "#fff" },
  prefix: { minHeight: 50, paddingHorizontal: 12, justifyContent: "center", backgroundColor: colors.blueSoft, borderWidth: 1.5, borderRightWidth: 0, borderColor: colors.border, borderTopLeftRadius: radius.md, borderBottomLeftRadius: radius.md },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: "#fff" },
  backdrop: { flex: 1, backgroundColor: "rgba(31,41,51,.5)" },
  sheet: { backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: space.lg },
  opt2: { flexDirection: "row", alignItems: "center", minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.line },
  photoX: { position: "absolute", top: 4, right: 4, width: 26, height: 26, borderRadius: 13, backgroundColor: "rgba(31,41,51,.85)", alignItems: "center", justifyContent: "center" },
});
