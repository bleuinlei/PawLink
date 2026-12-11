import { onAuthStateChanged, type User } from 'firebase/auth';
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  fetchUserProfile,
  getDeviceHasExistingAccount,
  markDeviceHasExistingAccount,
} from '../services/authService';
import { auth } from '../services/firebaseConfig';
import { type UserProfile } from '../services/supabase';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  adminBrowseAsUser: boolean;
  setAdminBrowseAsUser: React.Dispatch<React.SetStateAction<boolean>>;
  loading: boolean;
  hasExistingAccount: boolean;
  refreshProfile: () => Promise<void>;
  setProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  profile: null,
  isAdmin: false,
  adminBrowseAsUser: false,
  setAdminBrowseAsUser: () => {},
  loading: true,
  hasExistingAccount: false,
  refreshProfile: async () => {},
  setProfile: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminBrowseAsUser, setAdminBrowseAsUser] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [flagReady, setFlagReady] = useState(false);
  const [hasExistingAccount, setHasExistingAccount] = useState(false);
  const authEventVersionRef = useRef(0);

  const isAdmin = profile?.role === 'admin';

  useEffect(() => {
    if (!isAdmin) {
      setAdminBrowseAsUser(false);
    }
  }, [isAdmin]);

  const refreshProfile = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      setProfile(null);
      setAdminBrowseAsUser(false);
      return;
    }
    const fetched = await fetchUserProfile(uid);
    if (auth.currentUser?.uid !== uid) return;
    setProfile(fetched);
    if (fetched?.role !== 'admin') {
      setAdminBrowseAsUser(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    getDeviceHasExistingAccount().then((exists) => {
      if (!mounted) return;
      if (exists) setHasExistingAccount(true);
      setFlagReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      const version = ++authEventVersionRef.current;
      setAdminBrowseAsUser(false);
      setFirebaseUser(user);

      if (user) {
        setHasExistingAccount(true);
        void markDeviceHasExistingAccount();
        const fetched = await fetchUserProfile(user.uid);
        if (version !== authEventVersionRef.current) return;
        setProfile(fetched);
      } else {
        setProfile(null);
      }

      setAuthReady(true);
    });

    return () => {
      authEventVersionRef.current += 1;
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        isAdmin,
        adminBrowseAsUser,
        setAdminBrowseAsUser,
        loading: !authReady || !flagReady,
        hasExistingAccount,
        refreshProfile,
        setProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);