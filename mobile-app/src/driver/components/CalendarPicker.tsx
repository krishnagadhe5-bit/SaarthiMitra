import React, { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './T';
import { Icon, styles as ui } from './ui';
import { colors, font, radius, shadow, spacing } from '../constants/theme';
import { useApp } from '../context/AppContext';
import { useLang } from '../i18n/LangContext';
import { isValidIsoDate, todayIso } from '../utils/dates';

/**
 * Date field + calendar bottom sheet. The value stays YYYY-MM-DD (the format the server stores and
 * validates); the field shows it as DD/MM/YYYY. Built from plain React Native views, so it needs no
 * extra native module and works the same in Expo Go, in a built Android app and on web.
 *
 * Look follows the SaarthiMitra wall-calendar reference: a large blue year, then a month card with a
 * solid blue band carrying the month name, single-letter weekdays over a thin rule, and a plain date grid.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const YEARS_PER_PAGE = 12;

interface Ymd { y: number; m: number; d: number } // m is 0-11

const parse = (iso: string): Ymd | null => {
  if (!isValidIsoDate(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m: m - 1, d };
};
const toIso = ({ y, m, d }: Ymd) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** YYYY-MM-DD → DD/MM/YYYY ('' when the value is not a valid date). */
export function toDisplayDate(iso: string): string {
  const p = parse(iso);
  return p ? `${String(p.d).padStart(2, '0')}/${String(p.m + 1).padStart(2, '0')}/${p.y}` : '';
}

/** The 42 cells (6 weeks) of a month view, Sunday first; null for the blanks before day 1 and after the last day. */
function monthCells(y: number, m: number): (number | null)[] {
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  return Array.from({ length: 42 }, (_, i) => (i >= first && i < first + days ? i - first + 1 : null));
}

interface CalendarPickerProps {
  label: string;
  /** YYYY-MM-DD, or '' when nothing is chosen yet. */
  value: string;
  onChange: (iso: string) => void;
  error?: string | null;
  hint?: string;
  required?: boolean;
  /** Earliest date that can be chosen (YYYY-MM-DD), e.g. today for an expiry date. */
  minDate?: string;
  /** Latest date that can be chosen (YYYY-MM-DD), e.g. today for something that already happened. */
  maxDate?: string;
}

export function CalendarPicker({ label, value, onChange, error, hint, required, minDate, maxDate }: CalendarPickerProps) {
  const { tx } = useApp();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  const today = todayIso();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string>('');
  const [view, setView] = useState<{ y: number; m: number }>({ y: 2000, m: 0 });
  const [yearMode, setYearMode] = useState(false);

  const shown = toDisplayDate(value);

  const openSheet = () => {
    // Start on the chosen date; otherwise on today, kept inside the allowed range.
    let start = isValidIsoDate(value) ? value : today;
    if (!isValidIsoDate(value)) {
      if (minDate && start < minDate) start = minDate;
      if (maxDate && start > maxDate) start = maxDate;
    }
    const p = parse(start) ?? { y: 2000, m: 0, d: 1 };
    setView({ y: p.y, m: p.m });
    setDraft(isValidIsoDate(value) ? value : '');
    setYearMode(false);
    setOpen(true);
  };
  const close = () => setOpen(false);
  const confirm = () => {
    if (!draft) return;
    onChange(draft);
    setOpen(false);
  };

  const allowed = (iso: string) => (!minDate || iso >= minDate) && (!maxDate || iso <= maxDate);
  const minY = minDate ? Number(minDate.slice(0, 4)) : null;
  const maxY = maxDate ? Number(maxDate.slice(0, 4)) : null;
  const monthKey = view.y * 12 + view.m;
  const canPrev = !minDate || monthKey > Number(minDate.slice(0, 4)) * 12 + Number(minDate.slice(5, 7)) - 1;
  const canNext = !maxDate || monthKey < Number(maxDate.slice(0, 4)) * 12 + Number(maxDate.slice(5, 7)) - 1;
  const shift = (n: number) => setView(({ y, m }) => {
    const k = y * 12 + m + n;
    return { y: Math.floor(k / 12), m: k % 12 };
  });

  /** Moves to another year, keeping the month unless that month is outside the allowed range. */
  const goToYear = (y: number) => {
    let m = view.m;
    if (minDate && y * 12 + m < Number(minDate.slice(0, 4)) * 12 + Number(minDate.slice(5, 7)) - 1) m = Number(minDate.slice(5, 7)) - 1;
    if (maxDate && y * 12 + m > Number(maxDate.slice(0, 4)) * 12 + Number(maxDate.slice(5, 7)) - 1) m = Number(maxDate.slice(5, 7)) - 1;
    setView({ y, m });
  };
  const yearAllowed = (y: number) => (minY === null || y >= minY) && (maxY === null || y <= maxY);

  const cells = useMemo(() => monthCells(view.y, view.m), [view.y, view.m]);
  // Year pages are counted from the first year that can be chosen, so the first page is all usable years
  // (e.g. 2026–2037 for an expiry date), not 2016–2027 with most of it greyed out.
  const base = minY ?? (maxY !== null ? maxY - YEARS_PER_PAGE + 1 : view.y - Math.floor(YEARS_PER_PAGE / 2));
  const pageStart = base + Math.floor((view.y - base) / YEARS_PER_PAGE) * YEARS_PER_PAGE;
  const years = Array.from({ length: YEARS_PER_PAGE }, (_, i) => pageStart + i);
  const title = `${tx(MONTHS[view.m])} ${view.y}`;

  return (
    <View style={ui.field}>
      <Text style={ui.label}>{label}{required ? <Text style={{ color: colors.danger }}> *</Text> : null}</Text>
      <Pressable onPress={openSheet} accessibilityRole="button" accessibilityLabel={`${tx(label)}${shown ? `, ${shown}` : ''}`} accessibilityHint={tx('Opens a calendar to choose the date')}
        style={({ pressed }) => [ui.inputWrap, st.field, !!error && { borderColor: colors.danger }, pressed && { borderColor: colors.primary }]}>
        <Text style={[st.fieldText, !shown && { color: colors.textMuted }]}>{shown || 'DD/MM/YYYY'}</Text>
        <Icon name="calendar-month-outline" size={24} color={colors.primary} />
      </Pressable>
      {error ? <Text style={ui.error}>{error}</Text> : hint ? <Text style={ui.hint}>{hint}</Text> : null}

      <Modal visible={open} transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
        <View style={st.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={tx('Close calendar')} />
          <View style={[st.sheet, { paddingBottom: spacing.lg + insets.bottom }]} accessibilityViewIsModal>
            <View style={st.grabber} />
            <View style={st.top}>
              <View style={st.selectRow}>
                <Icon name="calendar-month" size={20} color={colors.primary} />
                <Text style={st.selectText} accessibilityRole="header">Select Date</Text>
              </View>
              {/* Big year, as in the reference: ‹ › change the year by one; tap the year for a list of years. */}
              <View style={st.yearRow}>
                <YearArrow icon="chevron-left" label="Previous year" disabled={!yearAllowed(view.y - 1)} onPress={() => goToYear(view.y - 1)} />
                <Pressable onPress={() => setYearMode((s) => !s)} style={st.yearBtn} accessibilityRole="button" accessibilityLabel={`${view.y}. ${tx('Choose year')}`}>
                  <Text style={st.bigYear}>{String(view.y)}</Text>
                </Pressable>
                <YearArrow icon="chevron-right" label="Next year" disabled={!yearAllowed(view.y + 1)} onPress={() => goToYear(view.y + 1)} />
              </View>
            </View>

            <View style={st.card}>
              {/* Solid blue band with the month name and the month arrows. */}
              <View style={st.band}>
                <NavArrow icon="chevron-left" label={yearMode ? 'Previous years' : 'Previous month'} disabled={yearMode ? minY !== null && pageStart <= minY : !canPrev}
                  onPress={() => (yearMode ? setView((v) => ({ ...v, y: v.y - YEARS_PER_PAGE })) : shift(-1))} />
                <Text style={st.bandText} accessibilityLabel={title}>
                  {yearMode ? `${pageStart} – ${pageStart + YEARS_PER_PAGE - 1}` : tx(MONTHS[view.m]).toUpperCase()}
                </Text>
                <NavArrow icon="chevron-right" label={yearMode ? 'Next years' : 'Next month'} disabled={yearMode ? maxY !== null && pageStart + YEARS_PER_PAGE - 1 >= maxY : !canNext}
                  onPress={() => (yearMode ? setView((v) => ({ ...v, y: v.y + YEARS_PER_PAGE })) : shift(1))} />
              </View>

              {yearMode ? (
                <View style={st.years}>
                  {years.map((y) => {
                    const ok = yearAllowed(y);
                    const sel = y === view.y;
                    return (
                      <Pressable key={y} disabled={!ok} onPress={() => { goToYear(y); setYearMode(false); }}
                        style={[st.year, sel && st.selected, !ok && { opacity: 0.35 }]} accessibilityRole="button" accessibilityState={{ selected: sel, disabled: !ok }}>
                        <Text style={[st.yearText, sel && { color: colors.onPrimary }]}>{String(y)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={st.body}>
                  <View style={st.weekRow}>
                    {WEEKDAYS.map((w, i) => (
                      <View key={w} style={st.cellHead}>
                        <Text style={st.weekday} accessibilityLabel={tx(w)}>{lang === 'en' ? WEEKDAY_LETTERS[i] : tx(w)}</Text>
                      </View>
                    ))}
                  </View>
                  <View style={st.grid}>
                    {cells.map((d, i) => {
                      if (d === null) return <View key={i} style={st.cell} />;
                      const iso = toIso({ y: view.y, m: view.m, d });
                      const ok = allowed(iso);
                      const sel = iso === draft;
                      const isToday = iso === today;
                      return (
                        <View key={i} style={st.cell}>
                          <Pressable disabled={!ok} onPress={() => setDraft(iso)} accessibilityRole="button"
                            accessibilityLabel={`${d} ${tx(MONTHS[view.m])} ${view.y}${isToday ? `, ${tx('Today')}` : ''}`} accessibilityState={{ selected: sel, disabled: !ok }}
                            style={[st.day, isToday && !sel && st.today, sel && st.selected]}>
                            <Text style={[st.dayText, !ok && { color: colors.border }, isToday && !sel && { color: colors.primary, fontWeight: '800' }, sel && st.selectedText]}>{String(d)}</Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>

            <Text style={st.chosen}>{draft ? toDisplayDate(draft) : tx('Tap a date')}</Text>

            <View style={st.footer}>
              <Pressable onPress={close} style={({ pressed }) => [st.btn, st.cancel, pressed && { opacity: 0.8 }]} accessibilityRole="button">
                <Text style={[st.btnText, { color: colors.text }]}>Cancel</Text>
              </Pressable>
              <Pressable onPress={confirm} disabled={!draft} style={({ pressed }) => [st.btn, st.confirm, !draft && { opacity: 0.5 }, pressed && { opacity: 0.85 }]}
                accessibilityRole="button" accessibilityState={{ disabled: !draft }}>
                <Text style={[st.btnText, { color: colors.onSecondary }]}>Confirm</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Blue chevron beside the big year. */
function YearArrow({ icon, label, disabled, onPress }: { icon: 'chevron-left' | 'chevron-right'; label: string; disabled: boolean; onPress: () => void }) {
  const { tx } = useApp();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={({ pressed }) => [st.yearArrow, pressed && { backgroundColor: colors.primaryLight }, disabled && { opacity: 0.25 }]}
      accessibilityRole="button" accessibilityLabel={tx(label)} accessibilityState={{ disabled }}>
      <Icon name={icon} size={30} color={colors.primary} />
    </Pressable>
  );
}

/** White chevron on the blue month band. */
function NavArrow({ icon, label, disabled, onPress }: { icon: 'chevron-left' | 'chevron-right'; label: string; disabled: boolean; onPress: () => void }) {
  const { tx } = useApp();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={8} style={({ pressed }) => [st.arrow, pressed && { backgroundColor: 'rgba(255,255,255,0.18)' }, disabled && { opacity: 0.3 }]}
      accessibilityRole="button" accessibilityLabel={tx(label)} accessibilityState={{ disabled }}>
      <Icon name={icon} size={28} color={colors.onPrimary} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  field: { minHeight: 52, justifyContent: 'space-between' },
  fieldText: { flex: 1, fontSize: font.body, color: colors.text, letterSpacing: 0.5 },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: spacing.lg },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginTop: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: spacing.md, paddingBottom: spacing.sm },
  selectRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectText: { fontSize: font.body, fontWeight: '700', color: colors.textMuted },
  yearRow: { flexDirection: 'row', alignItems: 'center' },
  yearArrow: { width: 44, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  yearBtn: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 2 },
  // The reference's oversized blue year with a soft drop shadow.
  bigYear: { fontSize: 44, lineHeight: 52, fontWeight: '900', color: colors.primary, letterSpacing: 1, textShadowColor: 'rgba(23,111,168,0.22)', textShadowOffset: { width: 3, height: 4 }, textShadowRadius: 6 },
  // Month card: light outline, rounded, with the larger bottom-right curve seen in the reference.
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, borderBottomRightRadius: radius.xl, overflow: 'hidden', ...shadow },
  band: { backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xs, minHeight: 52 },
  bandText: { flex: 1, textAlign: 'center', color: colors.onPrimary, fontSize: font.h3, fontWeight: '800', letterSpacing: 1.5 },
  arrow: { width: 48, height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.md },
  weekRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, marginHorizontal: spacing.xs, marginBottom: spacing.xs },
  cellHead: { width: `${100 / 7}%`, height: 32, alignItems: 'center', justifyContent: 'center' },
  weekday: { fontSize: font.small, fontWeight: '800', color: colors.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 46, alignItems: 'center', justifyContent: 'center' },
  day: { width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: font.body, fontWeight: '600', color: colors.text },
  today: { borderWidth: 1.5, borderColor: colors.primary },
  selected: { backgroundColor: colors.primary },
  selectedText: { color: colors.onPrimary, fontWeight: '800' },
  years: { flexDirection: 'row', flexWrap: 'wrap', padding: spacing.md, gap: spacing.sm, justifyContent: 'space-between' },
  year: { width: '31%', minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutralSoft },
  yearText: { fontSize: font.body, fontWeight: '700', color: colors.text },
  chosen: { textAlign: 'center', marginTop: spacing.md, fontSize: font.body, fontWeight: '700', color: colors.text, letterSpacing: 0.5 },
  footer: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.md },
  btn: { flex: 1, minHeight: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  cancel: { borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  confirm: { backgroundColor: colors.secondary },
  btnText: { fontSize: font.body, fontWeight: '800' },
});
