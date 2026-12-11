import {
  Alert,
  Animated,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';

import WaveBackground from '@/components/auth/WaveBackground';
import { useAuth } from '../context/AuthContext';
import { loginUser, signInWithGoogle } from '../services/authService';

export default function LoginScreen() {
  const { height } = useWindowDimensions();
  const { setAdminBrowseAsUser } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const isNavigatingRef = useRef(false);

  // Logo and PawLink text
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.5)).current;
  const logoPosition = useRef(
    new Animated.Value(height * 0.34)
  ).current;

  // Login contents
  const formOpacity = useRef(new Animated.Value(0)).current;
  const formPosition = useRef(new Animated.Value(80)).current;

  useEffect(() => {
    logoPosition.setValue(height * 0.34);

    const animation = Animated.sequence([
      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 500,
          useNativeDriver: true,
        }),
        Animated.spring(logoScale, {
          toValue: 1,
          friction: 6,
          tension: 45,
          useNativeDriver: true,
        }),
      ]),
      Animated.delay(500),
      Animated.timing(logoPosition, {
        toValue: 0,
        duration: 900,
        useNativeDriver: true,
      }),
      Animated.parallel([
        Animated.timing(formOpacity, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(formPosition, {
          toValue: 0,
          duration: 800,
          useNativeDriver: true,
        }),
      ]),
    ]);

    animation.start();

    return () => animation.stop();
  }, [
    height,
    logoOpacity,
    logoScale,
    logoPosition,
    formOpacity,
    formPosition,
  ]);

  const navigateAfterAuth = (role?: string) => {
    if (isNavigatingRef.current) return;
    isNavigatingRef.current = true;

    if (role === 'admin') {
      setAdminBrowseAsUser(false);
      router.replace('/admin' as never);
    } else {
      router.replace('/home' as never);
    }
  };

  // Google Sign-In
  const handleGoogleSignIn = async () => {
    if (loading || isNavigatingRef.current) return;

    try {
      setLoading(true);

      const userProfile = await signInWithGoogle();
      if (!userProfile) return;

      navigateAfterAuth(userProfile.role);
    } catch (error: any) {
      isNavigatingRef.current = false;
      Alert.alert(
        'Google Sign-In Failed',
        error?.message || 'Unable to sign in with Google. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  // Firebase Login
  const handleLogin = async () => {
    if (loading || isNavigatingRef.current) return;

    if (!email.trim() || !password) {
      Alert.alert(
        'Missing Information',
        'Please enter your email address and password.'
      );
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email.trim())) {
      Alert.alert(
        'Invalid Email',
        'Please enter a valid email address.'
      );
      return;
    }

    if (password.length < 6) {
      Alert.alert(
        'Invalid Password',
        'Password must be at least 6 characters long.'
      );
      return;
    }

    try {
      setLoading(true);

      const profile = await loginUser(email.trim(), password);
      navigateAfterAuth(profile?.role);
    } catch (error: any) {
      isNavigatingRef.current = false;
      let message = error?.message || 'Something went wrong. Please try again.';

      switch (error?.code) {
        case 'auth/invalid-email':
          message = 'Please enter a valid email address.';
          break;

        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
          message = 'The email address or password is incorrect.';
          break;

        case 'auth/user-disabled':
          message = 'This account has been disabled. Please contact support.';
          break;

        case 'auth/too-many-requests':
          message = 'Too many attempts. Please try again later.';
          break;

        case 'auth/network-request-failed':
          message = 'Network error. Please check your internet connection.';
          break;
      }

      Alert.alert('Login Failed', message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ animation: 'none' }} />

      <StatusBar style="dark" />

      <View
        pointerEvents="none"
        style={styles.bottomWaveContainer}
      >
        <WaveBackground />
      </View>

      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>
            <Animated.View
              style={[
                styles.branding,
                {
                  opacity: logoOpacity,
                  transform: [
                    { translateY: logoPosition },
                    { scale: logoScale },
                  ],
                },
              ]}
            >
              <Image
                source={require('../../assets/images/pawlink-logo.png')}
                style={styles.logo}
                resizeMode="contain"
              />

              <Text style={styles.appName}>PawLink</Text>
            </Animated.View>

            <Animated.View
              style={[
                styles.form,
                {
                  opacity: formOpacity,
                  transform: [
                    { translateY: formPosition },
                  ],
                },
              ]}
            >
              <Text style={styles.tagline}>
                Making the right connection, one paw at a time.
              </Text>

              <Text style={styles.heading}>Log In</Text>

              <TextInput
                style={styles.input}
                placeholder="EMAIL ADDRESS"
                placeholderTextColor="#999999"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                value={email}
                onChangeText={setEmail}
                editable={!loading}
                returnKeyType="next"
              />

              <View style={styles.passwordContainer}>
                <TextInput
                  key={
                    showPassword
                      ? 'password-visible'
                      : 'password-hidden'
                  }
                  style={styles.passwordInput}
                  placeholder="PASSWORD"
                  placeholderTextColor="#999999"
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  value={password}
                  onChangeText={setPassword}
                  editable={!loading}
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
                />

                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() =>
                    setShowPassword(previous => !previous)
                  }
                  disabled={loading}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={
                      showPassword
                        ? 'eye-off-outline'
                        : 'eye-outline'
                    }
                    size={21}
                    color="#777777"
                  />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[
                  styles.loginButton,
                  loading && styles.disabledButton,
                ]}
                onPress={handleLogin}
                disabled={loading}
                activeOpacity={0.8}
              >
                <Text style={styles.loginButtonText}>
                  {loading ? 'Please wait...' : 'Log In'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.googleButton,
                  loading && styles.disabledButton,
                ]}
                onPress={handleGoogleSignIn}
                disabled={loading}
                activeOpacity={0.8}
              >
                <Ionicons name="logo-google" size={18} color="#271209" />
                <Text style={styles.googleButtonText}>
                  Continue with Google
                </Text>
              </TouchableOpacity>

              <View style={styles.footer}>
                <Text style={styles.footerText}>
                  Don't have an account?{' '}
                </Text>

                <TouchableOpacity
                  onPress={() => router.replace('/signup' as never)}
                  disabled={loading}
                >
                  <Text style={styles.signupText}>Sign Up</Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  keyboardContainer: {
    flex: 1,
    zIndex: 2,
  },

  scrollContent: {
    flexGrow: 1,
    paddingBottom: 30,
  },

  content: {
    width: '100%',
    alignItems: 'center',
  },

  branding: {
    width: '100%',
    alignItems: 'center',
  },

  logo: {
    width: 500,
    height: 200,
    marginTop: 50,
  },

  appName: {
    fontFamily: 'GochiHand_400Regular',
    fontSize: 42,
    color: '#FF9F4B',
    marginTop: -70,
  },

  tagline: {
    width: '100%',
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
    marginTop: 2,
    marginBottom: 5,
    textAlign: 'center',
    alignSelf: 'center',
  },

  form: {
    width: '100%',
    paddingHorizontal: 25,
    overflow: 'visible',
    marginTop: 0,
  },

  heading: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 24,
    color: '#271209',
    marginBottom: 20,
  },

  input: {
    width: '100%',
    height: 52,
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    paddingHorizontal: 18,
    fontFamily: 'Poppins_400Regular',
    fontSize: 13,
    color: '#271209',
    marginBottom: 15,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    elevation: 3,
  },

  passwordContainer: {
    width: '100%',
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    marginBottom: 15,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    elevation: 3,
  },

  passwordInput: {
    flex: 1,
    height: 52,
    paddingLeft: 18,
    paddingRight: 5,
    fontFamily: 'Poppins_400Regular',
    fontSize: 13,
    color: '#271209',
    includeFontPadding: false,
  },

  eyeButton: {
    height: 52,
    width: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },

  loginButton: {
    width: '100%',
    height: 52,
    backgroundColor: '#1c85f5',
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 5,
  },

  googleButton: {
    width: '100%',
    height: 52,
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  googleButtonText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13.5,
    color: '#271209',
  },

  disabledButton: {
    opacity: 0.6,
  },

  loginButtonText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 14,
    color: '#FFFFFF',
  },

  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
  },

  footerText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
  },

  signupText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#0b3ee6',
  },

  bottomWaveContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 0,
  },
});