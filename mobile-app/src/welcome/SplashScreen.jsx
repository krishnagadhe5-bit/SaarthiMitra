import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CommonActions } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import Svg, { Circle } from 'react-native-svg';

/* ── Tunable constants ── */
const LOGO_SIZE = 160;
const RING_R    = 72;   // approx radius of logo's circular border — adjust if SVG ring is off
const RING_SW   = 3;
const RING_CIRC = 2 * Math.PI * RING_R;
const SVG_SIZE  = LOGO_SIZE;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export default function SplashScreen({ navigation }) {
  /* Stage 2 — split figures */
  const leftX  = useRef(new Animated.Value(-LOGO_SIZE * 1.4)).current;
  const rightX = useRef(new Animated.Value( LOGO_SIZE * 1.4)).current;

  /* Stage 3 — ring (must use JS driver for SVG props) */
  const ringProgress = useRef(new Animated.Value(0)).current;

  /* Stage 4 — brand name */
  const brandOpacity = useRef(new Animated.Value(0)).current;
  const brandY       = useRef(new Animated.Value(16)).current;

  /* Stage 5 — tagline */
  const taglineOpacity = useRef(new Animated.Value(0)).current;

  /* Stage 6 — fade whole screen out */
  const screenOpacity = useRef(new Animated.Value(1)).current;

  /* Derived ring values */
  const dashOffset = ringProgress.interpolate({
    inputRange:  [0, 1],
    outputRange: [RING_CIRC, 0],
  });
  const ringOpacity = ringProgress.interpolate({
    inputRange:  [0, 0.15],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  useEffect(() => {
    // Stage 1: 200 ms white-screen pause
    setTimeout(() => {

      // Stage 2: both halves slide to centre (700 ms)
      Animated.parallel([
        Animated.timing(leftX, {
          toValue: 0,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(rightX, {
          toValue: 0,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]).start(() => {

        // Stage 3: ring traces clockwise (400 ms)
        Animated.timing(ringProgress, {
          toValue: 1,
          duration: 400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }).start(() => {

          // Stage 4: brand name fades up (400 ms)
          Animated.parallel([
            Animated.timing(brandOpacity, {
              toValue: 1,
              duration: 400,
              useNativeDriver: true,
            }),
            Animated.timing(brandY, {
              toValue: 0,
              duration: 400,
              easing: Easing.out(Easing.ease),
              useNativeDriver: true,
            }),
          ]).start(() => {

            // Stage 5: tagline fades in (300 ms)
            Animated.timing(taglineOpacity, {
              toValue: 1,
              duration: 300,
              useNativeDriver: true,
            }).start(() => {

              // Stage 6: hold 400 ms → fade out → navigate
              setTimeout(() => {
                Animated.timing(screenOpacity, {
                  toValue: 0,
                  duration: 500,
                  useNativeDriver: true,
                }).start(() => {
                  navigation.dispatch(
                    CommonActions.reset({
                      index: 0,
                      routes: [{ name: 'Welcome' }],
                    })
                  );
                });
              }, 400);

            });
          });
        });
      });

    }, 200);
  }, []);

  return (
    <Animated.View style={[styles.container, { opacity: screenOpacity }]}>
      <StatusBar style="dark" />

      {/* ─── LOGO AREA ─── */}
      <View style={styles.logoWrapper}>

        {/* Left half — blue figure enters from left */}
        <Animated.View
          style={[styles.halfAbs, { left: 0, transform: [{ translateX: leftX }] }]}
        >
          <View style={styles.halfClip}>
            <Image
              source={require('../../assets/welcome/logo.png')}
              style={styles.logoImg}
              resizeMode="contain"
            />
          </View>
        </Animated.View>

        {/* Right half — orange figure enters from right */}
        <Animated.View
          style={[styles.halfAbs, { left: LOGO_SIZE / 2, transform: [{ translateX: rightX }] }]}
        >
          <View style={styles.halfClip}>
            <Image
              source={require('../../assets/welcome/logo.png')}
              style={[styles.logoImg, { marginLeft: -(LOGO_SIZE / 2) }]}
              resizeMode="contain"
            />
          </View>
        </Animated.View>

        {/* Stage 3: ring traces around logo */}
        <Animated.View style={[styles.ringOverlay, { opacity: ringOpacity }]}>
          <Svg width={SVG_SIZE} height={SVG_SIZE}>
            <AnimatedCircle
              cx={SVG_SIZE / 2}
              cy={SVG_SIZE / 2}
              r={RING_R}
              stroke="#0C66B0"
              strokeWidth={RING_SW}
              strokeDasharray={RING_CIRC}
              strokeDashoffset={dashOffset}
              fill="none"
              strokeLinecap="round"
              rotation="-90"
              origin={`${SVG_SIZE / 2}, ${SVG_SIZE / 2}`}
            />
          </Svg>
        </Animated.View>

      </View>

      {/* ─── BRAND NAME ─── */}
      <Animated.View
        style={[styles.brandRow, { opacity: brandOpacity, transform: [{ translateY: brandY }] }]}
      >
        <Text style={styles.brandName}>
          <Text style={styles.brandBlue}>Saarthi</Text>
          <Text style={styles.brandOrange}>Mitra</Text>
        </Text>
      </Animated.View>

      {/* ─── TAGLINE ─── */}
      <Animated.View style={[styles.taglineRow, { opacity: taglineOpacity }]}>
        <Text style={styles.tagline}>Driving Safety, Delivering Trust</Text>
      </Animated.View>

    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },

  logoWrapper: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
    position: 'relative',
    marginBottom: 24,
  },

  halfAbs: {
    position: 'absolute',
    top: 0,
  },
  halfClip: {
    width: LOGO_SIZE / 2,
    height: LOGO_SIZE,
    overflow: 'hidden',
  },
  logoImg: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
  },

  ringOverlay: {
    position: 'absolute',
    top:  (LOGO_SIZE - SVG_SIZE) / 2,
    left: (LOGO_SIZE - SVG_SIZE) / 2,
  },

  brandRow: {
    alignItems: 'center',
    marginBottom: 6,
  },
  brandName: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  brandBlue:   { color: '#0C66B0' },
  brandOrange: { color: '#F58220' },

  taglineRow: {
    alignItems: 'center',
  },
  tagline: {
    fontSize: 14,
    color: '#7a90a8',
    fontStyle: 'italic',
    letterSpacing: 0.1,
    textAlign: 'center',
  },
});
