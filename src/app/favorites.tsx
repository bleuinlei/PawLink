import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  ImageBackground,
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
import { useFavorites } from '../context/FavoritesContext';
import { logoutUser } from '../services/authService';
import { supabase, type PetListing } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

export type Pet = {
  id: number | string;
  name: string;
  breed: string;
  gender: string;
  age: string;
  category: 'Dogs' | 'Cats' | string;
  imageUrl?: string;
  shelter?: string;
  goodWith?: string;
  houseTrained?: string;
  personality?: string;
};

type FavoritesScreenProps = {
  pets?: Pet[];
  onLogout?: () => Promise<void> | void;
};

const MENU_ROUTES: Record<string, string> = {
  Home: '/home',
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

const displayFact = (value?: string) => {
  if (!value || value.trim() === '' || value === 'Not specified') {
    return '--';
  }
  return value;
};

function mapSupabasePetToCardPet(row: PetListing): Pet {
  const category =
    row.species === 'Dog'
      ? 'Dogs'
      : row.species === 'Cat'
        ? 'Cats'
        : row.species || 'Pets';

  return {
    id: row.id,
    name: row.name,
    breed: row.breed,
    gender: row.gender,
    age: row.age,
    category,
    imageUrl: row.image_url || undefined,
    shelter: row.shelter_type || row.location || 'Private Owner',
    goodWith: row.good_with || 'Not specified',
    houseTrained: row.house_trained ? 'Yes' : 'No',
    personality: row.personality || 'Not specified',
  };
}

// PET FLIP CARD

type PetFlipCardProps = {
  pet: Pet;
  onToggleFavorite: (id: string) => void;
};

function PetFlipCard({
  pet,
  onToggleFavorite,
}: PetFlipCardProps) {
  const flipAnimation = useRef(new Animated.Value(0)).current;

  const [isFlipped, setIsFlipped] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);

  const flipCard = () => {
    if (isAnimating) return;

    const nextFlipState = !isFlipped;
    setIsAnimating(true);

    Animated.timing(flipAnimation, {
      toValue: nextFlipState ? 1 : 0,
      duration: 650,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setIsFlipped(nextFlipState);
      }
      setIsAnimating(false);
    });
  };

  const frontRotate = flipAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  const backRotate = flipAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: ['-180deg', '0deg'],
  });

  const frontOpacity = flipAnimation.interpolate({
    inputRange: [0, 0.49, 0.5, 1],
    outputRange: [1, 1, 0, 0],
  });

  const backOpacity = flipAnimation.interpolate({
    inputRange: [0, 0.49, 0.5, 1],
    outputRange: [0, 0, 1, 1],
  });

  return (
    <View style={styles.petCardWrapper}>
      {/* FRONT SIDE */}
      <Animated.View
        style={[
          styles.petCardFace,
          {
            opacity: frontOpacity,
            transform: [
              { perspective: 1000 },
              { rotateY: frontRotate },
            ],
          },
        ]}
        pointerEvents={!isFlipped && !isAnimating ? 'auto' : 'none'}
      >
        <View style={styles.petCard}>
          <ImageBackground
            source={pet.imageUrl ? { uri: pet.imageUrl } : undefined}
            style={styles.petImage}
            imageStyle={styles.petImageStyle}
            resizeMode="cover"
          >
            <TouchableOpacity
              style={styles.favoriteButton}
              onPress={() => onToggleFavorite(String(pet.id))}
            >
              <Ionicons
                name="heart"
                size={22}
                color="#FF5A5F"
              />
            </TouchableOpacity>
          </ImageBackground>

          <View style={styles.petDetails}>
            <Text style={styles.petName} numberOfLines={1}>
              {pet.name}
            </Text>

            <Text style={styles.petBreed} numberOfLines={1}>
              {pet.breed}
            </Text>

            <View style={styles.petTags}>
              <View style={styles.tag}>
                <Ionicons
                  name={pet.gender === 'Male' ? 'male' : 'female'}
                  size={12}
                  color="#FFFFFF"
                />
                <Text style={styles.tagText}>{pet.gender}</Text>
              </View>

              <View style={styles.tag}>
                <Ionicons name="paw" size={12} color="#FFFFFF" />
                <Text style={styles.tagText}>{pet.age}</Text>
              </View>
            </View>

            {/* VIEW PROFILE */}
            <TouchableOpacity
              style={styles.viewProfileButton}
              onPress={() =>
                router.push({
                  pathname: '/pet-profile',
                  params: {
                    petId: String(pet.id),
                  },
                } as never)
              }
            >
              <Text style={styles.viewProfileText}>
                View Profile
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.fastFactsButton}
              onPress={flipCard}
              disabled={isAnimating}
            >
              <Ionicons
                name="information-circle-outline"
                size={15}
                color="#56A5FB"
              />
              <Text style={styles.fastFactsText}>Fast Facts</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Animated.View>

      {/* BACK SIDE */}
      <Animated.View
        style={[
          styles.petCardFace,
          styles.backFace,
          {
            opacity: backOpacity,
            transform: [
              { perspective: 1000 },
              { rotateY: backRotate },
            ],
          },
        ]}
        pointerEvents={isFlipped && !isAnimating ? 'auto' : 'none'}
      >
        <View style={styles.fastFactsCard}>
          <Text style={styles.fastFactsTitle} numberOfLines={1}>
            About {pet.name}
          </Text>

          <View style={styles.factsDivider} />

          {/* SHELTER */}
          <View style={styles.factRow}>
            <View style={styles.factLabel}>
              <Ionicons
                name="location-outline"
                size={18}
                color="#FFFFFF"
              />
              <Text style={styles.factName}>Shelter</Text>
            </View>

            <Text style={styles.factValue} numberOfLines={1}>
              {displayFact(pet.shelter)}
            </Text>
          </View>

          <View style={styles.factsDivider} />

          {/* GOOD WITH */}
          <View style={styles.factRow}>
            <View style={styles.factLabel}>
              <Ionicons
                name="people-outline"
                size={18}
                color="#FFFFFF"
              />
              <Text style={styles.factName}>Good with</Text>
            </View>

            <Text style={styles.factValue} numberOfLines={1}>
              {displayFact(pet.goodWith)}
            </Text>
          </View>

          <View style={styles.factsDivider} />

          {/* HOUSE-TRAINED */}
          <View style={styles.factRow}>
            <View style={styles.factLabel}>
              <Ionicons
                name="checkmark-circle-outline"
                size={18}
                color="#FFFFFF"
              />
              <Text style={styles.factName}>House-trained?</Text>
            </View>

            <Text style={styles.factValue} numberOfLines={1}>
              {displayFact(pet.houseTrained)}
            </Text>
          </View>

          <View style={styles.factsDivider} />

          {/* PERSONALITY */}
          <View style={styles.factRow}>
            <View style={styles.factLabel}>
              <Ionicons
                name="star-outline"
                size={18}
                color="#FFFFFF"
              />
              <Text style={styles.factName}>Personality</Text>
            </View>

            <Text style={styles.factValue} numberOfLines={1}>
              {displayFact(pet.personality)}
            </Text>
          </View>

          <View style={styles.backFooter}>
            <TouchableOpacity
              style={styles.petCardButton}
              onPress={flipCard}
              disabled={isAnimating}
            >
              <Text style={styles.petCardButtonText}>Pet Card</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

// FAVORITES SCREEN

export default function FavoritesScreen({
  pets = [],
  onLogout,
}: FavoritesScreenProps) {
  const insets = useSafeAreaInsets();
  const { isAdmin, profile, firebaseUser } = useAuth();
  const { favoriteIds, toggleFavorite, refreshFavorites } = useFavorites();

  const currentUserId = (profile?.id || firebaseUser?.uid || '').trim();

  const [searchText, setSearchText] = useState('');
  const [fetchedPets, setFetchedPets] = useState<Pet[]>([]);
  const [loadingPets, setLoadingPets] = useState(true);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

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

  const cleanFavoriteIds = Array.from(new Set(favoriteIds.map((id) => String(id))));

  const loadFavoritePets = useCallback(async () => {
    if (cleanFavoriteIds.length === 0) {
      setFetchedPets([]);
      setLoadingPets(false);
      return;
    }

    setLoadingPets(true);
    try {
      const { data, error } = await supabase
        .from('pets')
        .select('*')
        .in('id', cleanFavoriteIds);

      if (error) {
        console.error('Error loading favorite pets:', error.message);
        return;
      }

      const rows = (data as PetListing[]) ?? [];
      const orderMap = new Map(cleanFavoriteIds.map((id, index) => [id, index]));
      const sorted = [...rows].sort(
        (a, b) => (orderMap.get(String(a.id)) ?? 0) - (orderMap.get(String(b.id)) ?? 0)
      );

      setFetchedPets(sorted.map(mapSupabasePetToCardPet));
    } finally {
      setLoadingPets(false);
    }
  }, [cleanFavoriteIds.join(',')]);

  useEffect(() => {
    loadFavoritePets();
  }, [loadFavoritePets]);

  useFocusEffect(
    useCallback(() => {
      refreshFavorites();
      void loadFavoritePets();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      refreshFavorites,
      loadFavoritePets,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!currentUserId) return;

    const channel = supabase
      .channel(`favorites-menu-badges:${currentUserId}:${Date.now()}`)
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

  const sourcePets = fetchedPets.length > 0 ? fetchedPets : pets;
  const favoritePets = sourcePets.filter((pet) =>
    cleanFavoriteIds.includes(String(pet.id))
  );

  const filteredPets = favoritePets.filter((pet) => {
    const search = searchText.trim().toLowerCase();
    if (!search) return true;

    return (
      pet.name.toLowerCase().includes(search) ||
      pet.breed.toLowerCase().includes(search) ||
      pet.category.toLowerCase().includes(search)
    );
  });

  // MENU ANIMATION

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

  const closeMenu = () => {
    Animated.timing(menuSlide, {
      toValue: 270,
      duration: 250,
      easing: Easing.in(Easing.ease),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setIsMenuVisible(false);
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

  // MENU NAVIGATION

  const handleMenuNavigation = (item: string) => {
    closeMenu();

    if (item === 'Favorites') {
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
                router.replace('/login' as never);
              } catch (err: any) {
                Alert.alert(
                  'Log Out Failed',
                  err?.message || 'Could not log out. Please try again.'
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

    Alert.alert(
      item,
      'This section is not available yet.'
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      <ScrollView
        stickyHeaderIndices={[0]}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 100 + insets.bottom },
        ]}
      >
        {/* HEADER */}
        <View
          style={[
            styles.stickyHeader,
            { paddingTop: insets.top },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerTop}>
              <Text style={styles.headerTitle}>Favorites</Text>

              <TouchableOpacity
                style={styles.menuButton}
                onPress={openMenu}
              >
                <Ionicons name="menu" size={27} color="#271209" />
              </TouchableOpacity>
            </View>

            <View style={styles.searchContainer}>
              <TextInput
                style={styles.searchInput}
                placeholder="Search favorites..."
                placeholderTextColor="#999999"
                value={searchText}
                onChangeText={setSearchText}
              />

              <TouchableOpacity style={styles.searchButton}>
                <Ionicons name="search" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* FAVORITE PETS */}
        {loadingPets ? (
          <View style={styles.messageContainer}>
            <ActivityIndicator size="small" color="#FF9F4B" />
            <Text style={styles.messageText}>
              Loading your favorites...
            </Text>
          </View>
        ) : (
          <View style={styles.petGrid}>
            {filteredPets.map((pet) => (
              <PetFlipCard
                key={String(pet.id)}
                pet={pet}
                onToggleFavorite={(id) => toggleFavorite(id)}
              />
            ))}

            {/* SAVE MORE PETS CARD */}
            {searchText.trim() === '' && (
              <TouchableOpacity
                style={styles.saveMoreCard}
                activeOpacity={0.85}
                onPress={() => router.push('/home' as never)}
              >
                <View style={styles.saveMoreHeart}>
                  <Ionicons
                    name="heart"
                    size={35}
                    color="#FF5A5F"
                  />
                </View>

                <Text style={styles.saveMoreTitle}>
                  Save more pets!
                </Text>

                <Text style={styles.saveMoreDescription}>
                  Tap the heart icon on any pet you like to keep them here.
                </Text>
              </TouchableOpacity>
            )}

            {filteredPets.length === 0 && searchText.trim() !== '' && (
              <View style={styles.noResults}>
                <Ionicons
                  name="search-outline"
                  size={40}
                  color="#FF9F4B"
                />
                <Text style={styles.noResultsTitle}>
                  No favorites found
                </Text>
                <Text style={styles.noResultsText}>
                  Try searching for another pet.
                </Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* SIDE MENU */}
      {isMenuVisible && (
        <View style={styles.menuOverlay}>
          <TouchableOpacity
            style={styles.menuBackdrop}
            activeOpacity={1}
            onPress={closeMenu}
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
            {/* HAMBURGER ICON - TOP LEFT */}
            <View style={styles.menuHeader}>
              <TouchableOpacity
                style={styles.menuCloseButton}
                onPress={toggleMenu}
              >
                <Ionicons
                  name="menu"
                  size={27}
                  color="#271209"
                />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.menuContent}
              contentContainerStyle={styles.menuScrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* MAIN MENU */}
              <Text style={styles.menuSectionTitle}>
                Main Menu
              </Text>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Home')}
              >
                <Ionicons
                  name="home-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>Home</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Favorites')}
              >
                <Ionicons
                  name="heart-outline"
                  size={18}
                  color="#FF9F4B"
                />
                <Text style={styles.activeMenuText}>Favorites</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Messages')}
              >
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>Messages</Text>
                {unseenMessageCount > 0 && (
                  <View style={styles.menuBadge}>
                    <Text style={styles.menuBadgeText}>
                      {unseenMessageCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Notifications')}
              >
                <Ionicons
                  name="notifications-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>Notifications</Text>
                {notificationCount > 0 && (
                  <View style={styles.menuBadge}>
                    <Text style={styles.menuBadgeText}>
                      {notificationCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              <View style={styles.menuDivider} />

              {/* MY ACTIVITIES */}
              <Text style={styles.menuSectionTitle}>
                My Activities
              </Text>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('My Adoption Requests')}
              >
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>
                  My Adoption Requests
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('My Pet Listings')}
              >
                <Ionicons
                  name="paw-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>My Pet Listings</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Adoption Management')}
              >
                <Ionicons
                  name="clipboard-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>
                  Adoption Management
                </Text>
                {unreviewedAdoptionCount > 0 && (
                  <View style={styles.menuBadge}>
                    <Text style={styles.menuBadgeText}>
                      {unreviewedAdoptionCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              {isAdmin && (
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => handleMenuNavigation('Admin Panel')}
                >
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={18}
                    color="#555555"
                  />
                  <Text style={styles.menuText}>Admin Panel</Text>
                </TouchableOpacity>
              )}

              <View style={styles.menuDivider} />

              {/* ACCOUNT */}
              <Text style={styles.menuSectionTitle}>
                Account
              </Text>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('My Profile')}
              >
                <Ionicons
                  name="person-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>My Profile</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Settings')}
              >
                <Ionicons
                  name="settings-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>Settings</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Help & Support')}
              >
                <Ionicons
                  name="help-circle-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>
                  Help & Support
                </Text>
              </TouchableOpacity>

              <View style={styles.menuDivider} />

              {/* LOG OUT */}
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => handleMenuNavigation('Log Out')}
              >
                <Ionicons
                  name="log-out-outline"
                  size={18}
                  color="#E65B50"
                />
                <Text style={styles.logoutMenuText}>Log Out</Text>
              </TouchableOpacity>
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
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/home' as never)}
        >
          <Ionicons
            name="home-outline"
            size={24}
            color="#777777"
          />
          <Text style={styles.navText}>Home</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.navItem}>
          <Ionicons
            name="heart-outline"
            size={24}
            color="#FF9F4B"
          />
          <Text style={styles.activeNavText}>Favorites</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.addButton}
          onPress={() => router.push('/add-pet' as never)}
        >
          <Ionicons name="add" size={30} color="#FFFFFF" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/messages' as never)}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={24} color="#777777" />
          <Text style={styles.navText}>Messages</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/profile' as never)}
        >
          <Ionicons name="person-outline" size={24} color="#777777" />
          <Text style={styles.navText}>Profile</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// STYLES

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  scrollContent: {
    paddingHorizontal: 25,
    paddingTop: 0,
  },

  stickyHeader: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: -25,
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

  header: {
    backgroundColor: '#FFFFFF',
  },

  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 33,
    marginBottom: 12,
  },

  headerTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 21,
    color: '#FF9F4B',
  },

  menuButton: {
    padding: 5,
  },

  searchContainer: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 30,
    paddingLeft: 18,
    paddingRight: 5,
    marginHorizontal: 10,
  },

  searchInput: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
  },

  searchButton: {
    width: 43,
    height: 43,
    borderRadius: 25,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
  },

  petGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 18,
    paddingTop: 20,
  },

  // PET CARD

  petCardWrapper: {
    width: '48%',
    height: 310,
    position: 'relative',
  },

  petCardFace: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backfaceVisibility: 'hidden',
  },

  petCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    overflow: 'hidden',
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },

  petImage: {
    width: '100%',
    height: 145,
    backgroundColor: '#F5E9DB',
  },

  petImageStyle: {
    borderTopLeftRadius: 15,
    borderTopRightRadius: 15,
  },

  favoriteButton: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 32,
    height: 32,
    borderRadius: 20,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
  },

  petDetails: {
    flex: 1,
    padding: 10,
    justifyContent: 'space-between',
  },

  petName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
  },

  petBreed: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 9,
    color: '#777777',
    marginTop: 2,
  },

  petTags: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 9,
    marginBottom: 10,
  },

  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#93CC65',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 10,
  },

  tagText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 8,
    color: '#FFFFFF',
  },

  viewProfileButton: {
    backgroundColor: '#FF9F4B',
    paddingVertical: 8,
    borderRadius: 20,
    alignItems: 'center',
  },

  viewProfileText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#FFFFFF',
  },

  fastFactsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 7,
  },

  fastFactsText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 9,
    color: '#56A5FB',
  },

  // FAST FACTS BACK

  backFace: {
    borderRadius: 15,
    overflow: 'hidden',
  },

  fastFactsCard: {
    flex: 1,
    backgroundColor: '#93CC65',
    borderRadius: 15,
    paddingHorizontal: 10,
    paddingTop: 20,
    paddingBottom: 10,
    justifyContent: 'flex-start',
  },

  fastFactsTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 17,
    color: '#FFFFFF',
    marginBottom: 26,
  },

  factsDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.45)',
    width: '100%',
  },

  factRow: {
    minHeight: 41,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
  },

  factLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },

  factName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 10,
    color: '#FFFFFF',
    flexShrink: 1,
  },

  factValue: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 9,
    color: '#FFFFFF',
    textAlign: 'right',
    flexShrink: 1,
    maxWidth: '45%',
  },

  backFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 'auto',
  },

  petCardButton: {
    backgroundColor: '#FF9F4B',
    paddingVertical: 8,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },

  petCardButtonText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#FFFFFF',
  },

  // SAVE MORE PETS

  saveMoreCard: {
    width: '48%',
    height: 310,
    backgroundColor: '#FFF0D9',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#F5DFC0',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },

  saveMoreHeart: {
    width: 55,
    height: 55,
    borderRadius: 30,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },

  saveMoreTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 13,
    color: '#271209',
    textAlign: 'center',
  },

  saveMoreDescription: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 9,
    lineHeight: 13,
    color: '#777777',
    textAlign: 'center',
    marginTop: 3,
  },

  // SEARCH MESSAGES

  messageContainer: {
    paddingVertical: 60,
    alignItems: 'center',
    gap: 8,
  },

  messageText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
  },

  noResults: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 30,
  },

  noResultsTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
    marginTop: 10,
  },

  noResultsText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
    marginTop: 5,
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
    fontSize: 11,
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