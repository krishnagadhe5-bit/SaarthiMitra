import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { ImageSourcePropType, StyleProp, ViewStyle } from 'react-native';
import { Text } from './T';
import { colors, font, radius, spacing } from '../constants/theme';

/** Screens narrower than this (small Android phones) get a stacked SOS card and smaller tile text. */
const NARROW = 360;

/**
 * Dashboard photos. Each card has its own bundled file (free Unsplash License photos, see
 * assets/images/dashboard/CREDITS.md), so every card stays a separate, clickable component.
 */
export const DASHBOARD_PHOTOS = {
  sos: require('../../../assets/driver/dashboard/sos.jpg') as ImageSourcePropType,
  // Service tiles: soft 3D icons on transparent backgrounds (sources in design/icons/).
  tyre: require('../../../assets/driver/dashboard/tyre-3d.png') as ImageSourcePropType,
  mechanic: require('../../../assets/driver/dashboard/mechanic-3d.png') as ImageSourcePropType,
  food: require('../../../assets/driver/dashboard/food-3d.png') as ImageSourcePropType,
  truck: require('../../../assets/driver/dashboard/truck.jpg') as ImageSourcePropType,
  location: require('../../../assets/driver/dashboard/location.jpg') as ImageSourcePropType,
};

/** True when the phone asks apps to reduce motion; the photos then stay still. */
function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (alive) setReduced(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduced;
}

/** A 0→1 value that repeats forever (or stays at 0 when motion is reduced). Runs on the native thread. */
function useLoop(duration: number, enabled: boolean, opts: { reverse?: boolean; delay?: number } = {}): Animated.Value {
  const [value] = useState(() => new Animated.Value(0));
  const { reverse = false, delay = 0 } = opts;
  useEffect(() => {
    if (!enabled) { value.setValue(0); return undefined; }
    const ease = Easing.inOut(Easing.sin);
    const forward = Animated.timing(value, { toValue: 1, duration, easing: ease, useNativeDriver: true });
    const step = reverse
      ? Animated.sequence([forward, Animated.timing(value, { toValue: 0, duration, easing: ease, useNativeDriver: true })])
      : Animated.sequence([Animated.timing(value, { toValue: 0, duration: 0, useNativeDriver: true }), forward]);
    const anim = Animated.sequence([Animated.delay(delay), Animated.loop(step)]);
    anim.start();
    return () => anim.stop();
  }, [value, duration, enabled, reverse, delay]);
  return value;
}

/** Expanding ring used for the SOS glow and the live-location pin. Absolutely positioned: never moves layout. */
function PulseRing({ size, color, enabled, style }: { size: number; color: string; enabled: boolean; style?: object }) {
  const t = useLoop(1800, enabled);
  if (!enabled) return null;
  return (
    <Animated.View pointerEvents="none" style={[
      { position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 3, borderColor: color },
      style,
      { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.45] }) }] },
    ]} />
  );
}

/**
 * Full-width Emergency SOS card at the top of the dashboard. The whole card (and its "TAP FOR HELP" button)
 * opens the existing SOS screen via `onPress`; nothing is sent from here.
 */
export function SosHeroCard({ title, subtitle, action, onPress }: { title: string; subtitle: string; action: string; onPress: () => void }) {
  const narrow = useWindowDimensions().width < NARROW;
  const motion = !useReducedMotion();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${subtitle}. ${action}`}
      style={({ pressed }) => [st.sos, narrow && st.sosNarrow, pressed && { opacity: 0.92 }]}>
      <View style={st.sosTop}>
        <View style={st.sosIconWrap}>
          <PulseRing size={56} color={colors.danger} enabled={motion} />
          <Animated.Image source={DASHBOARD_PHOTOS.sos} style={st.sosPhoto} resizeMode="cover" accessibilityIgnoresInvertColors />
        </View>
        {/* Middle column takes the space left between the photo and the button; text wraps instead of being cut. */}
        <View style={st.sosText}>
          <Text style={[st.sosTitle, narrow && st.sosTitleNarrow]} numberOfLines={2}>{title}</Text>
          {/* Large system text still scales, but capped so the description stays within about three lines. */}
          <Text style={[st.sosSub, narrow && st.sosSubNarrow]} maxFontSizeMultiplier={1.3}>{subtitle}</Text>
        </View>
        {!narrow ? <View style={[st.sosBtn, st.sosBtnSide]}><Text style={[st.sosBtnText, st.sosBtnTextSide]} numberOfLines={2}>{action}</Text></View> : null}
      </View>
      {narrow ? <View style={[st.sosBtn, st.sosBtnFull]}><Text style={st.sosBtnText}>{action}</Text></View> : null}
    </Pressable>
  );
}

/** Rising steam puffs drawn over the food photo (separate layers, the photo itself stays still). */
function Steam({ enabled }: { enabled: boolean }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {[0, 1, 2].map((i) => <SteamPuff key={i} index={i} enabled={enabled} />)}
    </View>
  );
}

function SteamPuff({ index, enabled }: { index: number; enabled: boolean }) {
  const t = useLoop(2600, enabled, { delay: index * 850 });
  if (!enabled) return null;
  return (
    <Animated.View style={[st.puff, { left: `${28 + index * 18}%` },
      { opacity: t.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.45, 0] }),
        transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [10, -34] }) }, { scaleX: t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.3] }) }] }]} />
  );
}

export type PhotoEffect = 'spin' | 'enter' | 'steam';

/** The icon part of a service tile, with its own subtle animation. */
function TilePhoto({ image, effect, height }: { image: ImageSourcePropType; effect: PhotoEffect; height: number }) {
  const motion = !useReducedMotion();
  const sway = useLoop(3200, motion && effect === 'spin', { reverse: true });
  const [enter] = useState(() => new Animated.Value(effect === 'enter' ? 0 : 1));
  useEffect(() => {
    if (effect !== 'enter' || !motion) { enter.setValue(1); return undefined; }
    const anim = Animated.timing(enter, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [effect, motion, enter]);

  const transform = effect === 'spin'
    ? [{ rotate: sway.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] }) }]
    : effect === 'enter'
      ? [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [1.12, 1] }) }, { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }]
      : [];
  return (
    <View style={[st.tilePhotoWrap, { height }]}>
      {/* Icon sits centred in the upper part on the card colour, about 70% of the tile width at most. */}
      <Animated.Image source={image} resizeMode="contain" accessibilityIgnoresInvertColors
        style={[{ width: height - 8, height: height - 8 }, { opacity: effect === 'enter' ? enter : 1, transform }]} />
      {effect === 'steam' ? <Steam enabled={motion} /> : null}
    </View>
  );
}

/** One of the three service tiles under the SOS card: photo on top, readable text on the card colour below. */
export function QuickServiceCard({ title, subtitle, image, effect, color, onPress }: {
  title: string; subtitle: string; image: ImageSourcePropType; effect: PhotoEffect; color: string; onPress: () => void;
}) {
  const narrow = useWindowDimensions().width < NARROW;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${subtitle}`}
      style={({ pressed }) => [st.tile, { backgroundColor: color }, pressed && { opacity: 0.9 }]}>
      <TilePhoto image={image} effect={effect} height={narrow ? 76 : 88} />
      <View style={st.tileBody}>
        <Text style={[st.tileTitle, narrow && { fontSize: font.small }]} numberOfLines={2}>{title}</Text>
        <Text style={[st.tileSub, narrow && { fontSize: font.tiny }]} numberOfLines={2}>{subtitle}</Text>
      </View>
    </Pressable>
  );
}

/** Three equal tiles in one row. */
export function QuickServiceRow({ children }: { children: React.ReactNode }) {
  return <View style={st.row}>{children}</View>;
}

/**
 * Same size and colours as the small journey buttons (white with blue border, or orange), with a photo
 * thumbnail on the left. "drive" gently moves the truck photo; "ripple" pulses a ring over the phone's map pin.
 */
export function JourneyPhotoButton({ title, image, variant, effect, onPress, style }: {
  title: string; image: ImageSourcePropType; variant: 'secondary' | 'accent'; effect: 'drive' | 'ripple'; onPress: () => void;
  /** Optional layout override (e.g. a fixed, centred width); colours and shape stay the same. */
  style?: StyleProp<ViewStyle>;
}) {
  const motion = !useReducedMotion();
  const drive = useLoop(2400, motion && effect === 'drive', { reverse: true });
  const accent = variant === 'accent';
  const fg = accent ? colors.onSecondary : colors.primary;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => [st.jBtn, accent ? st.jBtnAccent : st.jBtnSecondary, style, pressed && { opacity: 0.85 }]}>
      <View style={st.jThumb}>
        <Animated.Image source={image} resizeMode="cover" accessibilityIgnoresInvertColors
          style={[st.fillImage,
            effect === 'drive' ? { transform: [{ scale: 1.15 }, { translateX: drive.interpolate({ inputRange: [0, 1], outputRange: [-2.5, 2.5] }) }] } : null]} />
        {effect === 'ripple' ? <PulseRing size={22} color={colors.secondary} enabled={motion} style={st.jRipple} /> : null}
      </View>
      <Text style={[st.jText, { color: fg }]} numberOfLines={2}>{title}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  sos: {
    backgroundColor: colors.dangerSoft, borderWidth: 1.5, borderColor: colors.danger, borderRadius: radius.lg, padding: spacing.md, marginTop: spacing.sm, // with the location line's 12 dp: 20 dp clear gap, room for the red glow
    shadowColor: colors.danger, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  sosNarrow: { padding: spacing.md },
  sosTop: { flexDirection: 'row', alignItems: 'center' },
  sosIconWrap: { width: 56, height: 56, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  // Explicit 100% size: without it Android draws the photo at its full pixel size and only a corner shows.
  fillImage: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  sosPhoto: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: colors.surface },
  sosText: { flex: 1, flexShrink: 1, minWidth: 0, marginHorizontal: spacing.md, alignSelf: 'center', alignItems: 'stretch', justifyContent: 'center' },
  sosTitle: { fontSize: font.h3, fontWeight: '900', color: colors.text },
  sosTitleNarrow: { fontSize: font.body + 1 },
  // Description: same left edge as the heading, even line spacing, no extra Android font padding.
  sosSub: { fontSize: font.small - 1, color: colors.text, marginTop: spacing.xs, lineHeight: 18, letterSpacing: 0.1, textAlign: 'left', flexShrink: 1, minWidth: 0, includeFontPadding: false },
  sosSubNarrow: { fontSize: font.tiny, lineHeight: 17 },
  sosBtn: { backgroundColor: colors.danger, borderRadius: radius.pill, minHeight: 44, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center' },
  // Beside the text: fixed so it is never pushed out, capped so the text column keeps most of the width.
  sosBtnSide: { flexShrink: 0, maxWidth: 104, paddingHorizontal: spacing.md, paddingVertical: 6 },
  sosBtnFull: { marginTop: spacing.md },
  sosBtnText: { color: colors.textInverse, fontSize: font.small, fontWeight: '900', letterSpacing: 0.5 },
  sosBtnTextSide: { textAlign: 'center', fontSize: font.small - 1, lineHeight: 17 },
  row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  tile: { flex: 1, minHeight: 156, borderRadius: radius.lg, overflow: 'hidden' },
  tilePhotoWrap: { width: '100%', overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end', paddingTop: spacing.sm },
  puff: { position: 'absolute', bottom: 6, width: 14, height: 24, borderRadius: 12, backgroundColor: colors.surface },
  tileBody: { flex: 1, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { fontSize: font.body, fontWeight: '800', color: colors.textInverse, textAlign: 'center' },
  tileSub: { fontSize: font.small - 1, color: colors.textInverse, textAlign: 'center', marginTop: 2, opacity: 0.95 },
  jBtn: { flex: 1, minHeight: 44, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  jBtnSecondary: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.primary },
  jBtnAccent: { backgroundColor: colors.secondary },
  jThumb: { width: 44, alignSelf: 'stretch', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.text },
  jRipple: { top: '37%', left: '50%', marginLeft: -11, marginTop: -11 },
  jText: { flex: 1, fontSize: font.small, fontWeight: '700', textAlign: 'center', paddingHorizontal: spacing.sm },
});
