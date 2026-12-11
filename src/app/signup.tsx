import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
  useWindowDimensions,
} from 'react-native';

import WaveBackground from '../components/auth/WaveBackground';
import {
  isRunningInExpoGo,
  registerUser,
  signInWithGoogle,
  type UserProfile,
} from '../services/authService';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const GENDERS = ['Female', 'Male', 'Prefer not to say'];

type ScrollViewRef = React.ComponentRef<typeof ScrollView>;
type TextInputRef = React.ComponentRef<typeof TextInput>;

export default function SignupScreen() {
  const { height } = useWindowDimensions();

  // Required fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Optional dropdown fields
  const [showOtherDetails, setShowOtherDetails] = useState(false);
  const [gender, setGender] = useState('Prefer not to say');
  const [location, setLocation] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const isNavigatingRef = useRef(false);

  const isBusy = submitting || googleLoading;

  // Refs for scrolling and focusing inputs in order
  const fieldsScrollRef = useRef<ScrollViewRef>(null);
  const lastNameInputRef = useRef<TextInputRef>(null);
  const emailInputRef = useRef<TextInputRef>(null);
  const passwordInputRef = useRef<TextInputRef>(null);
  const confirmPasswordInputRef = useRef<TextInputRef>(null);
  const locationInputRef = useRef<TextInputRef>(null);

  // Logo and PawLink text
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.5)).current;
  const logoPosition = useRef(new Animated.Value(height * 0.34)).current;

  // Sign Up contents
  const formOpacity = useRef(new Animated.Value(0)).current;
  const formPosition = useRef(new Animated.Value(80)).current;

  const scrollFieldsToTop = () => {
    fieldsScrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const scrollFieldIntoView = (yOffset: number) => {
    fieldsScrollRef.current?.scrollTo({ y: yOffset, animated: true });
  };

  useEffect(() => {
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const sub = Keyboard.addListener(hideEvent, scrollFieldsToTop);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    logoPosition.setValue(height * 0.34);

    const animation = Animated.sequence([
      // 1. PawLink logo pops up in the center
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

      // 2. Keep logo in the center briefly
      Animated.delay(500),

      // 3. Move logo to its final position
      Animated.timing(logoPosition, {
        toValue: 0,
        duration: 900,
        useNativeDriver: true,
      }),

      // 4. Slide Sign Up contents upward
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

  const toggleOtherDetails = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setShowOtherDetails((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => scrollFieldIntoView(220), 120);
      } else {
        setTimeout(scrollFieldsToTop, 120);
      }
      return next;
    });
  };

  const handleSignup = async () => {
    if (isBusy || isNavigatingRef.current) return;

    scrollFieldsToTop();

    const missingFields: string[] = [];

    if (!firstName.trim()) missingFields.push('First Name');
    if (!lastName.trim()) missingFields.push('Last Name');
    if (!email.trim()) missingFields.push('Email Address');
    if (!password) missingFields.push('Password');
    if (!confirmPassword) missingFields.push('Confirm Password');

    if (missingFields.length > 0) {
      Alert.alert(
        'Missing Information',
        missingFields.length === 1
          ? `Please enter your ${missingFields[0]}.`
          : `Please fill in the following required fields:\n• ${missingFields.join('\n• ')}`
      );
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email.trim())) {
      Alert.alert('Invalid Email', 'Please enter a valid email address.');
      return;
    }

    if (password.length < 6) {
      Alert.alert(
        'Weak Password',
        'Your password must be at least 6 characters long.'
      );
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert('Password Mismatch', 'Your passwords do not match.');
      return;
    }

    try {
      setSubmitting(true);

      const cleanFirst = firstName.trim();
      const cleanLast = lastName.trim();

      await registerUser({
        firstName: cleanFirst,
        lastName: cleanLast,
        fullName: `${cleanFirst} ${cleanLast}`.trim(),
        email: email.trim().toLowerCase(),
        password,
        gender,
        location: location.trim(),
      });

      Alert.alert(
        'Verify Your Email',
        'We sent a verification link to your email address. Please verify your email (check spam/junk too) before logging in.',
        [
          {
            text: 'Go to Log In',
            onPress: () => {
              if (isNavigatingRef.current) return;
              isNavigatingRef.current = true;
              router.replace('/login' as never);
            },
          },
        ]
      );
    } catch (error: any) {
      let message = error?.message || 'Something went wrong. Please try again.';

      switch (error?.code) {
        case 'auth/email-already-in-use':
          message = 'This email address is already registered.';
          break;

        case 'auth/invalid-email':
          message = 'Please enter a valid email address.';
          break;

        case 'auth/weak-password':
          message = 'Your password is too weak. Use at least 6 characters.';
          break;

        case 'auth/network-request-failed':
          message = 'Network error. Please check your internet connection.';
          break;

        case 'auth/too-many-requests':
          message = 'Too many attempts. Please try again later.';
          break;
      }

      Alert.alert('Sign Up Failed', message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isBusy || isNavigatingRef.current) return;

    if (isRunningInExpoGo()) {
      Alert.alert(
        'Development Build Required',
        'Google Sign-In uses a native module and works in your EAS development build rather than Expo Go. You can use email and password sign-up here in Expo Go.'
      );
      return;
    }

    try {
      setGoogleLoading(true);

      const userProfile: UserProfile | null = await signInWithGoogle();
      if (!userProfile) return;

      if (isNavigatingRef.current) return;
      isNavigatingRef.current = true;

      if (userProfile.role === 'admin') {
        router.replace('/admin' as never);
      } else {
        router.replace('/home' as never);
      }
    } catch (error: any) {
      isNavigatingRef.current = false;

      if (error?.code === 'SIGN_IN_CANCELLED' || error?.code === 'IN_PROGRESS') {
        return;
      }

      if (error?.code === 'PLAY_SERVICES_NOT_AVAILABLE') {
        Alert.alert(
          'Google Play Services Required',
          'Google Play Services is unavailable or outdated on this device.'
        );
        return;
      }

      Alert.alert(
        'Google Sign-In Failed',
        error?.message || 'Could not sign in with Google. Please try again.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  const submitFromKeyboard = () => {
    Keyboard.dismiss();
    scrollFieldsToTop();
    void handleSignup();
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      {/* Permanent wave background */}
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
        <View style={styles.content}>
          {/* Fixed PawLink logo and text */}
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

          {/* Sign Up contents */}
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
            {/* Fixed Tagline & Heading */}
            <Text style={styles.tagline}>
              Making the right connection, one paw at a time.
            </Text>

            <Text style={styles.heading}>Create Account</Text>

            {/* Scrollable Fields Container */}
            <ScrollView
              ref={fieldsScrollRef}
              style={styles.fieldsScroll}
              contentContainerStyle={styles.fieldsScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* First & Last Name (Required) */}
              <View style={styles.nameRow}>
                <TextInput
                  style={styles.halfInput}
                  placeholder="FIRST NAME"
                  placeholderTextColor="#999999"
                  autoCapitalize="words"
                  value={firstName}
                  onChangeText={setFirstName}
                  onFocus={() => scrollFieldIntoView(0)}
                  editable={!isBusy}
                  returnKeyType="next"
                  onSubmitEditing={() => lastNameInputRef.current?.focus()}
                />

                <TextInput
                  ref={lastNameInputRef}
                  style={styles.halfInput}
                  placeholder="LAST NAME"
                  placeholderTextColor="#999999"
                  autoCapitalize="words"
                  value={lastName}
                  onChangeText={setLastName}
                  onFocus={() => scrollFieldIntoView(0)}
                  editable={!isBusy}
                  returnKeyType="next"
                  onSubmitEditing={() => emailInputRef.current?.focus()}
                />
              </View>

              {/* Email (Required) */}
              <TextInput
                ref={emailInputRef}
                style={styles.input}
                placeholder="EMAIL ADDRESS"
                placeholderTextColor="#999999"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                value={email}
                onChangeText={setEmail}
                onFocus={() => scrollFieldIntoView(60)}
                editable={!isBusy}
                returnKeyType="next"
                onSubmitEditing={() => passwordInputRef.current?.focus()}
              />

              {/* Password (Required) */}
              <View style={styles.passwordContainer}>
                <TextInput
                  ref={passwordInputRef}
                  key={showPassword ? 'password-visible' : 'password-hidden'}
                  style={styles.passwordInput}
                  placeholder="PASSWORD"
                  placeholderTextColor="#999999"
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  value={password}
                  onChangeText={setPassword}
                  onFocus={() => scrollFieldIntoView(120)}
                  editable={!isBusy}
                  returnKeyType="next"
                  onSubmitEditing={() =>
                    confirmPasswordInputRef.current?.focus()
                  }
                />

                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() => setShowPassword((previous) => !previous)}
                  disabled={isBusy}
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

              {/* Confirm Password (Required) */}
              <View style={styles.passwordContainer}>
                <TextInput
                  ref={confirmPasswordInputRef}
                  key={
                    showConfirmPassword
                      ? 'confirm-visible'
                      : 'confirm-hidden'
                  }
                  style={styles.passwordInput}
                  placeholder="CONFIRM PASSWORD"
                  placeholderTextColor="#999999"
                  secureTextEntry={!showConfirmPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  onFocus={() => scrollFieldIntoView(180)}
                  editable={!isBusy}
                  returnKeyType={showOtherDetails ? 'next' : 'done'}
                  onSubmitEditing={() => {
                    if (showOtherDetails) {
                      locationInputRef.current?.focus();
                    } else {
                      submitFromKeyboard();
                    }
                  }}
                />

                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() =>
                    setShowConfirmPassword((previous) => !previous)
                  }
                  disabled={isBusy}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={
                      showConfirmPassword
                        ? 'eye-off-outline'
                        : 'eye-outline'
                    }
                    size={21}
                    color="#777777"
                  />
                </TouchableOpacity>
              </View>

              {/* Optional Other Details Dropdown (Gender & Location) */}
              <TouchableOpacity
                style={styles.dropdownToggle}
                onPress={toggleOtherDetails}
                disabled={isBusy}
                activeOpacity={0.8}
              >
                <Text style={styles.dropdownToggleText}>
                  {showOtherDetails
                    ? 'Hide Other Details'
                    : 'Add Gender & Location (Optional)'}
                </Text>
                <Ionicons
                  name={showOtherDetails ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color="#777777"
                />
              </TouchableOpacity>

              {showOtherDetails && (
                <View style={styles.dropdownContent}>
                  <View style={styles.genderRow}>
                    {GENDERS.map((g) => (
                      <TouchableOpacity
                        key={g}
                        style={[
                          styles.genderChip,
                          gender === g && styles.genderChipActive,
                        ]}
                        onPress={() => setGender(g)}
                        disabled={isBusy}
                      >
                        <Text
                          style={[
                            styles.genderChipText,
                            gender === g && styles.genderChipTextActive,
                          ]}
                        >
                          {g}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <TextInput
                    ref={locationInputRef}
                    style={styles.input}
                    placeholder="LOCATION (CITY, PROVINCE)"
                    placeholderTextColor="#999999"
                    autoCapitalize="words"
                    value={location}
                    onChangeText={setLocation}
                    onFocus={() => scrollFieldIntoView(300)}
                    editable={!isBusy}
                    returnKeyType="done"
                    onSubmitEditing={submitFromKeyboard}
                  />
                </View>
              )}
            </ScrollView>

            {/* Sign Up Button */}
            <TouchableOpacity
              style={[
                styles.signupButton,
                isBusy && styles.disabledButton,
              ]}
              onPress={handleSignup}
              disabled={isBusy}
              activeOpacity={0.8}
            >
              <Text style={styles.signupButtonText}>
                {submitting ? 'Creating Account...' : 'Sign Up'}
              </Text>
            </TouchableOpacity>

            {/* Google Sign-In Button */}
            <TouchableOpacity
              style={[
                styles.googleButton,
                isBusy && styles.disabledButton,
              ]}
              onPress={handleGoogleSignIn}
              disabled={isBusy}
              activeOpacity={0.8}
            >
              <Ionicons name="logo-google" size={18} color="#271209" />
              <Text style={styles.googleButtonText}>
                {googleLoading
                  ? 'Signing in with Google...'
                  : 'Continue with Google'}
              </Text>
            </TouchableOpacity>

            {/* Login Link */}
            <View style={styles.footer}>
              <Text style={styles.footerText}>
                Already have an account?{' '}
              </Text>

              <TouchableOpacity
                onPress={() => {
                  if (isNavigatingRef.current) return;
                  isNavigatingRef.current = true;
                  router.replace('/login' as never);
                }}
                disabled={isBusy}
              >
                <Text style={styles.loginText}>Log In</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </View>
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
    marginBottom: 14,
  },

  fieldsScroll: {
    width: 'auto',
    height: 195,
    marginHorizontal: -10,
    flexGrow: 0,
  },

  fieldsScrollContent: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 10,
  },

  nameRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 15,
  },

  halfInput: {
    flex: 1,
    height: 52,
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    paddingHorizontal: 16,
    fontFamily: 'Poppins_400Regular',
    fontSize: 13,
    color: '#271209',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    elevation: 3,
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

  dropdownToggle: {
    width: '100%',
    height: 46,
    backgroundColor: '#FFF7ED',
    borderRadius: 30,
    paddingHorizontal: 18,
    marginBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },

  dropdownToggleText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12.5,
    color: '#EA7A24',
  },

  dropdownContent: {
    width: '100%',
  },

  genderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 15,
  },

  genderChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },

  genderChipActive: {
    backgroundColor: '#FFF3E4',
  },

  genderChipText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#4B5563',
  },

  genderChipTextActive: {
    fontFamily: 'Poppins_600SemiBold',
    color: '#EA7A24',
  },

  signupButton: {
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
    height: 50,
    backgroundColor: '#FFFFFF',
    borderRadius: 30,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },

  googleButtonText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: '#271209',
  },

  disabledButton: {
    opacity: 0.6,
  },

  signupButtonText: {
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

  loginText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#0b3ee6',
  },

  bottomWaveContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 0,
  },
});