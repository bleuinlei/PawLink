import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  sendEmailVerification,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updateEmail,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import { auth } from './firebaseConfig';
import { supabase, type UserProfile } from './supabase';

export const EXISTING_ACCOUNT_KEY = 'pawlink_has_existing_account';

const DEFAULT_WEB_CLIENT_ID =
  '247168769333-bbn2jdjqck8qtaqjg6k6f85ofju3tbr7.apps.googleusercontent.com';

let isGoogleConfigured = false;

export function isRunningInExpoGo(): boolean {
  return false;
}

export function normalizeGoogleAvatarUrl(url?: string | null): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return '';

  return trimmed
    .replace(/=s\d+-c(?=$|[?&])/i, '=s400-c')
    .replace(/\/s\d+-c\//i, '/s400-c/');
}

function getGoogleSigninModule():
  | typeof import('@react-native-google-signin/google-signin')
  | null {
  if (isRunningInExpoGo()) {
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-google-signin/google-signin');
  } catch {
    return null;
  }
}

export function ensureGoogleConfigured(): void {
  if (isGoogleConfigured) return;

  const mod = getGoogleSigninModule();
  if (!mod) return;

  const webClientId =
    process.env.EXPO_PUBLIC_FIREBASE_WEB_CLIENT_ID || DEFAULT_WEB_CLIENT_ID;
  mod.GoogleSignin.configure({
    webClientId,
    offlineAccess: false,
  });
  isGoogleConfigured = true;
}

export interface SignUpPayload {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  email: string;
  gender: string;
  location: string;
  password: string;
}

export async function markDeviceHasExistingAccount(): Promise<void> {
  try {
    await AsyncStorage.setItem(EXISTING_ACCOUNT_KEY, 'true');
  } catch (error) {
    console.error('Failed to save existing account flag:', error);
  }
}

export async function getDeviceHasExistingAccount(): Promise<boolean> {
  try {
    const value = await AsyncStorage.getItem(EXISTING_ACCOUNT_KEY);
    if (value === 'true') {
      return true;
    }

    const { count, error } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true });

    if (!error && (count ?? 0) > 0) {
      await AsyncStorage.setItem(EXISTING_ACCOUNT_KEY, 'true');
      return true;
    }

    return false;
  } catch (error) {
    console.error('Failed to read existing account flag:', error);
    return false;
  }
}

export async function clearLocalMessagesOnLogout(): Promise<void> {
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const messageKeys = allKeys.filter(
      (key) =>
        key.toLowerCase().includes('message') ||
        key.toLowerCase().includes('chat') ||
        key.toLowerCase().includes('conversation')
    );
    if (messageKeys.length > 0) {
      await AsyncStorage.multiRemove(messageKeys);
    }
  } catch (error) {
    console.error('Failed to clear local messages on logout:', error);
  }
}

export async function registerUser(
  payload: SignUpPayload
): Promise<UserProfile> {
  const cleanFirst = (payload.firstName ?? '').trim();
  const cleanLast = (payload.lastName ?? '').trim();
  const combinedFromParts = `${cleanFirst} ${cleanLast}`.trim();
  const resolvedFullName = (payload.fullName ?? '').trim() || combinedFromParts;

  const credential = await createUserWithEmailAndPassword(
    auth,
    payload.email.trim(),
    payload.password
  );

  await updateProfile(credential.user, {
    displayName: resolvedFullName,
  });

  await sendEmailVerification(credential.user);

  const profileData: UserProfile = {
    id: credential.user.uid,
    first_name: cleanFirst,
    last_name: cleanLast,
    full_name: resolvedFullName,
    email: payload.email.trim().toLowerCase(),
    gender: payload.gender || 'Prefer not to say',
    location: payload.location.trim(),
    avatar_url: '',
    role: 'user',
    is_suspended: false,
  };

  const { data, error } = await supabase
    .from('profiles')
    .upsert(profileData)
    .select()
    .single();

  if (error) throw error;

  await signOut(auth);

  return data as UserProfile;
}

export async function loginUser(
  email: string,
  password: string
): Promise<UserProfile> {
  const credential = await signInWithEmailAndPassword(
    auth,
    email.trim(),
    password
  );

  if (!credential.user.emailVerified) {
    try {
      await sendEmailVerification(credential.user);
    } catch {
      // Ignore resend errors and still block unverified login
    }
    await signOut(auth);
    throw new Error(
      'Please verify your email address before logging in. We sent a verification link to your inbox.'
    );
  }

  await markDeviceHasExistingAccount();

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', credential.user.uid)
    .single();

  if (error || !data) {
    const fallback: UserProfile = {
      id: credential.user.uid,
      first_name: '',
      last_name: '',
      full_name: credential.user.displayName || email.split('@')[0],
      email: credential.user.email || email.trim().toLowerCase(),
      gender: 'Prefer not to say',
      location: '',
      avatar_url: '',
      role: 'user',
      is_suspended: false,
    };
    const { data: created, error: insertError } = await supabase
      .from('profiles')
      .upsert(fallback)
      .select()
      .single();
    if (insertError) throw insertError;
    return created as UserProfile;
  }

  if (data.is_suspended) {
    await signOut(auth);
    throw new Error('Your account has been suspended by an administrator.');
  }

  return data as UserProfile;
}

export async function completeGoogleSignIn(
  idToken: string
): Promise<UserProfile> {
  if (!idToken) {
    throw new Error('No Google ID token was returned.');
  }

  const credential = GoogleAuthProvider.credential(idToken);
  const authResult = await signInWithCredential(auth, credential);
  const user = authResult.user;

  await markDeviceHasExistingAccount();

  const { data: existing, error: fetchError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.uid)
    .single();

  if (existing && !fetchError) {
    if (existing.is_suspended) {
      await signOut(auth);
      throw new Error('Your account has been suspended by an administrator.');
    }

    const resolvedAvatar = normalizeGoogleAvatarUrl(
      existing.avatar_url || user.photoURL || ''
    );

    const { data: updated, error: updateError } = await supabase
      .from('profiles')
      .update({
        full_name:
          existing.full_name ||
          user.displayName ||
          user.email?.split('@')[0] ||
          'PawLink User',
        email: (user.email || existing.email || '').toLowerCase(),
        avatar_url: resolvedAvatar,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.uid)
      .select()
      .single();

    if (updateError) throw updateError;
    return updated as UserProfile;
  }

  const newProfile: UserProfile = {
    id: user.uid,
    first_name: '',
    last_name: '',
    full_name: user.displayName || user.email?.split('@')[0] || 'PawLink User',
    email: (user.email || '').toLowerCase(),
    gender: 'Prefer not to say',
    location: '',
    avatar_url: normalizeGoogleAvatarUrl(user.photoURL),
    role: 'user',
    is_suspended: false,
  };

  const { data: created, error: insertError } = await supabase
    .from('profiles')
    .upsert(newProfile)
    .select()
    .single();

  if (insertError) throw insertError;
  return created as UserProfile;
}

export async function signInWithGoogle(): Promise<UserProfile | null> {
  if (isRunningInExpoGo()) {
    throw new Error(
      'Google Sign-In requires the PawLink EAS development build and is not available in Expo Go.'
    );
  }

  const mod = getGoogleSigninModule();
  if (!mod) {
    throw new Error('Google Sign-In module is unavailable in this build.');
  }

  ensureGoogleConfigured();
  await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await mod.GoogleSignin.signIn();

  if (response.type === 'cancelled') {
    return null;
  }

  const idToken = response.data?.idToken;
  if (!idToken) {
    throw new Error('Google Sign-In did not return an ID token.');
  }

  return completeGoogleSignIn(idToken);
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', uid)
    .single();

  if (error) return null;
  return data as UserProfile;
}

export async function updateUserProfileData(
  uid: string,
  updates: Partial<UserProfile>,
  passwordChange?: { currentPassword: string; newPassword: string }
): Promise<UserProfile> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('No authenticated user found.');

  if (updates.full_name) {
    await updateProfile(currentUser, { displayName: updates.full_name });
  }

  if (
    updates.email &&
    updates.email.trim().toLowerCase() !== currentUser.email?.toLowerCase()
  ) {
    if (!passwordChange?.currentPassword) {
      throw new Error(
        'Enter your current password to change your email address.'
      );
    }
    const cred = EmailAuthProvider.credential(
      currentUser.email!,
      passwordChange.currentPassword
    );
    await reauthenticateWithCredential(currentUser, cred);
    await updateEmail(currentUser, updates.email.trim());
  }

  if (passwordChange?.newPassword) {
    if (!passwordChange.currentPassword) {
      throw new Error('Enter your current password to set a new password.');
    }
    const cred = EmailAuthProvider.credential(
      currentUser.email!,
      passwordChange.currentPassword
    );
    await reauthenticateWithCredential(currentUser, cred);
    await updatePassword(currentUser, passwordChange.newPassword);
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq('id', uid)
    .select()
    .single();

  if (error) throw error;
  return data as UserProfile;
}

export async function logoutUser(): Promise<void> {
  await clearLocalMessagesOnLogout();
  try {
    const mod = getGoogleSigninModule();
    if (mod) {
      await mod.GoogleSignin.signOut();
    }
  } catch {
    // Ignore if user signed in via email/password or in Expo Go
  }
  await signOut(auth);
}

export type { UserProfile };
