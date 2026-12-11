import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { logoutUser } from '../services/authService';
import { auth } from '../services/firebaseConfig';
import { supabase } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

type ListingStatus = 'Available' | 'Pending' | 'Adopted';
type AgeUnit = 'month' | 'year';
type PickerMode = 'edit' | 'delete';

type PetListing = {
  id: string;
  name: string;
  breed: string;
  gender: string;
  age: string;
  status: ListingStatus;
  image_url: string | null;
  owner_id: string;
  created_at?: string;
};

type PendingDeletion = {
  pet: PetListing;
  originalIndex: number;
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

const statusOptions: Array<'All' | ListingStatus> = [
  'All',
  'Available',
  'Pending',
  'Adopted',
];

const UNDO_DURATION_MS = 5000;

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

const parseAgeParts = (rawAge?: string | null): { count: string; unit: AgeUnit } => {
  const trimmed = (rawAge || '').trim();
  if (!trimmed) return { count: '', unit: 'year' };

  const isMonth = /\b(mo|mos|month|months)\b/i.test(trimmed);
  const numMatch = trimmed.match(/(\d+(?:\.\d+)?)/);
  const count = numMatch
    ? numMatch[1]
    : trimmed
        .replace(
          /\s*(years?\s*old|yrs?\s*old|months?\s*old|mos?\s*old|years?|yrs?|months?|mos?|old)$/i,
          ''
        )
        .trim();

  return {
    count,
    unit: isMonth ? 'month' : 'year',
  };
};

const formatAgeWithUnit = (count: string, unit: AgeUnit = 'year'): string => {
  const cleanCount = count.trim();
  if (!cleanCount) return '--';

  const numeric = Number(cleanCount);
  const isSingular = !Number.isNaN(numeric) && numeric === 1;

  if (unit === 'month') {
    return `${cleanCount} ${isSingular ? 'month' : 'months'} old`;
  }
  return `${cleanCount} ${isSingular ? 'year' : 'years'} old`;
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

export default function MyPetListingsScreen() {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, isAdmin } = useAuth();

  const ownerId = (
    profile?.id ||
    firebaseUser?.uid ||
    auth.currentUser?.uid ||
    ''
  ).trim();

  const [listings, setListings] = useState<PetListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [selectedStatus, setSelectedStatus] =
    useState<'All' | ListingStatus>('All');
  const [showAllListings, setShowAllListings] = useState(false);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [actionPickerVisible, setActionPickerVisible] = useState(false);
  const [actionPickerMode, setActionPickerMode] = useState<PickerMode>('edit');
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  // UNDO DELETE STATE
  const [pendingDeletion, setPendingDeletion] =
    useState<PendingDeletion | null>(null);
  const pendingDeletionRef = useRef<PendingDeletion | null>(null);
  const deleteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoAnim = useRef(new Animated.Value(0)).current;

  // AGE UNIT MODAL STATE (YEAR / MONTH)
  const [ageModalVisible, setAgeModalVisible] = useState(false);
  const [ageTargetPet, setAgeTargetPet] = useState<PetListing | null>(null);
  const [ageCountInput, setAgeCountInput] = useState('');
  const [ageUnitChoice, setAgeUnitChoice] = useState<AgeUnit>('year');
  const [savingAge, setSavingAge] = useState(false);

  const menuSlide = useRef(new Animated.Value(270)).current;

  const executePermanentDelete = useCallback(async (pet: PetListing) => {
    const { error } = await supabase
      .from('pets')
      .delete()
      .eq('id', pet.id);

    if (error) {
      console.error('Error deleting pet:', error.message);
      Alert.alert(
        'Delete Failed',
        `Could not delete ${pet.name}'s listing. Restoring it now.`
      );
      setListings((prev) =>
        prev.some((item) => item.id === pet.id) ? prev : [pet, ...prev]
      );
    }
  }, []);

  const hideUndoBanner = useCallback(() => {
    Animated.timing(undoAnim, {
      toValue: 0,
      duration: 200,
      easing: Easing.in(Easing.ease),
      useNativeDriver: true,
    }).start(() => {
      setPendingDeletion(null);
    });
  }, [undoAnim]);

  const flushPendingDeletion = useCallback(async () => {
    if (deleteTimerRef.current) {
      clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }

    const current = pendingDeletionRef.current;
    if (!current) return;

    pendingDeletionRef.current = null;
    setPendingDeletion(null);
    undoAnim.setValue(0);

    await executePermanentDelete(current.pet);
  }, [executePermanentDelete, undoAnim]);

  // Flush any pending deletion if the user leaves/unmounts the screen
  useEffect(() => {
    return () => {
      if (deleteTimerRef.current) {
        clearTimeout(deleteTimerRef.current);
      }
      const remaining = pendingDeletionRef.current;
      if (remaining) {
        pendingDeletionRef.current = null;
        void supabase.from('pets').delete().eq('id', remaining.pet.id);
      }
    };
  }, []);

  const fetchMyListings = useCallback(async () => {
    if (!ownerId) {
      setListings([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('pets')
        .select(
          'id, name, breed, gender, age, status, image_url, owner_id, created_at'
        )
        .eq('owner_id', ownerId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching pet listings:', error.message);
        Alert.alert('Error', 'Could not load your pet listings.');
        return;
      }

      const pendingId = pendingDeletionRef.current?.pet.id;
      const fetched = ((data as PetListing[]) ?? []).filter(
        (item) => item.id !== pendingId
      );

      setBrokenImages({});
      setListings(fetched);
    } catch (err) {
      console.error('Unexpected error fetching listings:', err);
    } finally {
      setLoading(false);
    }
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
      void fetchMyListings();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      fetchMyListings,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!ownerId) return;

    const channelName = `my_pet_listings_realtime:${ownerId}:${Date.now()}`;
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
  ]);

  const openAgeModal = (pet: PetListing) => {
    const parsed = parseAgeParts(pet.age);
    setAgeTargetPet(pet);
    setAgeCountInput(parsed.count);
    setAgeUnitChoice(parsed.unit);
    setAgeModalVisible(true);
  };

  const handleSaveAgeUnit = async () => {
    if (!ageTargetPet) return;

    const trimmedCount = ageCountInput.trim();
    if (!trimmedCount) {
      Alert.alert('Age Required', 'Please enter a number for the age.');
      return;
    }

    const formattedAge = formatAgeWithUnit(trimmedCount, ageUnitChoice);

    setSavingAge(true);
    try {
      const { error } = await supabase
        .from('pets')
        .update({ age: formattedAge })
        .eq('id', ageTargetPet.id);

      if (error) {
        console.error('Error updating pet age:', error.message);
        Alert.alert('Error', 'Could not update age.');
        return;
      }

      setListings((prev) =>
        prev.map((item) =>
          item.id === ageTargetPet.id ? { ...item, age: formattedAge } : item
        )
      );
      setAgeModalVisible(false);
      setAgeTargetPet(null);
    } catch (err) {
      console.error('Unexpected error updating age:', err);
      Alert.alert('Error', 'Could not update age.');
    } finally {
      setSavingAge(false);
    }
  };

  const filteredListings = useMemo(() => {
    const search = searchText.trim().toLowerCase();

    return listings.filter((pet) => {
      const matchesStatus =
        selectedStatus === 'All' || pet.status === selectedStatus;

      const matchesSearch =
        !search ||
        pet.name.toLowerCase().includes(search) ||
        pet.breed.toLowerCase().includes(search);

      return matchesStatus && matchesSearch;
    });
  }, [listings, searchText, selectedStatus]);

  const visibleListings = useMemo(() => {
    if (showAllListings || filteredListings.length <= 2) {
      return filteredListings;
    }
    return filteredListings.slice(0, 2);
  }, [filteredListings, showAllListings]);

  const hasMoreThanTwo = filteredListings.length > 2;

  const navigateToEditListing = (pet: PetListing) => {
    setActionPickerVisible(false);
    router.push({
      pathname: '/edit-pet' as never,
      params: { petId: String(pet.id) },
    });
  };

  const scheduleDeleteWithUndo = useCallback(
    async (targetPet: PetListing) => {
      if (pendingDeletionRef.current) {
        await flushPendingDeletion();
      }

      const originalIndex = listings.findIndex(
        (item) => item.id === targetPet.id
      );

      setListings((prev) => prev.filter((item) => item.id !== targetPet.id));

      const nextPending: PendingDeletion = {
        pet: targetPet,
        originalIndex: originalIndex >= 0 ? originalIndex : 0,
      };
      pendingDeletionRef.current = nextPending;
      setPendingDeletion(nextPending);

      undoAnim.setValue(0);
      Animated.timing(undoAnim, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }).start();

      deleteTimerRef.current = setTimeout(async () => {
        deleteTimerRef.current = null;
        const expired = pendingDeletionRef.current;
        if (!expired || expired.pet.id !== targetPet.id) return;

        pendingDeletionRef.current = null;
        hideUndoBanner();
        await executePermanentDelete(expired.pet);
      }, UNDO_DURATION_MS);
    },
    [
      executePermanentDelete,
      flushPendingDeletion,
      hideUndoBanner,
      listings,
      undoAnim,
    ]
  );

  const handleUndoDelete = () => {
    if (deleteTimerRef.current) {
      clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }

    const restored = pendingDeletionRef.current;
    if (!restored) return;

    pendingDeletionRef.current = null;
    hideUndoBanner();

    setListings((prev) => {
      if (prev.some((item) => item.id === restored.pet.id)) return prev;
      const copy = [...prev];
      const insertIndex = Math.min(restored.originalIndex, copy.length);
      copy.splice(insertIndex, 0, restored.pet);
      return copy;
    });
  };

  const confirmDeleteListing = (targetPet: PetListing) => {
    setActionPickerVisible(false);

    Alert.alert(
      'Delete Pet Listing',
      `Are you sure you want to delete ${targetPet.name}'s listing?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void scheduleDeleteWithUndo(targetPet);
          },
        },
      ]
    );
  };

  const handleEditPress = () => {
    const pool = filteredListings.length > 0 ? filteredListings : listings;

    if (pool.length === 0) {
      Alert.alert('No Listings', 'You do not have any pet listing to edit.');
      return;
    }

    if (pool.length === 1) {
      navigateToEditListing(pool[0]);
      return;
    }

    setActionPickerMode('edit');
    setActionPickerVisible(true);
  };

  const handleDeletePress = () => {
    const pool = filteredListings.length > 0 ? filteredListings : listings;

    if (pool.length === 0) {
      Alert.alert('No Listings', 'You do not have any pet listing to delete.');
      return;
    }

    if (pool.length === 1) {
      confirmDeleteListing(pool[0]);
      return;
    }

    setActionPickerMode('delete');
    setActionPickerVisible(true);
  };

  const handlePickerSelect = (pet: PetListing) => {
    if (actionPickerMode === 'edit') {
      navigateToEditListing(pet);
    } else {
      confirmDeleteListing(pet);
    }
  };

  const openPetProfile = (pet: PetListing) => {
    router.push({
      pathname: '/pet-profile',
      params: { petId: String(pet.id) },
    });
  };

  const showUnavailable = (section: string) => {
    Alert.alert(section, 'This section will be connected later.');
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
      if (item === 'My Pet Listings') {
        return;
      }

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
                  Alert.alert(
                    'Log Out Failed',
                    err?.message || 'Could not log out.'
                  );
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

  const selectableListings =
    filteredListings.length > 0 ? filteredListings : listings;

  const bottomPadding = Math.max(insets.bottom + 12, 20);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* HEADER, SEARCH, AND STATUS FILTERS */}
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

          <Text style={styles.headerTitle}>My Pet Listings</Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>

        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search your pet listings..."
            placeholderTextColor="#999999"
            value={searchText}
            onChangeText={(text) => {
              setSearchText(text);
              setShowAllListings(false);
            }}
            returnKeyType="search"
          />

          <View style={styles.searchButton}>
            <Ionicons name="search" size={22} color="#FFFFFF" />
          </View>
        </View>

        <View style={styles.statusTabs}>
          {statusOptions.map((status) => {
            const isSelected = selectedStatus === status;

            return (
              <TouchableOpacity
                key={status}
                style={[
                  styles.statusTab,
                  isSelected && styles.activeStatusTab,
                ]}
                onPress={() => {
                  setSelectedStatus(status);
                  setShowAllListings(false);
                }}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.statusTabText,
                    isSelected && styles.activeStatusTabText,
                  ]}
                >
                  {status}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* LISTINGS */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: (pendingDeletion ? 190 : 125) + insets.bottom },
        ]}
      >
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Your Listings</Text>
          <Text style={styles.listingCount}>
            {filteredListings.length}{' '}
            {filteredListings.length === 1 ? 'pet' : 'pets'}
          </Text>
        </View>

        {loading ? (
          <View style={styles.emptyState}>
            <ActivityIndicator size="large" color="#FF9F4B" />
            <Text style={styles.emptyDescription}>
              Loading your pet listings...
            </Text>
          </View>
        ) : filteredListings.length > 0 ? (
          <>
            {visibleListings.map((pet) => {
              const hasUploadedImage =
                Boolean(pet.image_url?.trim()) && !brokenImages[pet.id];
              const parsedAge = parseAgeParts(pet.age);
              const displayAge = parsedAge.count
                ? formatAgeWithUnit(parsedAge.count, parsedAge.unit)
                : pet.age;

              return (
                <View key={pet.id} style={styles.listingSection}>
                  <View style={styles.petCard}>
                    <View style={styles.petCardMain}>
                      <View style={styles.petImageContainer}>
                        {hasUploadedImage ? (
                          <Image
                            source={{ uri: pet.image_url! }}
                            style={styles.petImage}
                            resizeMode="cover"
                            onError={() =>
                              setBrokenImages((prev) => ({
                                ...prev,
                                [pet.id]: true,
                              }))
                            }
                          />
                        ) : (
                          <View style={styles.petImagePlaceholder}>
                            <Ionicons
                              name="paw-outline"
                              size={36}
                              color="#FF9F4B"
                            />
                          </View>
                        )}
                      </View>

                      <View style={styles.petDetails}>
                        <Text style={styles.petName}>{pet.name}</Text>

                        <Text style={styles.petBreed} numberOfLines={2}>
                          {pet.breed}
                        </Text>

                        <View style={styles.petTags}>
                          <View style={styles.petTag}>
                            <Ionicons
                              name={pet.gender === 'Male' ? 'male' : 'female'}
                              size={12}
                              color="#FFFFFF"
                            />
                            <Text style={styles.petTagText}>{pet.gender}</Text>
                          </View>

                          <TouchableOpacity
                            style={styles.petTag}
                            onPress={() => openAgeModal(pet)}
                            activeOpacity={0.75}
                          >
                            <Ionicons name="paw" size={12} color="#FFFFFF" />
                            <Text style={styles.petTagText}>{displayAge}</Text>
                          </TouchableOpacity>
                        </View>

                        <AvailabilityBadge status={pet.status} />

                        <TouchableOpacity
                          style={styles.viewProfileButton}
                          onPress={() => openPetProfile(pet)}
                          activeOpacity={0.75}
                        >
                          <Text style={styles.viewProfileText}>
                            View Profile
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                </View>
              );
            })}

            {hasMoreThanTwo && (
              <TouchableOpacity
                style={styles.viewAllButton}
                onPress={() => setShowAllListings((prev) => !prev)}
                activeOpacity={0.8}
              >
                <Text style={styles.viewAllButtonText}>
                  {showAllListings
                    ? 'Show Less'
                    : `View All Listings (${filteredListings.length})`}
                </Text>
                <Ionicons
                  name={showAllListings ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color="#FF9F4B"
                />
              </TouchableOpacity>
            )}

            {/* SINGLE USER ACTIONS SECTION */}
            <View style={styles.userActionsSection}>
              <Text style={styles.userActionsTitle}>User Actions</Text>

              <TouchableOpacity
                style={styles.userActionCard}
                onPress={handleEditPress}
                activeOpacity={0.8}
              >
                <View style={styles.editIcon}>
                  <Ionicons
                    name="create-outline"
                    size={20}
                    color="#F3A04F"
                  />
                </View>

                <View style={styles.actionTextContainer}>
                  <Text style={styles.actionTitle}>Edit Pet Listing</Text>
                  <Text style={styles.actionSubtitle}>
                    {selectableListings.length > 1
                      ? 'Pick which pet listing to edit'
                      : 'Update pet listing information'}
                  </Text>
                </View>

                <Ionicons
                  name="chevron-forward"
                  size={21}
                  color="#777777"
                />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.userActionCard}
                onPress={handleDeletePress}
                activeOpacity={0.8}
              >
                <View style={styles.deleteIcon}>
                  <Ionicons
                    name="trash-outline"
                    size={20}
                    color="#E65B50"
                  />
                </View>

                <View style={styles.actionTextContainer}>
                  <Text style={styles.actionTitle}>Delete Pet Listing</Text>
                  <Text style={styles.actionSubtitle}>
                    {selectableListings.length > 1
                      ? 'Pick which pet listing to delete'
                      : 'Remove pet listing from the system'}
                  </Text>
                </View>

                <Ionicons
                  name="chevron-forward"
                  size={21}
                  color="#777777"
                />
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="paw-outline" size={42} color="#FF9F4B" />

            <Text style={styles.emptyTitle}>No pet listings found</Text>

            <Text style={styles.emptyDescription}>
              {searchText.trim()
                ? 'Try searching for another pet.'
                : 'Your pet listings will appear here.'}
            </Text>
          </View>
        )}
      </ScrollView>

      {/* UNDO DELETE TOAST BANNER */}
      {pendingDeletion && (
        <Animated.View
          style={[
            styles.undoBanner,
            {
              bottom: bottomPadding + 58,
              opacity: undoAnim,
              transform: [
                {
                  translateY: undoAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [16, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.undoTextGroup}>
            <View style={styles.undoIconBadge}>
              <Ionicons name="trash-outline" size={16} color="#E65B50" />
            </View>
            <Text style={styles.undoText} numberOfLines={1}>
              Deleted {pendingDeletion.pet.name}&apos;s listing
            </Text>
          </View>

          <TouchableOpacity
            style={styles.undoButton}
            onPress={handleUndoDelete}
            activeOpacity={0.85}
          >
            <Text style={styles.undoButtonText}>Undo</Text>
          </TouchableOpacity>
        </Animated.View>
      )}

      {/* AGE UNIT MODAL (MONTHS OR YEARS OLD) */}
      <Modal
        visible={ageModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAgeModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setAgeModalVisible(false)}
        >
          <TouchableOpacity
            style={styles.pickerModalCard}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={styles.pickerModalTitle}>
              Set Age{ageTargetPet ? ` for ${ageTargetPet.name}` : ''}
            </Text>

            <TextInput
              style={styles.ageInput}
              placeholder="Enter age (e.g. 1, 2, or 6)"
              placeholderTextColor="#999999"
              keyboardType="decimal-pad"
              value={ageCountInput}
              onChangeText={setAgeCountInput}
            />

            <View style={styles.ageUnitRow}>
              <TouchableOpacity
                style={[
                  styles.ageUnitOption,
                  ageUnitChoice === 'month' && styles.ageUnitOptionActive,
                ]}
                onPress={() => setAgeUnitChoice('month')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.ageUnitOptionText,
                    ageUnitChoice === 'month' && styles.ageUnitOptionTextActive,
                  ]}
                >
                  Month(s) old
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.ageUnitOption,
                  ageUnitChoice === 'year' && styles.ageUnitOptionActive,
                ]}
                onPress={() => setAgeUnitChoice('year')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.ageUnitOptionText,
                    ageUnitChoice === 'year' && styles.ageUnitOptionTextActive,
                  ]}
                >
                  Year(s) old
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.ageModalActions}>
              <TouchableOpacity
                style={styles.pickerCancelBtn}
                onPress={() => setAgeModalVisible(false)}
                disabled={savingAge}
              >
                <Text style={styles.pickerCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.ageSaveBtn}
                onPress={handleSaveAgeUnit}
                disabled={savingAge}
                activeOpacity={0.85}
              >
                {savingAge ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.ageSaveBtnText}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* CHOOSE WHICH PET LISTING TO EDIT OR DELETE */}
      <Modal
        visible={actionPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setActionPickerVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setActionPickerVisible(false)}
        >
          <View style={styles.pickerModalCard}>
            <Text style={styles.pickerModalTitle}>
              {actionPickerMode === 'edit'
                ? 'Select a pet listing to edit'
                : 'Select a pet listing to delete'}
            </Text>

            <ScrollView style={styles.pickerList}>
              {selectableListings.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.pickerOptionRow}
                  onPress={() => handlePickerSelect(item)}
                  activeOpacity={0.75}
                >
                  <View style={styles.pickerOptionInfo}>
                    <Text style={styles.pickerOptionName}>{item.name}</Text>
                    <Text style={styles.pickerOptionMeta}>
                      {item.breed} • {item.status}
                    </Text>
                  </View>
                  <Ionicons
                    name={
                      actionPickerMode === 'edit'
                        ? 'chevron-forward'
                        : 'trash-outline'
                    }
                    size={18}
                    color={
                      actionPickerMode === 'edit' ? '#FF9F4B' : '#E65B50'
                    }
                  />
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={styles.pickerCancelBtn}
              onPress={() => setActionPickerVisible(false)}
            >
              <Text style={styles.pickerCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ADD NEW PET BUTTON */}
      <View
        style={[
          styles.bottomContainer,
          { paddingBottom: bottomPadding },
        ]}
      >
        <TouchableOpacity
          style={styles.addPetButton}
          onPress={() => router.push('/add-pet')}
          activeOpacity={0.85}
        >
          <Ionicons name="add" size={22} color="#FFFFFF" />
          <Text style={styles.addPetButtonText}>Add New Pet</Text>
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
                active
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

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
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
  searchContainer: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 30,
    paddingLeft: 18,
    paddingRight: 5,
    marginTop: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
  },
  searchButton: {
    width: 40,
    height: 40,
    borderRadius: 25,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 14,
    paddingBottom: 17,
  },
  statusTab: {
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 25,
    backgroundColor: '#F5F5F5',
  },
  activeStatusTab: { backgroundColor: '#FF9F4B' },
  statusTabText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#555555',
  },
  activeStatusTabText: { color: '#FFFFFF' },
  scrollContent: { paddingHorizontal: 17, paddingTop: 16 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 3,
    marginBottom: 10,
    paddingHorizontal: 10,
  },
  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
  },
  listingCount: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
  },
  listingSection: { marginBottom: 14 },
  petCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 9,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },
  petCardMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  petImageContainer: {
    width: 140,
    height: 150,
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: '#E5E5E5',
    marginTop: 10,
    flexShrink: 0,
  },
  petImage: { width: '100%', height: '100%' },
  petImagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF3E6',
  },
  petDetails: { flex: 1, paddingTop: 2 },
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
    flexWrap: 'wrap',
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
  viewAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFF5EB',
    borderWidth: 1.5,
    borderColor: '#FF9F4B',
    borderRadius: 22,
    paddingVertical: 10,
    marginTop: 2,
    marginBottom: 14,
  },
  viewAllButtonText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#FF9F4B',
  },
  userActionsSection: { marginTop: 6, gap: 9 },
  userActionsTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
    marginLeft: 13,
    marginBottom: 0,
  },
  userActionCard: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 9,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 3,
  },
  editIcon: {
    width: 34,
    height: 34,
    borderRadius: 18,
    backgroundColor: '#FFE5CC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  deleteIcon: {
    width: 34,
    height: 34,
    borderRadius: 18,
    backgroundColor: '#FFE0DC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  actionTextContainer: { flex: 1, gap: 1 },
  actionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
  },
  actionSubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
  },

  // UNDO BANNER — MATCHES APP CARD & PILL BUTTON SYSTEM
  undoBanner: {
    position: 'absolute',
    left: 17,
    right: 17,
    minHeight: 54,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingLeft: 10,
    paddingRight: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    elevation: 5,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    zIndex: 20,
  },
  undoTextGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  undoIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 18,
    backgroundColor: '#FFE0DC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoText: {
    flex: 1,
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#271209',
  },
  undoButton: {
    backgroundColor: '#FF9F4B',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoButtonText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#FFFFFF',
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  pickerModalCard: {
    width: '100%',
    maxHeight: '70%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    elevation: 8,
  },
  pickerModalTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
    marginBottom: 12,
  },
  ageInput: {
    backgroundColor: '#F5F5F5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontFamily: 'Poppins_500Medium',
    fontSize: 13,
    color: '#271209',
    marginBottom: 12,
  },
  ageUnitRow: { flexDirection: 'row', gap: 10 },
  ageUnitOption: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
  },
  ageUnitOptionActive: { backgroundColor: '#FF9F4B' },
  ageUnitOptionText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#555555',
  },
  ageUnitOptionTextActive: { color: '#FFFFFF' },
  ageModalActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 16,
  },
  ageSaveBtn: {
    backgroundColor: '#FF9F4B',
    paddingHorizontal: 22,
    paddingVertical: 9,
    borderRadius: 20,
    minWidth: 76,
    alignItems: 'center',
  },
  ageSaveBtnText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#FFFFFF',
  },
  pickerList: { maxHeight: 280 },
  pickerOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  pickerOptionInfo: { flex: 1, paddingRight: 10 },
  pickerOptionName: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: '#271209',
  },
  pickerOptionMeta: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
    marginTop: 2,
  },
  pickerCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  pickerCancelText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#FF9F4B',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 25,
    paddingVertical: 45,
  },
  emptyTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
    marginTop: 12,
  },
  emptyDescription: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
    textAlign: 'center',
    marginTop: 5,
  },
  bottomContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 17,
    paddingTop: 10,
  },
  addPetButton: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#FF9F4B',
    borderRadius: 30,
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
  },
  addPetButtonText: {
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
});