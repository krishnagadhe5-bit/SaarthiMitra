import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors, font, onColor, radius, shadow, spacing } from '../../constants/theme';
import { Icon, Screen, SectionHeader } from '../../components/ui';
import { useApp } from '../../context/AppContext';
import type { IconName } from '../../constants/options';
import type { MainStackParams } from '../../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParams>;

function Tile({ icon, title, text, color, onPress }: { icon: IconName; title: string; text: string; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={({ pressed }) => [st.tile, pressed && { opacity: 0.85 }]}>
      <View style={[st.icon, { backgroundColor: color }]}><Icon name={icon} size={28} color={onColor(color)} /></View>
      <Text style={st.title}>{title}</Text>
      <Text style={st.text}>{text}</Text>
    </Pressable>
  );
}

export function ExploreScreen() {
  const navigation = useNavigation<Nav>();
  const { t } = useApp();
  return (
    <Screen>
      <SectionHeader title="Emergency" />
      <View style={st.grid}>
        <Tile icon="alarm-light" title={t('emergencySos')} text="Breakdown help" color={colors.danger} onPress={() => navigation.navigate('Sos')} />
        <Tile icon="tire" title={t('tyreBurst')} text="Tyre + fitting" color={colors.secondary} onPress={() => navigation.navigate('TyreBurst')} />
      </View>
      <SectionHeader title="Find nearby" />
      <View style={st.grid}>
        <Tile icon="wrench" title={t('findMechanic')} text="Mechanics near you, by distance" color={colors.primary} onPress={() => navigation.navigate('Mechanics')} />
        <Tile icon="tire" title="Tyre shops" text="Shops near you" color={colors.secondary} onPress={() => navigation.navigate('TyreShops')} />
        <Tile icon="food" title={t('foodNearby')} text="Dhabas & restaurants" color={colors.primary} onPress={() => navigation.navigate('Food')} />
        <Tile icon="routes" title="Route planner" text="Services along your trip" color={colors.primary} onPress={() => navigation.navigate('RoutePlanner')} />
      </View>
      <SectionHeader title="Safety & help" />
      <View style={st.grid}>
        <Tile icon="shield-alert" title="Safety zones" text="Unsafe & night-risk areas, rest reminder" color={colors.primary} onPress={() => navigation.navigate('Safety')} />
        <Tile icon="robot" title={t('assistant')} text="Ask in Hindi, Marathi, English" color={colors.primary} onPress={() => navigation.navigate('Assistant')} />
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  tile: { width: '47.5%', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, minHeight: 140, ...shadow },
  icon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  title: { fontSize: font.body, fontWeight: '800', color: colors.text },
  text: { fontSize: font.small, color: colors.textMuted, marginTop: 2 },
});
