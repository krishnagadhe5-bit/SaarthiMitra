import React, { useEffect, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Image, type ImageStyle, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, type StyleProp, StyleSheet, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native';
import { Alert, Text } from './T';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, font, radius, shadow, spacing, touch } from '../constants/theme';
import type { IconName, Option } from '../constants/options';
import { toneColors, toneOf, type Tone } from '../utils/format';
import { useApp } from '../context/AppContext';
import { stepValue } from '../utils/counter';
import { downloadPhoto } from '../services/authPhoto';

export const Icon = MaterialCommunityIcons;

// ---------------- Layout ----------------
interface ScreenProps {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: Edge[];
  contentStyle?: StyleProp<ViewStyle>;
  footer?: React.ReactNode;
  /** Pass useFormScroll().scrollRef so focused fields can be scrolled into view. */
  scrollRef?: React.RefObject<ComponentRef<typeof ScrollView> | null>;
}

export function Screen({ children, scroll = true, refreshing, onRefresh, edges = ['left', 'right'], contentStyle, footer, scrollRef }: ScreenProps) {
  return (
    <SafeAreaView style={styles.screen} edges={edges}>
      <OfflineBanner />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {scroll ? (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.content, contentStyle]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, { flex: 1 }, contentStyle]}>{children}</View>
      )}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function OfflineBanner() {
  const { isOnline, t } = useApp();
  if (isOnline) return null;
  return (
    <View style={styles.offline} accessibilityRole="alert">
      <Icon name="wifi-off" size={18} color={colors.textInverse} />
      <Text style={styles.offlineText}>{t('offline')}</Text>
    </View>
  );
}

// ---------------- Typography ----------------
export const H1 = ({ children, style }: { children: React.ReactNode; style?: object }) => <Text style={[styles.h1, style]}>{children}</Text>;
export const H2 = ({ children, style }: { children: React.ReactNode; style?: object }) => <Text style={[styles.h2, style]}>{children}</Text>;
export const Body = ({ children, muted, style }: { children: React.ReactNode; muted?: boolean; style?: object }) => (
  <Text style={[styles.body, muted && { color: colors.textMuted }, style]}>{children}</Text>
);

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} hitSlop={12} accessibilityRole="button">
          <Text style={styles.sectionAction}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------- Buttons ----------------
type BtnVariant = 'primary' | 'secondary' | 'accent' | 'danger' | 'warning' | 'success' | 'ghost';
interface ButtonProps {
  title: string;
  onPress?: () => void;
  variant?: BtnVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}

const btnColors: Record<BtnVariant, { bg: string; fg: string; border?: string }> = {
  primary: { bg: colors.primary, fg: colors.onPrimary },
  secondary: { bg: colors.surface, fg: colors.primary, border: colors.primary },
  danger: { bg: colors.danger, fg: colors.textInverse },
  accent: { bg: colors.secondary, fg: colors.onSecondary },
  warning: { bg: colors.warning, fg: colors.textInverse },
  success: { bg: colors.success, fg: colors.textInverse },
  ghost: { bg: 'transparent', fg: colors.primary },
};

export function Button({ title, onPress, variant = 'primary', icon, loading, disabled, style, small }: ButtonProps) {
  const c = btnColors[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={off ? undefined : onPress}
      // `disabled` as well as accessibilityState: react-native-web only turns the prop into aria-disabled.
      disabled={!!off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: c.bg, borderColor: c.border ?? c.bg, borderWidth: c.border ? 2 : 0 },
        off && { opacity: 0.55 },
        pressed && !off && { opacity: 0.85 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={c.fg} /> : (
        <>
          {icon ? <Icon name={icon} size={small ? 18 : 22} color={c.fg} style={{ marginRight: 8 }} /> : null}
          <Text style={[styles.btnText, small && { fontSize: font.small }, { color: c.fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

/** Large red emergency button. */
export function SosButton({ title, onPress, loading, disabled }: { title: string; onPress: () => void; loading?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      onPress={disabled || loading ? undefined : onPress}
      disabled={!!(disabled || loading)}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={({ pressed }) => [styles.sos, (disabled || loading) && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.98 }] }]}
    >
      {loading ? <ActivityIndicator color={colors.textInverse} /> : (
        <>
          <Icon name="alarm-light" size={24} color={colors.textInverse} />
          <Text style={styles.sosText}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

// ---------------- Inputs ----------------
interface InputProps extends TextInputProps {
  label: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  prefix?: string;
}

export function Input({ label, error, hint, required, prefix, style, placeholder, onFocus, onBlur, ...rest }: InputProps) {
  const { tx } = useApp();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}><Text>{label}</Text>{required ? <Text style={{ color: colors.danger }}> *</Text> : null}</Text>
      <View style={[styles.inputWrap, focused && { borderColor: colors.primary }, !!error && { borderColor: colors.danger }]}>
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <TextInput placeholderTextColor={colors.textMuted} style={[styles.input, style]} accessibilityLabel={label} placeholder={placeholder ? tx(placeholder) : undefined}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }} onBlur={(e) => { setFocused(false); onBlur?.(e); }} {...rest} />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder }: { value: string; onChangeText: (s: string) => void; placeholder: string }) {
  const { tx } = useApp();
  return (
    <View style={styles.search}>
      <Icon name="magnify" size={22} color={colors.textMuted} />
      <TextInput value={value} onChangeText={onChangeText} placeholder={tx(placeholder)} placeholderTextColor={colors.textMuted}
        style={[styles.input, { paddingLeft: 8 }]} accessibilityLabel={placeholder} returnKeyType="search" />
      {value ? (
        <Pressable onPress={() => onChangeText('')} hitSlop={10} accessibilityLabel="Clear search">
          <Icon name="close" size={20} color={colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Chip selector (single or multi). */
export function ChipSelect<T extends string>({ label, options, value, onChange, multi, error, required }: {
  label?: string; options: Option<T>[]; value: T | T[] | null; onChange: (v: any) => void; multi?: boolean; error?: string | null; required?: boolean;
}) {
  const selected = (v: T) => (multi ? (value as T[] | null)?.includes(v) : value === v);
  const toggle = (v: T) => {
    if (!multi) return onChange(v);
    const cur = (value as T[] | null) ?? [];
    onChange(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  return (
    <View style={styles.field}>
      {label ? <Text style={styles.label}><Text>{label}</Text>{required ? <Text style={{ color: colors.danger }}> *</Text> : null}</Text> : null}
      <View style={styles.chips}>
        {options.map((o) => {
          const on = selected(o.value);
          return (
            <Pressable key={o.value} onPress={() => toggle(o.value)} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: !!on }}
              style={[styles.chip, on && styles.chipOn]}>
              {o.icon ? <Icon name={o.icon} size={18} color={on ? colors.primary : colors.textMuted} style={{ marginRight: 6 }} /> : null}
              <Text style={[styles.chipText, on && { fontWeight: '800', color: colors.primary }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/**
 * Counter with − / + buttons. Each tap changes the value by exactly 1 and never goes outside [min, max].
 * (Name kept as Stepper for existing callers.)
 */
export function Stepper({ label, value, onChange, min = 1, max = 20 }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const atMin = value <= min;
  const atMax = value >= max;
  return (
    <View style={styles.counter}>
      <Text style={styles.counterLabel}>{label}</Text>
      <View style={styles.counterControls}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${label}`} disabled={atMin} hitSlop={6} onPress={() => onChange(stepValue(value, -1, min, max))}
          style={({ pressed }) => [styles.stepBtn, atMin && { opacity: 0.4 }, pressed && { backgroundColor: colors.primaryLight }]}>
          <Icon name="minus" size={22} color={colors.primary} />
        </Pressable>
        <Text style={styles.stepValue} accessibilityLiveRegion="polite">{value}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${label}`} disabled={atMax} hitSlop={6} onPress={() => onChange(stepValue(value, 1, min, max))}
          style={({ pressed }) => [styles.stepBtn, atMax && { opacity: 0.4 }, pressed && { backgroundColor: colors.primaryLight }]}>
          <Icon name="plus" size={22} color={colors.primary} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Selection grid of equal-width options (optionally with icons): a consistent replacement for loose chips.
 * Selected options get a blue border, light-blue background and blue text/icon.
 */
export function OptionGrid<T extends string>({ label, options, value, onChange, columns = 2, multi, error, required }: {
  label?: string; options: Option<T>[]; value: T | T[] | null; onChange: (v: any) => void; columns?: 1 | 2 | 3; multi?: boolean; error?: string | null; required?: boolean;
}) {
  const selected = (v: T) => (multi ? (value as T[] | null)?.includes(v) : value === v);
  const toggle = (v: T) => {
    if (!multi) return onChange(v);
    const cur = (value as T[] | null) ?? [];
    onChange(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  const width = columns === 1 ? '100%' : columns === 2 ? '48%' : '31%';
  return (
    <View style={styles.field}>
      {label ? <Text style={styles.label}><Text>{label}</Text>{required ? <Text style={{ color: colors.danger }}> *</Text> : null}</Text> : null}
      <View style={styles.grid}>
        {options.map((o) => {
          const on = !!selected(o.value);
          return (
            <Pressable key={o.value} onPress={() => toggle(o.value)} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }}
              style={({ pressed }) => [styles.gridItem, { width }, on && styles.gridItemOn, pressed && { opacity: 0.85 }]}>
              {o.icon ? <Icon name={o.icon} size={22} color={on ? colors.primary : colors.textMuted} /> : null}
              <Text style={[styles.gridText, on && { color: colors.primary, fontWeight: '800' }]}>{o.label}</Text>
              {on ? <Icon name="check-circle" size={18} color={colors.primary} style={styles.gridCheck} /> : null}
            </Pressable>
          );
        })}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Toggle({ label, value, onChange, description }: { label: string; value: boolean; onChange: (v: boolean) => void; description?: string }) {
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} style={[styles.toggleRow]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.body}>{label}</Text>
        {description ? <Text style={styles.hint}>{description}</Text> : null}
      </View>
      <View style={[styles.switch, value && { backgroundColor: colors.success }]}>
        <View style={[styles.knob, value && { alignSelf: 'flex-end' }]} />
      </View>
    </Pressable>
  );
}

// ---------------- Display ----------------
export function Card({ children, style, onPress, tone }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; tone?: Tone }) {
  const border = tone ? { borderLeftWidth: 5, borderLeftColor: toneColors[tone].fg } : null;
  if (onPress) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.card, border, pressed && { opacity: 0.9 }, style]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, border, style]}>{children}</View>;
}

export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const c = toneColors[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]}>
      {icon ? <Icon name={icon} size={14} color={c.fg} style={{ marginRight: 4 }} /> : null}
      <Text style={[styles.badgeText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

export const StatusBadge = ({ status, label }: { status: string; label?: string }) => <Badge label={label || status.replace(/_/g, ' ')} tone={toneOf(status)} />;

/** Clear label for sample / demo / simulated data. */
export function SampleBadge({ text = 'Demo data' }: { text?: string }) {
  return <Badge label={text} tone="warning" icon="information-outline" />;
}

export function Notice({ tone = 'info', title, text, icon }: { tone?: Tone; title?: string; text: string; icon?: IconName }) {
  const c = toneColors[tone];
  return (
    <View style={[styles.notice, { backgroundColor: c.bg }]}>
      <Icon name={icon || (tone === 'danger' ? 'alert-circle' : tone === 'success' ? 'check-circle' : 'information-outline')} size={22} color={c.fg} />
      <View style={{ flex: 1, marginLeft: spacing.sm }}>
        {title ? <Text style={[styles.noticeTitle, { color: c.fg }]}>{title}</Text> : null}
        <Text style={[styles.noticeText, { color: c.fg }]}>{text}</Text>
      </View>
    </View>
  );
}

export function KeyValue({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <View style={styles.kv}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue}>{value === null || value === undefined || value === '' ? '—' : String(value)}</Text>
    </View>
  );
}

export function Loader({ text }: { text?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
      {text ? <Text style={[styles.body, { marginTop: spacing.md, color: colors.textMuted }]}>{text}</Text> : null}
    </View>
  );
}

export function EmptyState({ icon = 'clipboard-list-outline', title, text, action, onAction }: { icon?: IconName; title: string; text?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={48} color={colors.textMuted} />
      <Text style={[styles.h2, { textAlign: 'center', marginTop: spacing.md }]}>{title}</Text>
      {text ? <Text style={[styles.body, { textAlign: 'center', color: colors.textMuted, marginTop: spacing.xs }]}>{text}</Text> : null}
      {action && onAction ? <Button title={action} onPress={onAction} variant="secondary" style={{ marginTop: spacing.lg, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

export function ErrorState({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <View style={styles.empty}>
      <Icon name="alert-circle" size={48} color={colors.danger} />
      <Text style={[styles.body, { textAlign: 'center', marginTop: spacing.md }]}>{text}</Text>
      {onRetry ? <Button title="Try again" icon="refresh" onPress={onRetry} variant="secondary" style={{ marginTop: spacing.lg, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

export function confirmDialog(title: string, message: string, confirmText: string, onConfirm: () => void, destructive = false) {
  Alert.alert(title, message, [
    { text: 'No', style: 'cancel' },
    { text: confirmText, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ]);
}

/** Image from the authenticated media endpoint. */
export function AuthImage({ path, style }: { path: string; style: StyleProp<ImageStyle> }) {
  const remote = path.startsWith('/api/');
  const [loaded, setLoaded] = useState<{ path: string; uri: string } | null>(null);
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const uri = loaded?.path === path ? loaded.uri : null;
  const failed = failedPath === path; // a new photo path gets a fresh try
  useEffect(() => {
    if (!remote) return undefined;
    let alive = true;
    downloadPhoto(path)
      .then((local) => { if (alive) setLoaded({ path, uri: local }); })
      .catch((e: unknown) => {
        if (__DEV__) console.warn(`[photo] could not load ${path}: ${String(e)}`);
        if (alive) setFailedPath(path);
      });
    return () => { alive = false; };
  }, [remote, path]);
  const grey = [style as ViewStyle, { backgroundColor: colors.neutralSoft }];
  // A photo that cannot be loaded used to draw nothing, which looked like an empty space. Show a picture icon instead.
  if (failed) return <View style={[...grey, { alignItems: 'center', justifyContent: 'center' }]}><Icon name="image-off-outline" size={24} color={colors.textMuted} /></View>;
  if (!remote) return <Image source={{ uri: path }} style={style} onError={() => setFailedPath(path)} />;
  if (!uri) return <View style={grey} />;
  return <Image source={{ uri }} style={style} onError={() => setFailedPath(path)} />;
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing.md }} />;
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  footer: { padding: spacing.lg, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  offline: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.text, paddingVertical: 8, paddingHorizontal: spacing.lg, gap: 8 },
  offlineText: { color: colors.textInverse, fontSize: font.small, flex: 1 },
  h1: { fontSize: font.h1, fontWeight: '800', color: colors.text },
  h2: { fontSize: font.h2, fontWeight: '700', color: colors.text },
  body: { fontSize: font.body, color: colors.text, lineHeight: 22 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xl, marginBottom: spacing.sm },
  sectionTitle: { fontSize: font.h3, fontWeight: '700', color: colors.text },
  sectionAction: { fontSize: font.small, fontWeight: '700', color: colors.accent },
  btn: { minHeight: touch.minHeight, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  btnSmall: { minHeight: 44, paddingHorizontal: spacing.md },
  btnText: { fontSize: font.body, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  sos: { minHeight: 54, borderRadius: radius.md, backgroundColor: colors.danger, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: spacing.lg },
  sosText: { color: colors.textInverse, fontSize: 17, fontWeight: '900', letterSpacing: 0.5 },
  field: { marginBottom: spacing.lg },
  label: { fontSize: font.small, fontWeight: '700', color: colors.text, marginBottom: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md },
  input: { flex: 1, minHeight: 52, fontSize: font.body, color: colors.text },
  prefix: { fontSize: font.body, fontWeight: '700', color: colors.text, marginRight: 8 },
  error: { color: colors.danger, fontSize: font.small, marginTop: 4 },
  hint: { color: colors.textMuted, fontSize: font.small, marginTop: 4 },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, minHeight: 44, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
  chipText: { fontSize: font.small, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center' },
  counter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56, paddingVertical: spacing.xs },
  counterLabel: { flex: 1, fontSize: font.body, fontWeight: '700', color: colors.text, paddingRight: spacing.md },
  counterControls: { flexDirection: 'row', alignItems: 'center' },
  stepBtn: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  stepValue: { fontSize: font.h2, fontWeight: '800', width: 52, textAlign: 'center', color: colors.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  gridItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  gridItemOn: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  gridText: { flex: 1, fontSize: font.small, fontWeight: '600', color: colors.text, lineHeight: 18 },
  gridCheck: { position: 'absolute', top: 4, right: 4 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, gap: spacing.md },
  switch: { width: 52, height: 30, borderRadius: 15, backgroundColor: colors.border, padding: 3, justifyContent: 'center' },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surface },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border, ...shadow },
  // A long label (a request status) wraps inside the card instead of running past its edge.
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  badgeText: { flexShrink: 1, fontSize: font.tiny, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.3 },
  notice: { flexDirection: 'row', alignItems: 'flex-start', padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.md },
  noticeTitle: { fontSize: font.body, fontWeight: '800', marginBottom: 2 },
  noticeText: { fontSize: font.small, lineHeight: 20 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.neutralSoft, gap: spacing.md },
  kvLabel: { fontSize: font.small, color: colors.textMuted, flexShrink: 0 },
  kvValue: { fontSize: font.small, fontWeight: '600', color: colors.text, flex: 1, textAlign: 'right' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, minHeight: 200 },
  empty: { alignItems: 'center', padding: spacing.xl },
});
