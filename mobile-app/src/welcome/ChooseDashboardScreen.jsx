import { useState } from 'react';
import {
  Image, ScrollView, StyleSheet, Text,
  TouchableOpacity, View, Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';

const { width: SCREEN_W } = Dimensions.get('window');
const CARD_W = (SCREEN_W - 24 * 2 - 16) / 2;

const ROLES = [
  {
    id: 'truck-driver',
    href: '/driver',
    label: 'Truck Driver',
    icon: require('../../assets/welcome/truck-icon.png'),
  },
  {
    id: 'mechanic',
    href: '/mechanic',
    label: 'Mechanics',
    icon: require('../../assets/welcome/wrench-icon.png'),
  },
];

function RoleCard({ id, label, icon, selected, onPress }) {
  const isSelected = selected === id;
  return (
    <TouchableOpacity
      style={[styles.card, isSelected && styles.cardSelected]}
      onPress={() => onPress(id)}
      activeOpacity={0.78}
    >
      {isSelected && (
        <View style={styles.tickBadge}>
          <Text style={styles.tickText}>✓</Text>
        </View>
      )}

      <Image source={icon} style={styles.cardIcon} resizeMode="contain" />

      <Text style={[styles.cardLabel, isSelected && styles.cardLabelSelected]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export default function ChooseDashboardScreen() {
  const router = useRouter();
  const [selected, setSelected] = useState(null);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/welcome'));
  const openDashboard = () => {
    const role = ROLES.find((r) => r.id === selected);
    if (role) router.push(role.href);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* back */}
        <TouchableOpacity style={styles.backBtn} onPress={goBack} activeOpacity={0.75}>
          <Text style={styles.backText}>‹  Back</Text>
        </TouchableOpacity>

        {/* brand header */}
        <View style={styles.brandHeader}>
          <Image source={require('../../assets/welcome/logo.png')} style={styles.logo} resizeMode="contain" />
          <Text style={styles.brandName}>
            <Text style={styles.brandBlue}>Saarthi</Text>
            <Text style={styles.brandOrange}>Mitra</Text>
          </Text>
          <Text style={styles.tagline}>Driving Safety, Delivering Trust</Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.header}>
          <Text style={styles.heading}>Select Your Role</Text>
          <Text style={styles.subtitle}>How would you like to continue today?</Text>
        </View>

        {/* cards */}
        <View style={styles.cardsRow}>
          {ROLES.map((role) => (
            <RoleCard
              key={role.id}
              id={role.id}
              label={role.label}
              icon={role.icon}
              selected={selected}
              onPress={setSelected}
            />
          ))}
        </View>

        {selected && (
          <TouchableOpacity style={styles.continueBtn} activeOpacity={0.82} onPress={openDashboard}>
            <Text style={styles.continueBtnText}>Continue  →</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: '#ffffff' },
  scroll: { paddingHorizontal: 24, paddingBottom: 48 },

  backBtn: {
    marginTop: 12, marginBottom: 4, alignSelf: 'flex-start',
    backgroundColor: '#EAF3FF', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10,
  },
  backText: { color: '#0C66B0', fontWeight: '700', fontSize: 15 },

  brandHeader: { alignItems: 'center', marginTop: 20, marginBottom: 8 },
  logo:        { width: 100, height: 100, marginBottom: 14 },
  brandName:   { fontSize: 28, fontWeight: '800', letterSpacing: -0.5, marginBottom: 4 },
  brandBlue:   { color: '#0C66B0' },
  brandOrange: { color: '#F58220' },
  tagline:     { fontSize: 13, color: '#7a90a8', fontStyle: 'italic', letterSpacing: 0.1 },

  divider: { height: 1, backgroundColor: '#e8f0f8', marginVertical: 24, marginHorizontal: 8 },

  header:   { alignItems: 'center', marginBottom: 24 },
  heading:  { fontSize: 22, fontWeight: '800', color: '#102236', letterSpacing: -0.4, marginBottom: 6, textAlign: 'center' },
  subtitle: { fontSize: 14, color: '#64768e', textAlign: 'center', lineHeight: 20 },

  cardsRow: { flexDirection: 'row', gap: 16, justifyContent: 'center' },

  card: {
    width: CARD_W,
    backgroundColor: '#f8fbff',
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#d4e6f7',
    paddingVertical: 24,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 12,
    shadowColor: '#0C66B0',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 3,
    position: 'relative',
  },
  cardSelected: {
    borderColor: '#0C66B0',
    backgroundColor: '#ffffff',
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 7,
  },

  tickBadge: {
    position: 'absolute', top: 10, right: 10,
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: '#0C66B0',
    alignItems: 'center', justifyContent: 'center',
  },
  tickText: { color: '#fff', fontSize: 12, fontWeight: '800' },

  cardIcon: { width: CARD_W - 32, height: CARD_W - 32 },

  cardLabel:         { fontSize: 14, fontWeight: '700', color: '#102236', textAlign: 'center' },
  cardLabelSelected: { color: '#0C66B0' },

  continueBtn: {
    marginTop: 28, height: 54, backgroundColor: '#0C66B0',
    borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#0C66B0', shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35, shadowRadius: 14, elevation: 7,
  },
  continueBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
});
