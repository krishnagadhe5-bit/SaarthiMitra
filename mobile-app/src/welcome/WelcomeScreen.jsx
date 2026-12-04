import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

/* ── Three-step icon card ── */
function StepIcon({ iconName, label }) {
  return (
    <View style={styles.stepItem}>
      <View style={styles.iconCircle}>
        <MaterialCommunityIcons name={iconName} size={28} color="#0C66B0" />
      </View>
      <Text style={styles.stepLabel}>{label}</Text>
    </View>
  );
}

/* ── Dashed connector between steps ── */
function Dashes() {
  return (
    <View style={styles.dashRow}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.dash} />
      ))}
    </View>
  );
}

export default function WelcomeScreen() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />

      {/* Settings gear — top-right */}
      <View style={styles.settingsRow}>
        <TouchableOpacity style={styles.settingsBtn} activeOpacity={0.7}>
          <MaterialCommunityIcons name="cog" size={20} color="#64768e" />
        </TouchableOpacity>
      </View>

      {/* TOP: logo + brand */}
      <View style={styles.top}>
        <Image
          source={require('../../assets/welcome/logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.brandName}>
          <Text style={styles.brandBlue}>Saarthi</Text>
          <Text style={styles.brandOrange}>Mitra</Text>
        </Text>
        <Text style={styles.tagline}>Driving Safety, Delivering Trust</Text>
      </View>

      {/* MIDDLE: three-step journey icons */}
      <View style={styles.middle}>
        <View style={styles.stepsRow}>
          <StepIcon iconName="truck-outline" label={'Report\nIssue'} />
          <Dashes />
          <StepIcon iconName="tools"         label={'Get\nMechanic'} />
          <Dashes />
          <StepIcon iconName="check-circle-outline" label={'Resume\nJourney'} />
        </View>
      </View>

      {/* BOTTOM: button + dots */}
      <View style={styles.bottom}>
        <TouchableOpacity
          style={styles.btn}
          activeOpacity={0.82}
          onPress={() => router.push('/choose-role')}
        >
          <Text style={styles.btnText}>Get Started  →</Text>
        </TouchableOpacity>

        <View style={styles.dots}>
          <View style={[styles.dot, styles.dotActive]} />
          <View style={styles.dot} />
          <View style={styles.dot} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#ffffff',
    paddingHorizontal: 24,
  },

  /* Settings row */
  settingsRow: {
    alignItems: 'flex-end',
    paddingTop: 8,
  },
  settingsBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f0f4f8',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Top section */
  top: {
    alignItems: 'center',
    paddingTop: 16,
  },
  logo: {
    width: 130,
    height: 130,
    marginBottom: 16,
  },
  brandName: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 6,
  },
  brandBlue:   { color: '#0C66B0' },
  brandOrange: { color: '#F58220' },
  tagline: {
    fontSize: 14,
    color: '#7a90a8',
    fontStyle: 'italic',
    letterSpacing: 0.1,
  },

  /* Middle: three steps */
  middle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  stepItem: {
    alignItems: 'center',
    width: 80,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: '#0C66B0',
    backgroundColor: '#EAF3FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  stepLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#102236',
    textAlign: 'center',
    lineHeight: 17,
  },

  dashRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 28,   // align vertically with circle centres
    paddingHorizontal: 4,
  },
  dash: {
    width: 6,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#b0cce8',
  },

  /* Bottom section */
  bottom: {
    paddingBottom: 12,
    alignItems: 'center',
    gap: 20,
  },
  btn: {
    width: '100%',
    height: 56,
    backgroundColor: '#F58220',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#F58220',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 7,
  },
  btnText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  dots: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#d4e6f7',
  },
  dotActive: {
    width: 22,
    borderRadius: 4,
    backgroundColor: '#F58220',
  },
});
