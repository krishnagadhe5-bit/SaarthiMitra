import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, View } from 'react-native';
import { Text } from '../../components/T';
import { StatusBar } from 'expo-status-bar';
import { colors, spacing } from '../../constants/theme';
import { Logo } from '../../components/cards';
import { useApp } from '../../context/AppContext';

/** Shown while the stored session is checked. Navigation to Login or Home happens automatically. */
export function SplashScreen() {
  const { t } = useApp();
  const [scale] = useState(() => new Animated.Value(0.85));
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 5 }),
      Animated.timing(opacity, { toValue: 1, duration: 600, useNativeDriver: true }),
    ]).start();
  }, [scale, opacity]);

  return (
    <View style={st.wrap}>
      <StatusBar style="dark" />
      <Animated.View style={{ transform: [{ scale }], opacity, alignItems: 'center' }}>
        <Logo size={112} stacked />
        <Text style={st.tagline}>{t('tagline')}</Text>
      </Animated.View>
      <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: spacing.xxl }} />
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  tagline: { color: colors.textMuted, fontSize: 17, marginTop: spacing.lg, fontStyle: 'italic', textAlign: 'center' },
});
