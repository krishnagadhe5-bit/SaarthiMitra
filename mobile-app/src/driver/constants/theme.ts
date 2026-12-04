/**
 * SAARTHIMITRA DESIGN SYSTEM – the single source of every colour. Screens and components use `colors.*`
 * and never hard-code hex values.
 *
 *  Brand:      blue (primary) + orange (secondary) on a light background with white cards.
 *  Semantic:   red = Emergency SOS / errors, green = success, amber = warnings and pending, blue = information.
 *              These only communicate status or urgency; they are not alternative themes.
 */
export const palette = {
  background: '#F5F7FA', // all screen backgrounds
  blue: '#176FA8', //       primary buttons, navigation, selected tabs, links, important actions
  orange: '#F28C28', //     secondary buttons, highlights, progress, Tyre Burst
  ink: '#223C28', //        main headings and important text
  muted: '#64748B', //      secondary text, icons, supporting information
  white: '#FFFFFF', //      cards, containers, inputs, modal surfaces
  border: '#DCE3EA', //     input borders, dividers, card outlines
  red: '#DC2626', //        Emergency SOS, critical alerts, errors
  green: '#16A34A', //      successful completion, confirmed actions
  amber: '#D97706', //      warnings, pending actions, caution
} as const;

export const colors = {
  // Surfaces
  background: palette.background,
  surface: palette.white,
  border: palette.border,
  neutralSoft: '#EDF1F5',

  // Brand. Blue fills carry white text; orange fills carry dark text (white on orange is too low-contrast).
  primary: palette.blue,
  onPrimary: palette.white,
  primaryLight: '#E3EFF7', // light blue tint: selected options, information backgrounds
  accent: palette.blue, // links and active markers
  secondary: palette.orange,
  onSecondary: palette.ink,
  secondaryLight: '#FEF1E1', // light orange tint

  // Text
  text: palette.ink,
  textMuted: palette.muted,
  textInverse: palette.white,

  // Semantic status colours
  danger: palette.red, // Emergency SOS, errors
  dangerDark: '#991B1B', // dark red text on light red backgrounds
  dangerSoft: '#FDECEC',
  warning: palette.amber, // warnings, pending
  warningText: '#92400E', // readable amber-brown for text on light backgrounds
  warningSoft: '#FDF3E7',
  success: palette.green,
  successSoft: '#E7F6EC',
  info: palette.blue,
  infoSoft: '#E3EFF7',
  overlay: 'rgba(34,60,40,0.5)',

  // Home dashboard service cards (solid fills with white text). Deeper shades of the brand orange and
  // the success green so white text stays readable (contrast ≥ 4.5:1); blue is the brand primary.
  serviceTyre: '#BA5A0D',
  serviceMechanic: palette.blue,
  serviceFood: '#256F3F',
};

/** Readable text/icon colour for a solid fill: white on blue, red, green and amber; dark on orange. */
export const onColor = (bg: string) => ([colors.danger, colors.dangerDark, colors.primary, colors.success, colors.warning].includes(bg) ? colors.textInverse : colors.onSecondary);

/** A faint tint of a colour, for icon badges (works with 6-digit hex values). */
export const tint = (hex: string, alpha = 0.12) => {
  const a = Math.round(alpha * 255).toString(16).padStart(2, '0');
  return `${hex}${a}`;
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 };

export const font = {
  h1: 26,
  h2: 21,
  h3: 18,
  body: 16,
  small: 14,
  tiny: 12,
};

// Minimum touch target for drivers (larger than the 44pt guideline).
export const touch = { minHeight: 52 };

export const shadow = {
  shadowColor: palette.ink,
  shadowOpacity: 0.06,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  elevation: 2,
};
