import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Image,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../context/AuthContext';
import { logoutUser } from '../services/authService';
import { auth } from '../services/firebaseConfig';
import { supabase } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

export type ProfileUser = {
  id?: string;
  fullName?: string;
  location?: string;
  avatarUrl?: string;
};

export type ProfilePetListing = {
  id: number | string;
  name: string;
  breed: string;
  gender: string;
  age: string;
  status?: string;
  imageUrl?: string;
};

type ProfileScreenProps = {
  user?: ProfileUser | null;
  listings?: ProfilePetListing[];
  listingsCount?: number;
  adoptionRequestsCount?: number;
  onLogout?: () => Promise<void> | void;
};

type SupabasePetRow = {
  id: string;
  name: string;
  breed: string;
  gender: string;
  age: string;
  status: string | null;
  image_url: string | null;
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

function AvailabilityBadge({ status }: { status?: string | null }) {
  const normalized =
    status === 'Available' || status === 'Pending' || status === 'Adopted'
      ? status
      : 'Available';

  if (normalized === 'Adopted') {
    return (
      <View style={[styles.availabilityBadge, styles.adoptedBadge]}>
        <View style={styles.adoptedIconCircle}>
          <Ionicons name="heart" size={10} color="#D94343" />
        </View>
        <Text style={styles.availabilityText}>Adopted</Text>
      </View>
    );
  }

  if (normalized === 'Pending') {
    return (
      <View style={[styles.availabilityBadge, styles.pendingBadge]}>
        <Ionicons name="time-outline" size={14} color="#FFFFFF" />
        <Text style={styles.availabilityText}>Pending</Text>
      </View>
    );
  }

  return (
    <View style={[styles.availabilityBadge, styles.availableBadge]}>
      <View style={styles.availabilityCircle} />
      <Text style={styles.availabilityText}>Available</Text>
    </View>
  );
}

export default function ProfileScreen({
  user,
  listings,
  listingsCount,
  adoptionRequestsCount,
  onLogout,
}: ProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, isAdmin } = useAuth();

  const [fetchedListings, setFetchedListings] = useState<ProfilePetListing[]>([]);
  const [fetchedRequestsCount, setFetchedRequestsCount] = useState<number>(0);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const ownerId = (
    user?.id ||
    profile?.id ||
    firebaseUser?.uid ||
    auth.currentUser?.uid ||
    ''
  ).trim();

  const fetchUserListings = useCallback(async () => {
    if (!ownerId) {
      setFetchedListings([]);
      return;
    }

    const { data, error } = await supabase
      .from('pets')
      .select('id, name, breed, gender, age, status, image_url')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching profile pet listings:', error.message);
      return;
    }

    const mapped: ProfilePetListing[] = ((data as SupabasePetRow[]) ?? []).map(
      (row) => ({
        id: row.id,
        name: row.name,
        breed: row.breed,
        gender: row.gender,
        age: row.age,
        status: row.status ?? 'Available',
        imageUrl: row.image_url ?? '',
      })
    );

    setFetchedListings(mapped);
  }, [ownerId]);

  const fetchUserAdoptionRequestsCount = useCallback(async () => {
    if (!ownerId) {
      setFetchedRequestsCount(0);
      return;
    }

    const { data, error } = await supabase
      .from('adoption_requests')
      .select('id')
      .eq('adopter_id', ownerId);

    if (error) {
      console.error('Error fetching adoption requests count:', error.message);
      return;
    }

    setFetchedRequestsCount(data?.length ?? 0);
  }, [ownerId]);

  const fetchNotificationCount = useCallback(async () => {
    if (!ownerId) {
      setNotificationCount(0);
      return;
    }

    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', ownerId)
        .eq('is_read', false);

      if (!error && typeof count === 'number') {
        setNotificationCount(count);
      }
    } catch {
      // Keep existing count if notifications query fails
    }
  }, [ownerId]);

  const fetchUnseenMessageCount = useCallback(async () => {
    if (!ownerId) {
      setUnseenMessageCount(0);
      return;
    }

    try {
      const count = await queryUnseenMessagesCount(ownerId);
      setUnseenMessageCount(count);
    } catch {
      // Keep existing count if messages query fails
    }
  }, [ownerId]);

  const fetchUnreviewedAdoptionCount = useCallback(async () => {
    if (!ownerId) {
      setUnreviewedAdoptionCount(0);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('adoption_requests')
        .select('id, status')
        .eq('owner_id', ownerId)
        .eq('status', 'Pending');

      if (error || !data) {
        setUnreviewedAdoptionCount(0);
        return;
      }

      const rawSeen = await AsyncStorage.getItem(
        `${SEEN_ADOPTION_REQUESTS_KEY}_${ownerId}`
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
  }, [ownerId]);

  useFocusEffect(
    useCallback(() => {
      void fetchUserListings();
      void fetchUserAdoptionRequestsCount();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      fetchUserListings,
      fetchUserAdoptionRequestsCount,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!ownerId) return;

    const channelName = `profile_realtime:${ownerId}:${Date.now()}`;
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
            String(row.user_id ?? '').trim() === String(ownerId).trim()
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
            String(row.owner_id ?? '').trim() === String(ownerId).trim()
          ) {
            void fetchUnreviewedAdoptionCount();
            void fetchUserAdoptionRequestsCount();
          }
        }
      );

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    ownerId,
    fetchNotificationCount,
    fetchUnseenMessageCount,
    fetchUnreviewedAdoptionCount,
    fetchUserAdoptionRequestsCount,
  ]);

  const activeListings =
    listings && listings.length > 0 ? listings : fetchedListings;

  const resolvedUser: ProfileUser | null =
    user ??
    (profile
      ? {
          id: profile.id,
          fullName: profile.full_name,
          location: profile.location,
          avatarUrl: profile.avatar_url,
        }
      : null);

  const displayName =
    resolvedUser?.fullName?.trim() ||
    profile?.full_name?.trim() ||
    firebaseUser?.displayName?.trim() ||
    auth.currentUser?.displayName?.trim() ||
    'User';
  const displayLocation =
    resolvedUser?.location?.trim() ||
    profile?.location?.trim() ||
    'Location not set';
  const displayAvatar =
    resolvedUser?.avatarUrl?.trim() ||
    profile?.avatar_url?.trim() ||
    firebaseUser?.photoURL?.trim() ||
    auth.currentUser?.photoURL?.trim() ||
    '';

  useEffect(() => {
    setAvatarLoadError(false);
  }, [displayAvatar]);

  const resolvedListingsCount = listingsCount ?? activeListings.length;
  const resolvedAdoptionRequestsCount =
    adoptionRequestsCount ?? fetchedRequestsCount;

  const featuredListing = activeListings[0];

  const showUnavailable = (section: string) => {
    Alert.alert(section, 'This section will be connected later.');
  };

  const triggerLogout = () => {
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
            if (onLogout) {
              await onLogout();
            } else {
              await logoutUser();
            }
            setNotificationCount(0);
            setUnseenMessageCount(0);
            setUnreviewedAdoptionCount(0);
            if (router.canDismiss()) {
              router.dismissAll();
            }
            router.replace('/' as never);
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
      if (item === 'My Profile') {
        return;
      }

      if (item === 'Log Out') {
        triggerLogout();
        return;
      }

      const route = MENU_ROUTES[item];
      if (route) {
        router.push(route as never);
        return;
      }

      showUnavailable(item);
    });
  };

  const goToMyPetListings = () => {
    router.push('/my-pet-listings' as never);
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      {/* FIXED PROFILE CARD */}
      <View
        style={[
          styles.profileCard,
          { paddingTop: insets.top + 8 },
        ]}
      >
        <View style={styles.profileCardHeader}>
          <Text style={styles.pageTitle}>Profile</Text>

          <TouchableOpacity
            style={styles.menuButton}
            onPress={openMenu}
            activeOpacity={0.7}
          >
            <Ionicons name="menu" size={27} color="#271209" />
          </TouchableOpacity>
        </View>

        <View style={styles.profileInfo}>
          <View style={styles.profileAvatar}>
            {displayAvatar && !avatarLoadError ? (
              <Image
                source={{ uri: displayAvatar }}
                style={styles.profileAvatarImage}
                resizeMode="cover"
                onError={() => setAvatarLoadError(true)}
              />
            ) : (
              <Ionicons name="person" size={38} color="#FFFFFF" />
            )}
          </View>

          <View style={styles.profileDetails}>
            <Text style={styles.profileName}>{displayName}</Text>
            <Text style={styles.profileLocation}>{displayLocation}</Text>

            <TouchableOpacity
              style={styles.editProfileButton}
              onPress={() => router.push('/edit-profile' as never)}
              activeOpacity={0.8}
            >
              <Ionicons name="create-outline" size={13} color="#FFFFFF" />
              <Text style={styles.editProfileText}>Edit Profile</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 100 + insets.bottom },
        ]}
      >
        {/* QUICK LINKS */}
        <View style={styles.quickLinks}>
          <TouchableOpacity
            style={styles.quickLinkCard}
            onPress={goToMyPetListings}
            activeOpacity={0.8}
          >
            <Ionicons name="paw" size={21} color="#F3A04F" />
            <Text style={styles.quickLinkLabel}>My Pet Listings</Text>
            <Text style={styles.quickLinkCount}>{resolvedListingsCount}</Text>
            <Ionicons
              name="chevron-forward"
              size={16}
              color="#999999"
              style={styles.quickLinkArrow}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.quickLinkCard}
            onPress={() => router.push('/my-adoption-requests' as never)}
            activeOpacity={0.8}
          >
            <Ionicons name="document-text" size={20} color="#F3A04F" />
            <Text style={styles.quickLinkLabel}>My Adoption Requests</Text>
            <Text style={styles.quickLinkCount}>
              {resolvedAdoptionRequestsCount}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={16}
              color="#999999"
              style={styles.quickLinkArrow}
            />
          </TouchableOpacity>
        </View>

        {/* MY PET LISTINGS */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>My Pet Listings</Text>

          <TouchableOpacity onPress={goToMyPetListings} activeOpacity={0.7}>
            <Text style={styles.viewAllText}>
              View All{' '}
              <Ionicons name="chevron-forward" size={12} color="#F3A04F" />
            </Text>
          </TouchableOpacity>
        </View>

        {/* PET CARD */}
        {featuredListing ? (
          <View style={styles.petCard}>
            <View style={styles.petImageContainer}>
              {featuredListing.imageUrl ? (
                <Image
                  source={{ uri: featuredListing.imageUrl }}
                  style={styles.petImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.petImagePlaceholder}>
                  <Ionicons name="paw-outline" size={32} color="#999999" />
                </View>
              )}
            </View>

            <View style={styles.petDetails}>
              <Text style={styles.petName}>{featuredListing.name}</Text>
              <Text style={styles.petBreed}>{featuredListing.breed}</Text>

              <View style={styles.petTags}>
                <View style={styles.petTag}>
                  <Ionicons
                    name={featuredListing.gender === 'Male' ? 'male' : 'female'}
                    size={12}
                    color="#FFFFFF"
                  />
                  <Text style={styles.petTagText}>{featuredListing.gender}</Text>
                </View>

                <View style={styles.petTag}>
                  <Ionicons name="paw" size={12} color="#FFFFFF" />
                  <Text style={styles.petTagText}>{featuredListing.age}</Text>
                </View>
              </View>

              <AvailabilityBadge status={featuredListing.status} />

              <TouchableOpacity
                style={styles.viewProfileButton}
                onPress={() =>
                  router.push({
                    pathname: '/pet-profile',
                    params: { petId: String(featuredListing.id) },
                  } as never)
                }
                activeOpacity={0.7}
              >
                <Text style={styles.viewProfileText}>View Profile</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.emptyListingsCard}>
            <Ionicons name="paw-outline" size={28} color="#FF9F4B" />
            <Text style={styles.emptyListingsTitle}>No pet listings yet</Text>
            <Text style={styles.emptyListingsSubtitle}>
              Your posted pets will show up here.
            </Text>
          </View>
        )}

        {/* ACCOUNT */}
        <Text style={[styles.sectionTitle, styles.accountHeading]}>
          Account
        </Text>

        <AccountRow
          icon="settings-outline"
          iconBackground="#FFE5CC"
          iconColor="#F3A04F"
          title="Settings"
          subtitle="Manage your preferences"
          onPress={() => router.push('/settings' as never)}
        />

        <AccountRow
          icon="flag-outline"
          iconBackground="#FFE0DC"
          iconColor="#E65B50"
          title="My Reports"
          subtitle="View submitted reports"
          onPress={() => router.push('/my-reports' as never)}
        />

        <AccountRow
          icon="help-circle-outline"
          iconBackground="#E6F8D9"
          iconColor="#79B85A"
          title="Help & Support"
          subtitle="Get assistance"
          onPress={() => router.push('/help-support' as never)}
        />

        <TouchableOpacity
          style={styles.logoutButton}
          onPress={triggerLogout}
          activeOpacity={0.85}
        >
          <Text style={styles.logoutButtonText}>Log Out</Text>
        </TouchableOpacity>
      </ScrollView>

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
                active
                onPress={() => handleMenuNavigation('My Profile')}
              />

              <MenuItem
                icon="settings-outline"
                label="Settings"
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

      {/* BOTTOM NAVIGATION */}
      <View
        style={[
          styles.bottomNavigation,
          { bottom: insets.bottom },
        ]}
      >
        <NavItem
          icon="home-outline"
          label="Home"
          onPress={() => router.push('/home' as never)}
        />

        <NavItem
          icon="heart-outline"
          label="Favorites"
          onPress={() => router.push('/favorites' as never)}
        />

        <TouchableOpacity
          style={styles.addButton}
          onPress={() => router.push('/add-pet' as never)}
        >
          <Ionicons name="add" size={30} color="#FFFFFF" />
        </TouchableOpacity>

        <NavItem
          icon="chatbubble-ellipses-outline"
          label="Messages"
          onPress={() => router.push('/messages' as never)}
        />

        <NavItem
          icon="person-outline"
          label="Profile"
          active
          onPress={() => handleMenuNavigation('My Profile')}
        />
      </View>
    </View>
  );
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

function AccountRow({
  icon,
  iconBackground,
  iconColor,
  title,
  subtitle,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconBackground: string;
  iconColor: string;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={styles.accountRow}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <View style={[styles.accountIcon, { backgroundColor: iconBackground }]}>
        <Ionicons name={icon} size={20} color={iconColor} />
      </View>

      <View style={styles.accountText}>
        <Text style={styles.accountTitle}>{title}</Text>
        <Text style={styles.accountSubtitle}>{subtitle}</Text>
      </View>

      <Ionicons name="chevron-forward" size={21} color="#777777" />
    </TouchableOpacity>
  );
}

function NavItem({
  icon,
  label,
  active = false,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={styles.navItem}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Ionicons
        name={icon}
        size={24}
        color={active ? '#FF9F4B' : '#777777'}
      />
      <Text style={active ? styles.activeNavText : styles.navText}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  scrollContent: {
    paddingHorizontal: 10,
    paddingTop: 4,
    paddingBottom: 20,
  },

  // PROFILE CARD
  profileCard: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 25,
    paddingBottom: 18,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    elevation: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    zIndex: 10,
  },

  profileCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 12,
  },

  pageTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 21,
    color: '#FF9F4B',
  },

  menuButton: {
    padding: 5,
  },

  profileInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
    paddingLeft: 6,
  },

  profileAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#DCD9D9',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },

  profileAvatarImage: {
    width: '100%',
    height: '100%',
  },

  profileDetails: {
    flex: 1,
    paddingLeft: 12,
  },

  profileName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 18,
    color: '#271209',
  },

  profileLocation: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
    marginTop: 2,
  },

  editProfileButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    gap: 4,
    backgroundColor: '#FF9F4B',
    borderRadius: 20,
    paddingHorizontal: 13,
    paddingVertical: 5,
    marginTop: 7,
    marginLeft: 0,
  },

  editProfileText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#FFFFFF',
  },

  // QUICK LINKS
  quickLinks: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },

  quickLinkCard: {
    flex: 1,
    minHeight: 85,
    backgroundColor: '#FFFFFF',
    borderRadius: 17,
    paddingHorizontal: 13,
    paddingTop: 13,
    paddingBottom: 8,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 3,
  },

  quickLinkLabel: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
    marginTop: 4,
  },

  quickLinkCount: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 20,
    color: '#271209',
    marginTop: -1,
  },

  quickLinkArrow: {
    position: 'absolute',
    right: 9,
    bottom: 10,
  },

  // PET LISTINGS
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 13,
  },

  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
  },

  viewAllText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#F3A04F',
  },

  petCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 9,
    gap: 11,
    minHeight: 105,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },

  petImageContainer: {
    width: 140,
    height: 150,
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: '#E5E5E5',
    marginTop: 10,
    flexShrink: 0,
  },

  petImage: {
    width: '100%',
    height: '100%',
  },

  petImagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5E9DB',
  },

  petDetails: {
    flex: 1,
    paddingTop: 2,
  },

  petName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 18,
    color: '#271209',
  },

  petBreed: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
    marginTop: 2,
  },

  petTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 7,
  },

  petTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#93CC65',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 20,
  },

  petTagText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#FFFFFF',
  },

  availabilityBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#56A5FB',
    paddingHorizontal: 13,
    paddingVertical: 3.5,
    borderRadius: 30,
    marginTop: 6,
  },

  availableBadge: {
    backgroundColor: '#56A5FB',
  },

  pendingBadge: {
    backgroundColor: '#F4BE49',
  },

  adoptedBadge: {
    backgroundColor: '#93CC65',
  },

  availabilityCircle: {
    width: 13,
    height: 13,
    borderRadius: 8,
    borderWidth: 3.5,
    borderColor: '#C9DDFB',
  },

  adoptedIconCircle: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#B8E494',
    alignItems: 'center',
    justifyContent: 'center',
  },

  availabilityText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 11,
    color: '#FFFFFF',
  },

  viewProfileButton: {
    backgroundColor: '#FF9F4B',
    paddingVertical: 8,
    borderRadius: 20,
    alignItems: 'center',
    marginTop: 10,
  },

  viewProfileText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
    color: '#FFFFFF',
  },

  emptyListingsCard: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingVertical: 24,
    paddingHorizontal: 16,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  emptyListingsTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
    marginTop: 8,
  },

  emptyListingsSubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
    marginTop: 2,
  },

  // ACCOUNT
  accountHeading: {
    marginTop: 13,
    marginBottom: 8,
    paddingHorizontal: 13,
  },

  accountRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginBottom: 9,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 3,
  },

  accountIcon: {
    width: 34,
    height: 34,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  accountText: {
    flex: 1,
    gap: 1,
  },

  accountTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
  },

  accountSubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
  },

  logoutButton: {
    height: 48,
    backgroundColor: '#E65B50',
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    marginBottom: 6,
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
  },

  logoutButtonText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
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

  // BOTTOM NAVIGATION
  bottomNavigation: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 70,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderTopColor: '#EEEEEE',
    elevation: 10,
  },

  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },

  navText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 8,
    color: '#777777',
  },

  activeNavText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 8,
    color: '#FF9F4B',
  },

  addButton: {
    width: 48,
    height: 48,
    borderRadius: 25,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 5,
  },
});