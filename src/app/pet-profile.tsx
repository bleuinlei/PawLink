import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  ImageBackground,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../context/AuthContext';
import { useFavorites } from '../context/FavoritesContext';
import { logoutUser } from '../services/authService';
import { supabase, type PetListing, type UserProfile } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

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

const toTitleCase = (value?: string | null): string => {
  if (!value) return '';
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/(^|[\s\-/,(])([a-z])/g, (_, sep: string, char: string) =>
      `${sep}${char.toUpperCase()}`
    );
};

const formatCommaListTitleCase = (value?: string | null): string => {
  if (!value) return '';
  return value
    .split(',')
    .map((item) => toTitleCase(item))
    .filter(Boolean)
    .join(', ');
};

const isUnspecified = (value?: string | null) => {
  if (!value) return true;
  const trimmed = value.trim();
  return !trimmed || ['Not specified', 'Pet Owner', '--', 'N/A'].includes(trimmed);
};

const formatHouseTrainedDisplay = (value: unknown): string => {
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 'Not specified';
    const lower = trimmed.toLowerCase();
    if (
      lower === 'yes' ||
      lower === 'true' ||
      lower === 'house-trained' ||
      lower === 'house trained'
    ) {
      return 'Yes';
    }
    if (
      lower === 'no' ||
      lower === 'false' ||
      lower === 'not house-trained' ||
      lower === 'not house trained'
    ) {
      return 'No';
    }
    if (
      lower === 'in progress' ||
      lower === 'in-progress' ||
      lower === 'inprogress' ||
      lower === 'training'
    ) {
      return 'In Progress';
    }
    return toTitleCase(trimmed);
  }
  return 'Not specified';
};

const formatAgeDisplay = (value?: string | null) => {
  if (isUnspecified(value)) return { value: '--', unit: '' };

  const raw = value!.trim();
  const isMonth = /\b(mo|mos|month|months)\b/i.test(raw);
  const numMatch = raw.match(/(\d+(?:\.\d+)?)/);
  const cleaned = numMatch
    ? numMatch[1]
    : raw
        .replace(
          /\s*(years?\s*old|yrs?\s*old|months?\s*old|mos?\s*old|years?|yrs?|months?|mos?|old)$/i,
          ''
        )
        .trim();

  if (!cleaned) return { value: '--', unit: '' };

  const numeric = Number(cleaned);
  const isSingular = !Number.isNaN(numeric) && numeric === 1;
  const unit = isMonth
    ? isSingular
      ? 'month old'
      : 'months old'
    : isSingular
      ? 'year old'
      : 'years old';

  return { value: cleaned, unit };
};

const formatWeightDisplay = (value?: string | null) => {
  if (isUnspecified(value)) return { value: '--', unit: '' };
  const cleaned = value!
    .trim()
    .replace(/\s*(kilograms?|kgs?)$/i, '')
    .trim();
  return cleaned ? { value: cleaned, unit: 'kg' } : { value: '--', unit: '' };
};

const formatCityOnly = (value?: string | null) => {
  if (isUnspecified(value)) return '--';
  const parts = value!
    .split(',')
    .map((part) => toTitleCase(part))
    .filter(Boolean);

  if (parts.length === 0) return '--';

  const cityPart = parts.find((part) => /\bcity\b/i.test(part));
  if (cityPart) return cityPart;

  const withoutCountry = parts.filter((part) => !/^philippines$/i.test(part));
  if (withoutCountry.length >= 3) {
    return withoutCountry[withoutCountry.length - 2];
  }
  return withoutCountry[0] || '--';
};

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

export default function PetProfileScreen() {
  const insets = useSafeAreaInsets();
  const { petId } = useLocalSearchParams<{ petId?: string }>();
  const resolvedPetId = Array.isArray(petId) ? petId[0] : petId;

  const { profile, firebaseUser, isAdmin } = useAuth();
  const { isFavorite, toggleFavorite } = useFavorites();

  const currentUserId = String(
    profile?.id || firebaseUser?.uid || ''
  ).trim();

  const [pet, setPet] = useState<PetListing | null>(null);
  const [owner, setOwner] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [startingChat, setStartingChat] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  // MENU STATE
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const isAnimatingMenuRef = useRef(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const fetchNotificationCount = useCallback(async () => {
    if (!currentUserId) {
      setNotificationCount(0);
      return;
    }

    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', currentUserId)
        .eq('is_read', false);

      if (!error && typeof count === 'number') {
        setNotificationCount(count);
      }
    } catch {
      // Keep existing count if notifications query fails
    }
  }, [currentUserId]);

  const fetchUnseenMessageCount = useCallback(async () => {
    if (!currentUserId) {
      setUnseenMessageCount(0);
      return;
    }

    try {
      const count = await queryUnseenMessagesCount(currentUserId);
      setUnseenMessageCount(count);
    } catch {
      // Keep existing count if messages query fails
    }
  }, [currentUserId]);

  const fetchUnreviewedAdoptionCount = useCallback(async () => {
    if (!currentUserId) {
      setUnreviewedAdoptionCount(0);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('adoption_requests')
        .select('id, status')
        .eq('owner_id', currentUserId)
        .eq('status', 'Pending');

      if (error || !data) {
        setUnreviewedAdoptionCount(0);
        return;
      }

      const rawSeen = await AsyncStorage.getItem(
        `${SEEN_ADOPTION_REQUESTS_KEY}_${currentUserId}`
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
  }, [currentUserId]);

  const loadPetDetails = useCallback(async (showSpinner = true) => {
    if (!resolvedPetId) {
      setPet(null);
      setLoading(false);
      return;
    }

    if (showSpinner) {
      setLoading(true);
    }
    setImageFailed(false);

    try {
      const { data, error } = await supabase
        .from('pets')
        .select('*')
        .eq('id', resolvedPetId)
        .maybeSingle();

      if (error) {
        console.error('Error loading pet profile:', error.message);
        if (showSpinner) setPet(null);
        return;
      }

      if (!data) {
        setPet(null);
        return;
      }

      const listing = data as PetListing;
      setPet(listing);

      if (listing.owner_id) {
        const { data: ownerData } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', listing.owner_id)
          .maybeSingle();

        if (ownerData) {
          setOwner(ownerData as UserProfile);
        }
      }
    } catch (err) {
      console.error('Unexpected error loading pet profile:', err);
      if (showSpinner) setPet(null);
    } finally {
      setLoading(false);
    }
  }, [resolvedPetId]);

  useFocusEffect(
    useCallback(() => {
      void loadPetDetails(!pet);
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      loadPetDetails,
      pet,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!currentUserId) return;

    const channel = supabase
      .channel(`pet-profile-menu-badges:${currentUserId}`)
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
          table: 'notifications',
        },
        (payload) => {
          const row: any = payload.new || payload.old;
          if (!row || String(row.user_id ?? '').trim() === currentUserId) {
            void fetchNotificationCount();
          }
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
          if (!row || String(row.owner_id ?? '').trim() === currentUserId) {
            void fetchUnreviewedAdoptionCount();
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    currentUserId,
    fetchNotificationCount,
    fetchUnseenMessageCount,
    fetchUnreviewedAdoptionCount,
  ]);

  // MENU ANIMATION
  const openMenu = () => {
    if (isAnimatingMenuRef.current || isMenuVisible) return;
    isAnimatingMenuRef.current = true;
    setIsMenuVisible(true);
    menuSlide.setValue(270);
    void fetchUnseenMessageCount();
    void fetchNotificationCount();
    void fetchUnreviewedAdoptionCount();

    Animated.timing(menuSlide, {
      toValue: 0,
      duration: 300,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        isAnimatingMenuRef.current = false;
      }
    });
  };

  const closeMenu = (onClosed?: () => void) => {
    if (isAnimatingMenuRef.current) return;
    isAnimatingMenuRef.current = true;

    Animated.timing(menuSlide, {
      toValue: 270,
      duration: 250,
      easing: Easing.in(Easing.ease),
      useNativeDriver: true,
    }).start(({ finished }) => {
      isAnimatingMenuRef.current = false;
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

  const showUnavailable = (section: string) => {
    Alert.alert(section, 'This section will be connected later.');
  };

  // MENU NAVIGATION
  const handleMenuNavigation = (item: string) => {
    closeMenu(() => {
      if (item === 'Log Out') {
        Alert.alert(
          'Log Out',
          'Are you sure you want to log out?',
          [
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
                  Alert.alert('Log Out Failed', err?.message || 'Could not log out.');
                }
              },
            },
          ]
        );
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

  const handleMessageOwner = async () => {
    if (!pet) return;
    if (!currentUserId) {
      Alert.alert('Sign In Required', 'Please sign in to message the owner.');
      return;
    }
    if (currentUserId === pet.owner_id) {
      Alert.alert('Your Listing', 'This is your own pet listing.');
      return;
    }

    setStartingChat(true);
    try {
      const { data: existing } = await supabase
        .from('conversations')
        .select('id')
        .eq('pet_id', pet.id)
        .eq('adopter_id', currentUserId)
        .eq('owner_id', pet.owner_id)
        .maybeSingle();

      let conversationId = existing?.id;

      if (!conversationId) {
        const { data: created, error } = await supabase
          .from('conversations')
          .insert({
            pet_id: pet.id,
            adopter_id: currentUserId,
            owner_id: pet.owner_id,
          })
          .select('id')
          .single();

        if (error) throw error;
        conversationId = created.id;
      }

      router.push({
        pathname: '/chat' as never,
        params: {
          conversationId,
          petId: pet.id,
          otherUserName: toTitleCase(owner?.full_name) || 'Pet Owner',
        },
      });
    } catch (err: any) {
      Alert.alert('Chat Error', err?.message || 'Unable to open chat.');
    } finally {
      setStartingChat(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.errorContainer}>
        <ActivityIndicator size="large" color="#FF9F4B" />
        <Text style={styles.loadingText}>Loading pet profile...</Text>
      </View>
    );
  }

  if (!pet) {
    return (
      <View style={styles.errorContainer}>
        <Ionicons name="paw-outline" size={45} color="#FF9F4B" />
        <Text style={styles.errorTitle}>Pet not found</Text>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isOwner = Boolean(currentUserId && currentUserId === pet.owner_id);
  const fav = isFavorite(pet.id);
  const isAvailable = pet.status === 'Available';
  const hasImage = Boolean(pet.image_url?.trim()) && !imageFailed;

  const displayName = toTitleCase(pet.name) || 'Pet Profile';
  const displayBreed = toTitleCase(pet.breed) || 'Mixed Breed';
  const displayGender = toTitleCase(pet.gender);
  const displaySpecies = toTitleCase(pet.species);
  const displayShelter = toTitleCase(pet.shelter_type) || 'Private Owner';
  const displayGoodWith = isUnspecified(pet.good_with)
    ? 'Not specified'
    : formatCommaListTitleCase(pet.good_with);
  const displayPersonality = isUnspecified(pet.personality)
    ? 'Not specified'
    : formatCommaListTitleCase(pet.personality);
  const formattedAge = formatAgeDisplay(pet.age);
  const formattedWeight = formatWeightDisplay(pet.weight);
  const petCity = formatCityOnly(pet.location);
  const ownerCity = formatCityOnly(owner?.location || pet.location);
  const houseTrainedText = formatHouseTrainedDisplay(pet.house_trained);

  const handleFavorite = () => {
    toggleFavorite(pet.id);
  };

  const handlePrimaryAction = () => {
    if (isOwner) {
      router.push({
        pathname: '/edit-pet' as never,
        params: { petId: pet.id },
      });
      return;
    }

    if (!isAvailable) {
      Alert.alert(
        'Unavailable',
        'This pet is currently not available for adoption.'
      );
      return;
    }

    router.push({
      pathname: '/adoption-request' as never,
      params: {
        petId: String(pet.id),
      },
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
          >
            <Ionicons name="arrow-back" size={23} color="#271209" />
          </TouchableOpacity>

          <Text style={styles.headerTitle} numberOfLines={1}>
            {displayName}
          </Text>

          <View style={styles.headerRightGroup}>
            {!isOwner && (
              <TouchableOpacity
                style={styles.reportButton}
                onPress={() =>
                  router.push({
                    pathname: '/report-pet' as never,
                    params: { petId: pet.id, petName: displayName },
                  })
                }
                activeOpacity={0.75}
              >
                <Ionicons name="flag-outline" size={18} color="#E65B50" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.headerButton}
              onPress={openMenu}
              accessibilityRole="button"
              accessibilityLabel="Open menu"
            >
              <Ionicons name="menu" size={25} color="#271209" />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 120 + insets.bottom },
        ]}
      >
        {/* PET IMAGE */}
        <View style={styles.petImageContainer}>
          {hasImage ? (
            <ImageBackground
              source={{ uri: pet.image_url }}
              style={styles.petImage}
              imageStyle={styles.petImageStyle}
              resizeMode="cover"
              onError={() => setImageFailed(true)}
            >
              <TouchableOpacity
                style={styles.favoriteButton}
                onPress={handleFavorite}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="heart"
                  size={21}
                  color={fav ? '#FF5A5F' : '#FFFFFF'}
                />
              </TouchableOpacity>

              <AvailabilityBadge status={pet.status} />
            </ImageBackground>
          ) : (
            <View style={[styles.petImage, styles.petImagePlaceholder]}>
              <TouchableOpacity
                style={styles.favoriteButton}
                onPress={handleFavorite}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="heart"
                  size={21}
                  color={fav ? '#FF5A5F' : '#FFFFFF'}
                />
              </TouchableOpacity>

              <View style={styles.placeholderIconBox}>
                <Ionicons name="paw-outline" size={46} color="#FF9F4B" />
              </View>

              <AvailabilityBadge status={pet.status} />
            </View>
          )}
        </View>

        {/* PET INFORMATION CARD */}
        <View style={styles.petInfoCard}>
          <Text style={styles.petName}>{displayName}</Text>

          <Text style={styles.petBreed}>{displayBreed}</Text>

          <View style={styles.petInfoBottom}>
            <View style={styles.petTags}>
              <View style={styles.tag}>
                <Ionicons
                  name={displayGender === 'Male' ? 'male' : 'female'}
                  size={12}
                  color="#FFFFFF"
                />
                <Text style={styles.tagText}>{displayGender}</Text>
              </View>

              <View style={styles.tag}>
                <Ionicons name="paw" size={12} color="#FFFFFF" />
                <Text style={styles.tagText}>{displaySpecies}</Text>
              </View>
            </View>

            <View style={styles.locationContainer}>
              <Ionicons
                name="location"
                size={19}
                color="#FF9F4B"
              />
              <Text
                style={[
                  styles.locationText,
                  petCity === '--' && styles.placeholderText,
                ]}
              >
                {petCity}
              </Text>
            </View>
          </View>
        </View>

        {/* OWNER INFORMATION */}
        <View style={styles.ownerCard}>
          <View style={styles.ownerAvatar}>
            {owner?.avatar_url ? (
              <Image
                source={{ uri: owner.avatar_url }}
                style={styles.ownerAvatarImage}
                resizeMode="cover"
              />
            ) : (
              <Ionicons name="person" size={22} color="#FFFFFF" />
            )}
          </View>

          <View style={styles.ownerDetails}>
            <Text
              style={[
                styles.ownerName,
                isUnspecified(owner?.full_name) && styles.placeholderText,
              ]}
            >
              {isUnspecified(owner?.full_name)
                ? 'PawLink Member'
                : toTitleCase(owner?.full_name)}
            </Text>
            <Text style={styles.ownerRole}>
              Owner{ownerCity !== '--' ? ` • ${ownerCity}` : ''}
            </Text>
          </View>

          {!isOwner && (
            <TouchableOpacity
              style={styles.chatIconBtn}
              onPress={handleMessageOwner}
              disabled={startingChat}
              activeOpacity={0.8}
            >
              {startingChat ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="chatbubble-ellipses" size={18} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          )}
        </View>

        {/* AGE AND WEIGHT */}
        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <View style={styles.statHeading}>
              <View style={styles.statIcon}>
                <Ionicons name="paw" size={13} color="#FFFFFF" />
              </View>
              <Text style={styles.statTitle}>Age</Text>
            </View>

            <View style={styles.statValueContainer}>
              <Text
                style={[
                  styles.statValue,
                  formattedAge.value === '--' && styles.placeholderText,
                ]}
              >
                {formattedAge.value}
              </Text>

              {formattedAge.unit !== '' && (
                <Text style={styles.statUnit}>{formattedAge.unit}</Text>
              )}
            </View>
          </View>

          <View style={styles.statCard}>
            <View style={styles.statHeading}>
              <View style={styles.statIcon}>
                <Ionicons name="fitness" size={13} color="#FFFFFF" />
              </View>
              <Text style={styles.statTitle}>Weight</Text>
            </View>

            <View style={styles.statValueContainer}>
              <Text
                style={[
                  styles.statValue,
                  formattedWeight.value === '--' && styles.placeholderText,
                ]}
              >
                {formattedWeight.value}
              </Text>

              {formattedWeight.unit !== '' && (
                <Text style={styles.statUnit}>{formattedWeight.unit}</Text>
              )}
            </View>
          </View>
        </View>

        {/* ABOUT & FAST FACTS */}
        <View style={styles.aboutSection}>
          <Text style={styles.aboutTitle}>About</Text>

          <View style={styles.aboutCard}>
            <Text style={styles.aboutDescription}>
              {pet.description || 'No description available yet.'}
            </Text>

            <View style={styles.factsDivider} />

            <View style={styles.factsList}>
              <Text style={styles.factRow}>
                <Text style={styles.factLabel}>Shelter / Source: </Text>
                {displayShelter}
              </Text>
              <Text style={styles.factRow}>
                <Text style={styles.factLabel}>Good With: </Text>
                {displayGoodWith}
              </Text>
              <Text style={styles.factRow}>
                <Text style={styles.factLabel}>House-Trained: </Text>
                {houseTrainedText}
              </Text>
              <Text style={styles.factRow}>
                <Text style={styles.factLabel}>Personality: </Text>
                {displayPersonality}
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* BOTTOM ACTION BUTTON */}
      <View
        style={[
          styles.bottomContainer,
          { paddingBottom: Math.max(insets.bottom + 12, 24) },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.adoptButton,
            !isOwner && !isAvailable && styles.disabledAdoptButton,
          ]}
          onPress={handlePrimaryAction}
          activeOpacity={0.85}
        >
          <Text style={styles.adoptButtonText}>
            {isOwner
              ? 'Edit Pet Listing'
              : isAvailable
                ? 'Adopt Me'
                : pet.status}
          </Text>
        </TouchableOpacity>
      </View>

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
                accessibilityRole="button"
                accessibilityLabel="Close menu"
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

  headerRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },

  headerButton: {
    width: 35,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },

  reportButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFE5E2',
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
    paddingTop: 30,
  },

  petImageContainer: {
    height: 280,
    borderRadius: 24,
    overflow: 'hidden',
  },

  petImage: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 12,
    paddingHorizontal: 12,
    paddingBottom: 48,
  },

  petImagePlaceholder: {
    backgroundColor: '#FFF3E6',
  },

  placeholderIconBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  petImageStyle: {
    borderRadius: 24,
  },

  favoriteButton: {
    alignSelf: 'flex-end',
    width: 36,
    height: 36,
    borderRadius: 20,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
  },

  availabilityBadge: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#56A5FB',
    paddingHorizontal: 13,
    paddingVertical: 3.5,
    borderRadius: 30,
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

  petInfoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 15,
    marginTop: -28,
    marginHorizontal: 0,
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.13,
    shadowRadius: 4,
    zIndex: 1,
  },

  petName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 18,
    color: '#271209',
  },

  petBreed: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#555555',
    marginTop: 1,
  },

  petInfoBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 17,
  },

  petTags: {
    flexDirection: 'row',
    gap: 6,
  },

  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#93CC65',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 20,
    gap: 3,
  },

  tagText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#FFFFFF',
  },

  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },

  locationText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#271209',
  },

  ownerCard: {
    minHeight: 73,
    backgroundColor: '#FFFFFF',
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginTop: 23,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  ownerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#DCD9D9',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },

  ownerAvatarImage: {
    width: '100%',
    height: '100%',
  },

  ownerDetails: {
    flex: 1,
    marginLeft: 10,
  },

  ownerName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
  },

  ownerRole: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
  },

  chatIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },

  statsContainer: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 17,
  },

  statCard: {
    flex: 1,
    minHeight: 82,
    backgroundColor: '#FFFFFF',
    borderRadius: 17,
    paddingHorizontal: 13,
    paddingVertical: 10,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  statHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  statIcon: {
    width: 22,
    height: 22,
    borderRadius: 12,
    backgroundColor: '#93CC65',
    alignItems: 'center',
    justifyContent: 'center',
  },

  statTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
  },

  statValueContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    marginTop: 7,
  },

  statValue: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 20,
    color: '#271209',
  },

  statUnit: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#271209',
  },

  aboutSection: {
    marginTop: 25,
  },

  aboutTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
    marginLeft: 10,
    marginBottom: 8,
  },

  aboutCard: {
    minHeight: 120,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 17,
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
  },

  aboutDescription: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    lineHeight: 18,
    color: '#555555',
    textAlign: 'justify',
  },

  factsDivider: {
    height: 1,
    backgroundColor: '#F2F2F2',
    marginVertical: 12,
  },

  factsList: {
    gap: 5,
  },

  factRow: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#555555',
  },

  factLabel: {
    fontFamily: 'Poppins_700Bold',
    color: '#271209',
  },

  placeholderText: {
    color: '#A6A6A6',
  },

  bottomContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 17,
    paddingTop: 10,
  },

  adoptButton: {
    height: 48,
    backgroundColor: '#FF9F4B',
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
  },

  disabledAdoptButton: {
    backgroundColor: '#CCCCCC',
  },

  adoptButtonText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#FFFFFF',
  },

  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 24,
  },

  loadingText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
    marginTop: 10,
  },

  errorTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
    marginTop: 12,
  },

  backButton: {
    backgroundColor: '#FF9F4B',
    paddingHorizontal: 25,
    paddingVertical: 10,
    borderRadius: 20,
    marginTop: 15,
  },

  backButtonText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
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