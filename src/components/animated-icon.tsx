
import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  StyleSheet,
  View,
} from 'react-native';

import WaveBackground from '@/components/auth/WaveBackground';

export function AnimatedSplashOverlay() {
  const [visible, setVisible] = useState(true);

  const orangeOpacity = useRef(new Animated.Value(1)).current;
  const wavePosition = useRef(new Animated.Value(220)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.7)).current;
  const overlayOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const animation = Animated.sequence([
      // 1. Show the full orange screen
      Animated.delay(1500),

      // 2. Fade the orange screen into white
      Animated.timing(orangeOpacity, {
        toValue: 0,
        duration: 700,
        useNativeDriver: true,
      }),

      // 3. Animate the waves and PawLink logo
      Animated.parallel([
        Animated.timing(wavePosition, {
          toValue: 0,
          duration: 1000,
          useNativeDriver: true,
        }),

        // 4. Smoothly reveal the logo
        Animated.sequence([
          Animated.delay(300),
          Animated.parallel([
            Animated.timing(logoOpacity, {
              toValue: 1,
              duration: 900,
              useNativeDriver: true,
            }),

            Animated.spring(logoScale, {
              toValue: 1,
              friction: 8,
              tension: 40,
              useNativeDriver: true,
            }),
          ]),
        ]),
      ]),

      // 5. Keep the logo and waves visible
      Animated.delay(1200),

      // 6. Reveal the Sign Up page
      Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: 700,
        useNativeDriver: true,
      }),
    ]);

    animation.start(({ finished }) => {
      if (finished) {
        setVisible(false);
      }
    });

    return () => animation.stop();
  }, [
    orangeOpacity,
    wavePosition,
    logoOpacity,
    logoScale,
    overlayOpacity,
  ]);

  if (!visible) return null;

  return (
    <Animated.View
      style={[
        styles.overlay,
        { opacity: overlayOpacity },
      ]}
    >
      {/* White background */}
      <View style={styles.whiteBackground} />

      {/* Animated wave background */}
      <Animated.View
        style={[
          styles.waveContainer,
          {
            transform: [{ translateY: wavePosition }],
          },
        ]}
      >
        <WaveBackground />
      </Animated.View>

      {/* PawLink logo */}
      <Animated.View
        style={[
          styles.logoContainer,
          {
            opacity: logoOpacity,
            transform: [{ scale: logoScale }],
          },
        ]}
      >
        <Image
          source={require('@/assets/images/pawlink-logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
      </Animated.View>

      {/* Orange opening screen */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orangeBackground,
          { opacity: orangeOpacity },
        ]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
    elevation: 1000,
  },

  whiteBackground: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#FFFFFF',
  },

  orangeBackground: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#FF9F4B',
    zIndex: 3,
  },

  waveContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 1,
  },

  logoContainer: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },

  logo: {
    width: 190,
    height: 190,
  },
});
