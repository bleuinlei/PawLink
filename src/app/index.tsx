import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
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
import { useAuth } from '../context/AuthContext';
import {
  loginUser,
  markDeviceHasExistingAccount,
  registerUser,
  signInWithGoogle,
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

export default function IndexScreen() {
  const { height } = useWindowDimensions();
  const pathname = usePathname();
  const {
    firebaseUser,
    profile,
    isAdmin,
    setAdminBrowseAsUser,
    loading: authLoading,
    hasExistingAccount,
  } = useAuth();

  const [authMode, setAuthMode] = useState<'login' | 'signup'>('signup');
  const [formInteractive, setFormInteractive] = useState(false);

  // Shared / Login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Sign Up specific fields
  const [fullName, setFullName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showOtherDetails, setShowOtherDetails] = useState(false);
  const [gender, setGender] = useState('Prefer not to say');
  const [location, setLocation] = useState('');

  const [submitting, setSubmitting] = useState(false);

  // Track when the splash + centered logo intro has finished
  const [introFinished, setIntroFinished] = useState(false);
  const hasStartedFormAnim = useRef(false);
  const hasAutoRedirected = useRef(false);

  const fieldsScrollRef = useRef<ScrollViewRef>(null);
  const emailInputRef = useRef<TextInputRef>(null);
  const passwordInputRef = useRef<TextInputRef>(null);
  const confirmPasswordInputRef = useRef<TextInputRef>(null);
  const locationInputRef = useRef<TextInputRef>(null);

  const orangeOpacity = useRef(new Animated.Value(1)).current;
  const openingWavePosition = useRef(new Animated.Value(0)).current;
  const openingWaveOpacity = useRef(new Animated.Value(1)).current;
  const bottomWaveOpacity = useRef(new Animated.Value(0)).current;

  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.5)).current;
  const logoPosition = useRef(new Animated.Value(height * 0.34)).current;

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
    if (!firebaseUser) {
      hasAutoRedirected.current = false;
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (!hasStartedFormAnim.current) {
      setAuthMode(hasExistingAccount ? 'login' : 'signup');
    }
  }, [hasExistingAccount]);

  // Immediate redirect for already-logged-in users on `/` without waiting for intro timers
  useEffect(() => {
    if (authLoading || hasAutoRedirected.current) return;
    if (pathname !== '/') return;

    if (firebaseUser && !profile?.is_suspended) {
      hasAutoRedirected.current = true;
      if (isAdmin) {
        setAdminBrowseAsUser(false);
        router.replace('/admin' as never);
      } else {
        router.replace('/home' as never);
      }
    }
  }, [
    authLoading,
    firebaseUser,
    profile,
    isAdmin,
    setAdminBrowseAsUser,
    pathname,
  ]);

  // Phase 1: Orange screen -> waves -> PawLink logo & text centered
  useEffect(() => {
    logoPosition.setValue(height * 0.34);

    const introAnimation = Animated.sequence([
      Animated.delay(500),

      Animated.parallel([
        Animated.timing(openingWavePosition, {
          toValue: height * 0.55,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(orangeOpacity, {
          toValue: 0,
          duration: 600,
          useNativeDriver: true,
        }),
      ]),

      Animated.parallel([
        Animated.timing(openingWaveOpacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(bottomWaveOpacity, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
      ]),

      Animated.parallel([
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 350,
          useNativeDriver: true,
        }),
        Animated.spring(logoScale, {
          toValue: 1,
          friction: 6,
          tension: 55,
          useNativeDriver: true,
        }),
      ]),

      Animated.delay(350),
    ]);

    introAnimation.start(({ finished }) => {
      if (finished) {
        setIntroFinished(true);
      }
    });

    return () => introAnimation.stop();
  }, [
    height,
    orangeOpacity,
    openingWavePosition,
    openingWaveOpacity,
    bottomWaveOpacity,
    logoOpacity,
    logoScale,
    logoPosition,
  ]);

  // Phase 2: Once intro finishes and user is not signed in, reveal Log In or Sign Up
  useEffect(() => {
    if (!introFinished || authLoading || hasAutoRedirected.current) {
      return;
    }

    if (pathname !== '/') return;

    if (firebaseUser && !profile?.is_suspended) {
      hasAutoRedirected.current = true;
      if (isAdmin) {
        setAdminBrowseAsUser(false);
        router.replace('/admin' as never);
      } else {
        router.replace('/home' as never);
      }
      return;
    }

    if (!hasStartedFormAnim.current) {
      hasStartedFormAnim.current = true;
      setAuthMode(hasExistingAccount ? 'login' : 'signup');

      Animated.sequence([
        Animated.timing(logoPosition, {
          toValue: 0,
          duration: 550,
          useNativeDriver: true,
        }),

        Animated.parallel([
          Animated.timing(formOpacity, {
            toValue: 1,
            duration: 400,
            useNativeDriver: true,
          }),

          Animated.timing(formPosition, {
            toValue: 0,
            duration: 450,
            useNativeDriver: true,
          }),
        ]),
      ]).start(({ finished }) => {
        if (finished) {
          setFormInteractive(true);
        }
      });
    }
  }, [
    introFinished,
    authLoading,
    hasExistingAccount,
    firebaseUser,
    profile,
    isAdmin,
    setAdminBrowseAsUser,
    pathname,
    logoPosition,
    formOpacity,
    formPosition,
  ]);

  const toggleOtherDetails = () => {
    if (!formInteractive) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setShowOtherDetails((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => scrollFieldIntoView(180), 120);
      } else {
        setTimeout(scrollFieldsToTop, 120);
      }
      return next;
    });
  };

  const handleGoogleSignIn = async () => {
    if (!formInteractive || submitting) return;

    try {
      setSubmitting(true);

      const userProfile = await signInWithGoogle();
      if (!userProfile) return;

      hasAutoRedirected.current = true;
      if (userProfile.role === 'admin') {
        setAdminBrowseAsUser(false);
        router.replace('/admin' as never);
      } else {
        router.replace('/home' as never);
      }
    } catch (error: any) {
      Alert.alert(
        'Google Sign-In Failed',
        error?.message || 'Unable to sign in with Google. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async () => {
    if (!formInteractive || submitting) return;

    if (!email.trim() || !password) {
      Alert.alert(
        'Missing Information',
        'Please enter your email address and password.'
      );
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      Alert.alert('Invalid Email', 'Please enter a valid email address.');
      return;
    }

    try {
      setSubmitting(true);

      const userProfile = await loginUser(email.trim(), password);
      await markDeviceHasExistingAccount();
      hasAutoRedirected.current = true;

      if (userProfile?.role === 'admin') {
        setAdminBrowseAsUser(false);
        router.replace('/admin' as never);
      } else {
        router.replace('/home' as never);
      }
    } catch (error: any) {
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
      setSubmitting(false);
    }
  };

  const handleSignup = async () => {
    if (!formInteractive || submitting) return;

    scrollFieldsToTop();

    const missingFields: string[] = [];

    if (!fullName.trim()) missingFields.push('Full Name');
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

      await registerUser({
        fullName: fullName.trim(),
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
              setAuthMode('login');
              setPassword('');
              setConfirmPassword('');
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

  const submitSignupFromKeyboard = () => {
    if (!formInteractive) return;
    Keyboard.dismiss();
    scrollFieldsToTop();
    void handleSignup();
  };

  const inputsEditable = formInteractive && !submitting;

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      {/* Permanent wave background */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bottomWaveContainer,
          { opacity: bottomWaveOpacity },
        ]}
      >
        <WaveBackground />
      </Animated.View>

      {/* Temporary opening waves */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.openingWaveContainer,
          {
            opacity: openingWaveOpacity,
            transform: [
              { translateY: openingWavePosition },
            ],
          },
        ]}
      >
        <WaveBackground />
      </Animated.View>

      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.content}>
          {/* Fixed PawLink logo and text */}
          <Animated.View
            pointerEvents="none"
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

          {/* Form contents (blocked from touches & typing until revealed) */}
          <Animated.View
            pointerEvents={formInteractive ? 'auto' : 'none'}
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

            {authMode === 'login' ? (
              <>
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
                  editable={inputsEditable}
                  returnKeyType="next"
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                />

                <View style={styles.passwordContainer}>
                  <TextInput
                    ref={passwordInputRef}
                    key={
                      showPassword
                        ? 'login-password-visible'
                        : 'login-password-hidden'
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
                    editable={inputsEditable}
                    returnKeyType="done"
                    onSubmitEditing={handleLogin}
                  />

                  <TouchableOpacity
                    style={styles.eyeButton}
                    onPress={() => setShowPassword((prev) => !prev)}
                    disabled={!inputsEditable}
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
                    styles.primaryButton,
                    submitting && styles.disabledButton,
                  ]}
                  onPress={handleLogin}
                  disabled={!inputsEditable}
                  activeOpacity={0.8}
                >
                  <Text style={styles.primaryButtonText}>
                    {submitting ? 'Please wait...' : 'Log In'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.googleButton,
                    submitting && styles.disabledButton,
                  ]}
                  onPress={handleGoogleSignIn}
                  disabled={!inputsEditable}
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
                    disabled={!inputsEditable}
                  >
                    <Text style={styles.linkText}>Sign Up</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.heading}>Create Account</Text>

                <ScrollView
                  ref={fieldsScrollRef}
                  style={styles.fieldsScroll}
                  contentContainerStyle={styles.fieldsScrollContent}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  <TextInput
                    style={styles.input}
                    placeholder="FULL NAME"
                    placeholderTextColor="#999999"
                    autoCapitalize="words"
                    value={fullName}
                    onChangeText={setFullName}
                    onFocus={() => scrollFieldIntoView(0)}
                    editable={inputsEditable}
                    returnKeyType="next"
                    onSubmitEditing={() => emailInputRef.current?.focus()}
                  />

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
                    onFocus={() => scrollFieldIntoView(40)}
                    editable={inputsEditable}
                    returnKeyType="next"
                    onSubmitEditing={() => passwordInputRef.current?.focus()}
                  />

                  <View style={styles.passwordContainer}>
                    <TextInput
                      ref={passwordInputRef}
                      key={
                        showPassword
                          ? 'signup-password-visible'
                          : 'signup-password-hidden'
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
                      onFocus={() => scrollFieldIntoView(90)}
                      editable={inputsEditable}
                      returnKeyType="next"
                      onSubmitEditing={() =>
                        confirmPasswordInputRef.current?.focus()
                      }
                    />

                    <TouchableOpacity
                      style={styles.eyeButton}
                      onPress={() => setShowPassword((prev) => !prev)}
                      disabled={!inputsEditable}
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
                      onFocus={() => scrollFieldIntoView(140)}
                      editable={inputsEditable}
                      returnKeyType={showOtherDetails ? 'next' : 'done'}
                      onSubmitEditing={() => {
                        if (showOtherDetails) {
                          locationInputRef.current?.focus();
                        } else {
                          submitSignupFromKeyboard();
                        }
                      }}
                    />

                    <TouchableOpacity
                      style={styles.eyeButton}
                      onPress={() =>
                        setShowConfirmPassword((prev) => !prev)
                      }
                      disabled={!inputsEditable}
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

                  <TouchableOpacity
                    style={styles.dropdownToggle}
                    onPress={toggleOtherDetails}
                    disabled={!inputsEditable}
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
                            disabled={!inputsEditable}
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
                        onFocus={() => scrollFieldIntoView(260)}
                        editable={inputsEditable}
                        returnKeyType="done"
                        onSubmitEditing={submitSignupFromKeyboard}
                      />
                    </View>
                  )}
                </ScrollView>

                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    submitting && styles.disabledButton,
                  ]}
                  onPress={handleSignup}
                  disabled={!inputsEditable}
                  activeOpacity={0.8}
                >
                  <Text style={styles.primaryButtonText}>
                    {submitting ? 'Please wait...' : 'Sign Up'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.googleButton,
                    submitting && styles.disabledButton,
                  ]}
                  onPress={handleGoogleSignIn}
                  disabled={!inputsEditable}
                  activeOpacity={0.8}
                >
                  <Ionicons name="logo-google" size={18} color="#271209" />
                  <Text style={styles.googleButtonText}>
                    Continue with Google
                  </Text>
                </TouchableOpacity>

                <View style={styles.footer}>
                  <Text style={styles.footerText}>
                    Already have an account?{' '}
                  </Text>

                  <TouchableOpacity
                    onPress={() => router.replace('/login' as never)}
                    disabled={!inputsEditable}
                  >
                    <Text style={styles.linkText}>Log In</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>

      {/* Full orange opening screen */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orangeBackground,
          { opacity: orangeOpacity },
        ]}
      />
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
    height: 215,
    marginHorizontal: -10,
    flexGrow: 0,
  },

  fieldsScrollContent: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 10,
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

  primaryButton: {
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

  primaryButtonText: {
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

  linkText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#0b3ee6',
  },

  bottomWaveContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 0,
  },

  openingWaveContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 1,
  },

  orangeBackground: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#FF9F4B',
    zIndex: 5,
    elevation: 5,
  },
});