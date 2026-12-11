import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Image,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../context/AuthContext';
import { logoutUser } from '../services/authService';
import { auth } from '../services/firebaseConfig';
import { supabase } from '../services/supabase';

const SETTINGS_STORAGE_KEY = '@pawlink_user_settings';
const LOCATION_BACKUP_KEY = '@pawlink_saved_location';
const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

type UserSettingsState = {
  pushNotifications: boolean;
  adoptionUpdates: boolean;
  messageAlerts: boolean;
  showLocationOnListings: boolean;
};

const DEFAULT_SETTINGS: UserSettingsState = {
  pushNotifications: true,
  adoptionUpdates: true,
  messageAlerts: true,
  showLocationOnListings: true,
};

const MENU_ROUTES: Record<string, string> = {
  Home: '/home',
  Favorites: '/favorites',
  Messages: '/messages',
  Notifications: '/notification',
  'My Adoption Requests': '/my-adoption-requests',
  'My Pet Listings': '/my-pet-listings',
  'Adoption Management': '/adoption-management',
  'Admin Panel': '/admin',
  'My Profile': '/profile',
  Settings: '/settings',
  'Help & Support': '/help-support',
};

function isMessageUnreadForUser(msg: any, userId: string): boolean {
  if (!msg || !userId) return false;
  const senderId = String(msg.sender_id ?? msg.user_id ?? '').trim();
  if (senderId === userId) return false;

  const recipientId = String(
    msg.receiver_id ?? msg.recipient_id ?? msg.to_user_id ?? ''
  ).trim();
  if (recipientId && recipientId !== userId) return false;

  if (typeof msg.is_read === 'boolean') return !msg.is_read;
  if (typeof msg.seen === 'boolean') return !msg.seen;
  if ('read_at' in msg) return msg.read_at === null || msg.read_at === '';
  if ('seen_at' in msg) return msg.seen_at === null || msg.seen_at === '';

  return false;
}

async function queryUnseenMessagesCount(userId: string): Promise<number> {
  if (!userId) return 0;

  // 1. Try conversation-scoped messages first
  const { data: convs } = await supabase.from('conversations').select('*');

  if (Array.isArray(convs) && convs.length > 0) {
    const userConvIds = convs
      .filter((c: any) =>
        [
          c.participant1_id,
          c.participant2_id,
          c.user1_id,
          c.user2_id,
          c.adopter_id,
          c.owner_id,
          c.sender_id,
          c.receiver_id,
        ]
          .filter(Boolean)
          .map((id: any) => String(id).trim())
          .includes(userId)
      )
      .map((c: any) => c.id)
      .filter(Boolean);

    if (userConvIds.length > 0) {
      const { data: convMsgs, error: convMsgErr } = await supabase
        .from('messages')
        .select('*')
        .in('conversation_id', userConvIds);

      if (!convMsgErr && Array.isArray(convMsgs)) {
        return convMsgs.filter((m: any) => isMessageUnreadForUser(m, userId))
          .length;
      }
    } else {
      return 0;
    }
  }

  // 2. Fallback: query messages directly and filter client-side across schema variants
  const { data: allMsgs, error: msgErr } = await supabase
    .from('messages')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);

  if (!msgErr && Array.isArray(allMsgs)) {
    return allMsgs.filter((m: any) => isMessageUnreadForUser(m, userId)).length;
  }

  return 0;
}

function MenuItem({
  icon,
  label,
  onPress,
  color = '#555555',
  active = false,
  badgeCount = 0,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  color?: string;
  active?: boolean;
  badgeCount?: number;
}) {
  const itemColor = active ? '#FF9F4B' : color;

  return (
    <TouchableOpacity
      style={styles.menuItem}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Ionicons name={icon} size={18} color={itemColor} />
      <Text
        style={[
          styles.menuText,
          active && styles.activeMenuText,
          color !== '#555555' && styles.logoutMenuText,
        ]}
      >
        {label}
      </Text>
      {badgeCount > 0 && (
        <View style={styles.menuBadge}>
          <Text style={styles.menuBadgeText}>{badgeCount}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

function SettingLinkRow({
  icon,
  iconBackground,
  iconColor,
  title,
  subtitle,
  onPress,
  isLast = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconBackground: string;
  iconColor: string;
  title: string;
  subtitle: string;
  onPress: () => void;
  isLast?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.settingRow, isLast && styles.settingRowLast]}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <View style={[styles.settingIcon, { backgroundColor: iconBackground }]}>
        <Ionicons name={icon} size={19} color={iconColor} />
      </View>

      <View style={styles.settingText}>
        <Text style={styles.settingTitle}>{title}</Text>
        <Text style={styles.settingSubtitle}>{subtitle}</Text>
      </View>

      <Ionicons name="chevron-forward" size={20} color="#777777" />
    </TouchableOpacity>
  );
}

function SettingToggleRow({
  icon,
  iconBackground,
  iconColor,
  title,
  subtitle,
  value,
  onValueChange,
  isLast = false,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconBackground: string;
  iconColor: string;
  title: string;
  subtitle: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  isLast?: boolean;
}) {
  return (
    <View style={[styles.settingRow, isLast && styles.settingRowLast]}>
      <View style={[styles.settingIcon, { backgroundColor: iconBackground }]}>
        <Ionicons name={icon} size={19} color={iconColor} />
      </View>

      <View style={styles.settingText}>
        <Text style={styles.settingTitle}>{title}</Text>
        <Text style={styles.settingSubtitle}>{subtitle}</Text>
      </View>

      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: '#E0E0E0', true: '#FFD0A6' }}
        thumbColor={value ? '#FF9F4B' : '#F4F4F4'}
      />
    </View>
  );
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { profile, setProfile, firebaseUser, isAdmin } = useAuth();

  const [settings, setSettings] = useState<UserSettingsState>(DEFAULT_SETTINGS);
  const [infoModal, setInfoModal] = useState<'privacy' | 'about' | null>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  const menuSlide = useRef(new Animated.Value(270)).current;

  const activeUserId = (
    profile?.id ||
    firebaseUser?.uid ||
    auth.currentUser?.uid ||
    ''
  ).trim();

  const accountEmail =
    profile?.email ||
    firebaseUser?.email ||
    auth.currentUser?.email ||
    'Signed-in account';

  const accountName =
    profile?.full_name?.trim() ||
    firebaseUser?.displayName?.trim() ||
    auth.currentUser?.displayName?.trim() ||
    'PawLink Member';

  const avatarUrl =
    profile?.avatar_url?.trim() ||
    firebaseUser?.photoURL?.trim() ||
    auth.currentUser?.photoURL?.trim() ||
    '';

  const fetchNotificationCount = useCallback(async () => {
    if (!activeUserId) {
      setNotificationCount(0);
      return;
    }

    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', activeUserId)
        .eq('is_read', false);

      if (!error && typeof count === 'number') {
        setNotificationCount(count);
      }
    } catch {
      // Keep existing count if notifications query fails
    }
  }, [activeUserId]);

  const fetchUnseenMessageCount = useCallback(async () => {
    if (!activeUserId) {
      setUnseenMessageCount(0);
      return;
    }

    try {
      const count = await queryUnseenMessagesCount(activeUserId);
      setUnseenMessageCount(count);
    } catch {
      // Keep existing count if messages query fails
    }
  }, [activeUserId]);

  const fetchUnreviewedAdoptionCount = useCallback(async () => {
    if (!activeUserId) {
      setUnreviewedAdoptionCount(0);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('adoption_requests')
        .select('id, status')
        .eq('owner_id', activeUserId)
        .eq('status', 'Pending');

      if (error || !data) {
        setUnreviewedAdoptionCount(0);
        return;
      }

      const rawSeen = await AsyncStorage.getItem(
        `${SEEN_ADOPTION_REQUESTS_KEY}_${activeUserId}`
      );
      const seenIds = new Set<string>(
        rawSeen ? (JSON.parse(rawSeen) as string[]) : []
      );

      const pendingUnseenCount = data.filter(
        (req: any) => req?.id && !seenIds.has(String(req.id))
      ).length;

      setUnreviewedAdoptionCount(pendingUnseenCount);
    } catch {
      setUnreviewedAdoptionCount(0);
    }
  }, [activeUserId]);

  const refreshProfile = useCallback(async () => {
    if (!activeUserId) return;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', activeUserId)
        .maybeSingle();

      if (!error && data) {
        setProfile(data);
        if (data.location?.trim()) {
          await AsyncStorage.setItem(
            `${LOCATION_BACKUP_KEY}_${activeUserId}`,
            data.location.trim()
          );
        }
      }
    } catch (err) {
      console.error('Failed to refresh profile in settings:', err);
    }
  }, [activeUserId, setProfile]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY);
        if (raw && active) {
          const parsed = JSON.parse(raw) as Partial<UserSettingsState>;
          setSettings((prev) => ({ ...prev, ...parsed }));
        }
      } catch (err) {
        console.error('Failed to load settings:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshProfile();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      refreshProfile,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!activeUserId) return;

    const channelName = `settings_realtime:${activeUserId}:${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
        },
        (payload) => {
          const row: any = payload.new || payload.old;
          if (
            !row ||
            String(row.user_id ?? '').trim() === String(activeUserId).trim()
          ) {
            void fetchNotificationCount();
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
        },
        () => {
          void fetchUnseenMessageCount();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'adoption_requests',
        },
        (payload) => {
          const row: any = payload.new || payload.old;
          if (
            !row ||
            String(row.owner_id ?? '').trim() === String(activeUserId).trim()
          ) {
            void fetchUnreviewedAdoptionCount();
          }
        }
      );

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    activeUserId,
    fetchNotificationCount,
    fetchUnseenMessageCount,
    fetchUnreviewedAdoptionCount,
  ]);

  const syncLocationVisibility = async (showLocation: boolean) => {
    if (!activeUserId) return;
    const backupKey = `${LOCATION_BACKUP_KEY}_${activeUserId}`;

    try {
      if (!showLocation) {
        const currentLoc = profile?.location?.trim();
        if (currentLoc) {
          await AsyncStorage.setItem(backupKey, currentLoc);
        }

        await supabase
          .from('profiles')
          .update({ location: '', updated_at: new Date().toISOString() })
          .eq('id', activeUserId);

        await supabase
          .from('pets')
          .update({ location: 'Location Hidden', updated_at: new Date().toISOString() })
          .eq('owner_id', activeUserId);

        if (profile) {
          setProfile({ ...profile, location: '' });
        }
      } else {
        const savedLoc =
          (await AsyncStorage.getItem(backupKey)) ||
          profile?.location?.trim() ||
          '';

        if (savedLoc) {
          await supabase
            .from('profiles')
            .update({ location: savedLoc, updated_at: new Date().toISOString() })
            .eq('id', activeUserId);

          await supabase
            .from('pets')
            .update({ location: savedLoc, updated_at: new Date().toISOString() })
            .eq('owner_id', activeUserId)
            .eq('location', 'Location Hidden');

          if (profile) {
            setProfile({ ...profile, location: savedLoc });
          }
        }
      }
    } catch (err) {
      console.error('Failed to sync location visibility:', err);
    }
  };

  const updateToggle = (key: keyof UserSettingsState, nextValue: boolean) => {
    setSettings((prev) => {
      const updated = { ...prev, [key]: nextValue };
      void AsyncStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify(updated)
      ).catch((err) => console.error('Failed to save settings:', err));
      return updated;
    });

    if (key === 'showLocationOnListings') {
      void syncLocationVisibility(nextValue);
    }
  };

  const resetPreferences = () => {
    Alert.alert(
      'Reset Preferences',
      'Restore default notification and privacy settings?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          onPress: async () => {
            setSettings(DEFAULT_SETTINGS);
            await AsyncStorage.setItem(
              SETTINGS_STORAGE_KEY,
              JSON.stringify(DEFAULT_SETTINGS)
            );
            await syncLocationVisibility(DEFAULT_SETTINGS.showLocationOnListings);
            setInfoModal(null);
          },
        },
      ]
    );
  };

  const confirmLogout = () => {
    Alert.alert('Log Out', 'Are you sure you want to log out?', [
      {
        text: 'Cancel',
        style: 'cancel',
      },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          try {
            await logoutUser();
            setNotificationCount(0);
            setUnseenMessageCount(0);
            setUnreviewedAdoptionCount(0);
            if (router.canDismiss()) {
              router.dismissAll();
            }
            router.replace('/login' as never);
          } catch (err: any) {
            Alert.alert(
              'Log Out Failed',
              err?.message || 'Could not log out. Please try again.'
            );
          }
        },
      },
    ]);
  };

  const openMenu = () => {
    setIsMenuVisible(true);
    void fetchUnseenMessageCount();
    void fetchNotificationCount();
    void fetchUnreviewedAdoptionCount();

    Animated.timing(menuSlide, {
      toValue: 0,
      duration: 300,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    }).start();
  };

  const closeMenu = (onClosed?: () => void) => {
    Animated.timing(menuSlide, {
      toValue: 270,
      duration: 250,
      easing: Easing.in(Easing.ease),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setIsMenuVisible(false);
        onClosed?.();
      }
    });
  };

  const toggleMenu = () => {
    if (isMenuVisible) {
      closeMenu();
    } else {
      openMenu();
    }
  };

  const handleMenuNavigation = (item: string) => {
    closeMenu(() => {
      if (item === 'Settings') {
        return;
      }

      if (item === 'Log Out') {
        confirmLogout();
        return;
      }

      const route = MENU_ROUTES[item];
      if (route) {
        router.push(route as never);
        return;
      }

      Alert.alert(item, 'This section will be connected later.');
    });
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* HEADER */}
      <View
        style={[
          styles.headerContainer,
          { paddingTop: insets.top + 8 },
        ]}
      >
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={23} color="#271209" />
          </TouchableOpacity>

          <Text style={styles.headerTitle} numberOfLines={1}>
            Settings
          </Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 32 + insets.bottom },
        ]}
      >
        {/* SIGNED-IN ACCOUNT SUMMARY CARD */}
        <View style={styles.accountSummaryCard}>
          <View style={styles.accountBadge}>
            {avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                style={styles.accountAvatarImage}
                resizeMode="cover"
              />
            ) : (
              <Ionicons name="person" size={24} color="#FFFFFF" />
            )}
          </View>
          <View style={styles.accountSummaryText}>
            <Text style={styles.accountSummaryName} numberOfLines={1}>
              {accountName}
            </Text>
            <Text style={styles.accountSummaryEmail} numberOfLines={1}>
              {accountEmail}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.editChip}
            onPress={() => router.push('/edit-profile' as never)}
            activeOpacity={0.8}
          >
            <Text style={styles.editChipText}>Edit</Text>
          </TouchableOpacity>
        </View>

        {/* ACCOUNT & ACTIVITY */}
        <Text style={styles.sectionTitle}>Account</Text>
        <View style={styles.groupCard}>
          <SettingLinkRow
            icon="person-outline"
            iconBackground="#FFE5CC"
            iconColor="#F3A04F"
            title="Edit Profile"
            subtitle="Update name, photo, and location"
            onPress={() => router.push('/edit-profile' as never)}
          />

          <SettingLinkRow
            icon="paw-outline"
            iconBackground="#E6F8D9"
            iconColor="#79B85A"
            title="My Pet Listings"
            subtitle="Manage pets you posted for adoption"
            onPress={() => router.push('/my-pet-listings' as never)}
          />

          <SettingLinkRow
            icon="document-text-outline"
            iconBackground="#E0EEFF"
            iconColor="#56A5FB"
            title="My Adoption Requests"
            subtitle="Track your submitted applications"
            onPress={() => router.push('/my-adoption-requests' as never)}
          />

          <SettingLinkRow
            icon="flag-outline"
            iconBackground="#FFE0DC"
            iconColor="#E65B50"
            title="My Reports"
            subtitle="View reports you submitted"
            onPress={() => router.push('/my-reports' as never)}
            isLast
          />
        </View>

        {/* NOTIFICATIONS */}
        <Text style={styles.sectionTitle}>Notifications</Text>
        <View style={styles.groupCard}>
          <SettingToggleRow
            icon="notifications-outline"
            iconBackground="#FFE5CC"
            iconColor="#F3A04F"
            title="Push Notifications"
            subtitle="Receive alerts on this device"
            value={settings.pushNotifications}
            onValueChange={(val) => updateToggle('pushNotifications', val)}
          />

          <SettingToggleRow
            icon="heart-outline"
            iconBackground="#E6F8D9"
            iconColor="#79B85A"
            title="Adoption Updates"
            subtitle="Status changes on requests and listings"
            value={settings.adoptionUpdates}
            onValueChange={(val) => updateToggle('adoptionUpdates', val)}
          />

          <SettingToggleRow
            icon="chatbubble-ellipses-outline"
            iconBackground="#E0EEFF"
            iconColor="#56A5FB"
            title="Message Alerts"
            subtitle="Notify when adopters or owners reply"
            value={settings.messageAlerts}
            onValueChange={(val) => updateToggle('messageAlerts', val)}
            isLast
          />
        </View>

        {/* PRIVACY */}
        <Text style={styles.sectionTitle}>Privacy</Text>
        <View style={styles.groupCard}>
          <SettingToggleRow
            icon="location-outline"
            iconBackground="#FFF1D6"
            iconColor="#E59838"
            title="Show City on Listings"
            subtitle="Display your general area to adopters"
            value={settings.showLocationOnListings}
            onValueChange={(val) => updateToggle('showLocationOnListings', val)}
            isLast
          />
        </View>

        {/* SUPPORT & ABOUT */}
        <Text style={styles.sectionTitle}>Support & About</Text>
        <View style={styles.groupCard}>
          <SettingLinkRow
            icon="help-circle-outline"
            iconBackground="#E6F8D9"
            iconColor="#79B85A"
            title="Help & Support"
            subtitle="FAQs and contact support"
            onPress={() => router.push('/help-support' as never)}
          />

          <SettingLinkRow
            icon="shield-checkmark-outline"
            iconBackground="#E0EEFF"
            iconColor="#56A5FB"
            title="Privacy Policy"
            subtitle="How PawLink handles your data"
            onPress={() => setInfoModal('privacy')}
          />

          <SettingLinkRow
            icon="information-circle-outline"
            iconBackground="#F3F4F6"
            iconColor="#555555"
            title="App Version"
            subtitle="PawLink v1.0.0"
            onPress={() => setInfoModal('about')}
            isLast
          />
        </View>

        {/* LOG OUT BUTTON */}
        <TouchableOpacity
          style={styles.logoutButton}
          onPress={confirmLogout}
          activeOpacity={0.85}
        >
          <Text style={styles.logoutButtonText}>Log Out</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* PRIVACY / ABOUT MODAL */}
      <Modal
        visible={infoModal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInfoModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setInfoModal(null)}
          />

          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {infoModal === 'privacy' ? 'Privacy Policy' : 'App Information'}
              </Text>
              <TouchableOpacity
                onPress={() => setInfoModal(null)}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={22} color="#555555" />
              </TouchableOpacity>
            </View>

            {infoModal === 'privacy' ? (
              <Text style={styles.modalBody}>
                PawLink stores your profile details, pet listings, adoption
                requests, and chat messages to connect adopters with pet
                owners. Disabling &ldquo;Show City on Listings&rdquo; clears your
                saved location from your profile and marks active listings as
                hidden until re-enabled.
              </Text>
            ) : (
              <View style={styles.modalMetaList}>
                <Text style={styles.modalMetaLine}>Version: PawLink v1.0.0</Text>
                <Text style={styles.modalMetaLine}>
                  Account: {accountName} ({accountEmail})
                </Text>
                {activeUserId ? (
                  <Text style={styles.modalMetaLine}>User ID: {activeUserId}</Text>
                ) : null}
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.resetChip}
                onPress={resetPreferences}
                activeOpacity={0.8}
              >
                <Text style={styles.resetChipText}>Reset Defaults</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.doneChip}
                onPress={() => setInfoModal(null)}
                activeOpacity={0.8}
              >
                <Text style={styles.doneChipText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* SIDE MENU */}
      {isMenuVisible && (
        <View style={styles.menuOverlay}>
          <TouchableOpacity
            style={styles.menuBackdrop}
            activeOpacity={1}
            onPress={() => closeMenu()}
          />

          <Animated.View
            style={[
              styles.menuPanel,
              {
                paddingTop: insets.top + 16,
                paddingBottom: insets.bottom + 24,
                transform: [{ translateX: menuSlide }],
              },
            ]}
          >
            <View style={styles.menuHeader}>
              <TouchableOpacity
                style={styles.menuCloseButton}
                onPress={toggleMenu}
                activeOpacity={0.7}
              >
                <Ionicons name="menu" size={27} color="#271209" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.menuContent}
              contentContainerStyle={styles.menuScrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* MAIN MENU */}
              <Text style={styles.menuSectionTitle}>Main Menu</Text>

              <MenuItem
                icon="home-outline"
                label="Home"
                onPress={() => handleMenuNavigation('Home')}
              />

              <MenuItem
                icon="heart-outline"
                label="Favorites"
                onPress={() => handleMenuNavigation('Favorites')}
              />

              <MenuItem
                icon="chatbubble-ellipses-outline"
                label="Messages"
                badgeCount={unseenMessageCount}
                onPress={() => handleMenuNavigation('Messages')}
              />

              <MenuItem
                icon="notifications-outline"
                label="Notifications"
                badgeCount={notificationCount}
                onPress={() => handleMenuNavigation('Notifications')}
              />

              <View style={styles.menuDivider} />

              {/* MY ACTIVITIES */}
              <Text style={styles.menuSectionTitle}>My Activities</Text>

              <MenuItem
                icon="document-text-outline"
                label="My Adoption Requests"
                onPress={() => handleMenuNavigation('My Adoption Requests')}
              />

              <MenuItem
                icon="paw-outline"
                label="My Pet Listings"
                onPress={() => handleMenuNavigation('My Pet Listings')}
              />

              <MenuItem
                icon="clipboard-outline"
                label="Adoption Management"
                badgeCount={unreviewedAdoptionCount}
                onPress={() => handleMenuNavigation('Adoption Management')}
              />

              {isAdmin && (
                <MenuItem
                  icon="shield-checkmark-outline"
                  label="Admin Panel"
                  onPress={() => handleMenuNavigation('Admin Panel')}
                />
              )}

              <View style={styles.menuDivider} />

              {/* ACCOUNT */}
              <Text style={styles.menuSectionTitle}>Account</Text>

              <MenuItem
                icon="person-outline"
                label="My Profile"
                onPress={() => handleMenuNavigation('My Profile')}
              />

              <MenuItem
                icon="settings-outline"
                label="Settings"
                active
                onPress={() => handleMenuNavigation('Settings')}
              />

              <MenuItem
                icon="help-circle-outline"
                label="Help & Support"
                onPress={() => handleMenuNavigation('Help & Support')}
              />

              <View style={styles.menuDivider} />

              {/* LOG OUT */}
              <MenuItem
                icon="log-out-outline"
                label="Log Out"
                color="#E65B50"
                onPress={() => handleMenuNavigation('Log Out')}
              />
            </ScrollView>
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFDFC',
  },

  headerContainer: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    elevation: 5,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    zIndex: 2,
  },

  header: {
    height: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  headerButton: {
    width: 35,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitle: {
    flex: 1,
    fontFamily: 'Poppins_700Bold',
    fontSize: 18,
    color: '#271209',
    marginLeft: 8,
  },

  scrollContent: {
    paddingHorizontal: 17,
    paddingTop: 16,
  },

  accountSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    marginBottom: 8,
    gap: 12,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  accountBadge: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#DCD9D9',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },

  accountAvatarImage: {
    width: '100%',
    height: '100%',
  },

  accountSummaryText: {
    flex: 1,
  },

  accountSummaryName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
  },

  accountSummaryEmail: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
    marginTop: 1,
  },

  editChip: {
    backgroundColor: '#FFF5EB',
    borderWidth: 1,
    borderColor: '#FF9F4B',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
  },

  editChipText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 11,
    color: '#FF9F4B',
  },

  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 6,
  },

  groupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 14,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  settingRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F4F4F4',
  },

  settingRowLast: {
    borderBottomWidth: 0,
  },

  settingIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  settingText: {
    flex: 1,
    paddingRight: 8,
  },

  settingTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: '#271209',
  },

  settingSubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
    marginTop: 1,
  },

  logoutButton: {
    marginTop: 22,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#E65B50',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },

  logoutButtonText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#FFFFFF',
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },

  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    elevation: 8,
  },

  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },

  modalTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
  },

  modalBody: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    lineHeight: 18,
    color: '#555555',
  },

  modalMetaList: {
    gap: 6,
  },

  modalMetaLine: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#555555',
  },

  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 16,
  },

  resetChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
  },

  resetChipText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 11,
    color: '#555555',
  },

  doneChip: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#FF9F4B',
  },

  doneChipText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 11,
    color: '#FFFFFF',
  },

  // SIDE MENU
  menuOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
    elevation: 1000,
  },

  menuBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },

  menuPanel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 270,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 22,
    elevation: 15,
    shadowColor: '#000000',
    shadowOffset: { width: -3, height: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
  },

  menuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },

  menuCloseButton: {
    padding: 4,
  },

  menuContent: {
    flex: 1,
  },

  menuScrollContent: {
    paddingBottom: 16,
  },

  menuSectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#FF9F4B',
    marginTop: 8,
    marginBottom: 12,
  },

  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    gap: 12,
    paddingHorizontal: 4,
    marginBottom: 4,
  },

  menuText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#555555',
  },

  activeMenuText: {
    fontFamily: 'Poppins_600SemiBold',
    color: '#FF9F4B',
  },

  menuBadge: {
    marginLeft: 'auto',
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },

  menuBadgeText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 10,
    color: '#FFFFFF',
  },

  logoutMenuText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#E65B50',
  },

  menuDivider: {
    height: 1,
    backgroundColor: '#F5F5F5',
    marginVertical: 14,
  },
});