import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Easing,
  Image,
  ImageBackground,
  Platform,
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
import { supabase } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

export type Pet = {
  id: number | string;
  name: string;
  breed: string;
  gender: string;
  age: string;
  weight?: string;
  description?: string;
  category: 'Dogs' | 'Cats' | 'Others' | string;
  status?: string;
  location?: string;
  imageUrl?: string;
  shelter?: string;
  goodWith?: string;
  houseTrained?: string;
  personality?: string;
};

type HomeScreenProps = {
  pets?: Pet[];
  onLogout?: () => Promise<void> | void;
};

const CATEGORIES = ['All', 'Dogs', 'Cats', 'Others'] as const;

const MENU_ROUTES: Record<string, string> = {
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

const SEARCH_STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'that',
  'which',
  'who',
  'whom',
  'whose',
  'with',
  'for',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'they',
  'their',
  'them',
  'theyre',
  'it',
  'its',
  'pet',
  'pets',
  'looking',
  'find',
  'want',
  'need',
]);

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

const isAdoptedPet = (status?: string | null): boolean =>
  String(status ?? '')
    .trim()
    .toLowerCase() === 'adopted';

const formatPetCount = (count: number): string => {
  if (count === 0) return 'No pets';
  return `${count} ${count === 1 ? 'pet' : 'pets'}`;
};

const toFactString = (value: unknown): string | undefined => {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (Array.isArray(value)) {
    const joined = value.filter(Boolean).map(String).join(', ').trim();
    return joined || undefined;
  }
  if (typeof value === 'object') {
    return undefined;
  }
  const str = String(value).replace(/\s+/g, ' ').trim();
  return str || undefined;
};

const toUniformTitleCase = (value: string): string => {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === '--') return cleaned;

  return cleaned
    .toLowerCase()
    .replace(/(^|[\s\-/,(])([a-z])/g, (_, sep: string, char: string) => {
      return `${sep}${char.toUpperCase()}`;
    });
};

const displayUniformText = (value: unknown, fallback = '--'): string => {
  const normalized = toFactString(value);
  if (!normalized || normalized.toLowerCase() === 'not specified') {
    return fallback;
  }
  return toUniformTitleCase(normalized);
};

const formatUniformAge = (value: unknown): string => {
  const normalized = toFactString(value);
  if (!normalized || normalized.toLowerCase() === 'not specified') {
    return '--';
  }
  return toUniformTitleCase(normalized);
};

const resolveGoodWith = (row: any): string | undefined => {
  const direct = toFactString(
    row.good_with ?? row.goodWith ?? row.compatible_with ?? row.compatibleWith
  );
  if (direct) return direct;

  const parts: string[] = [];
  if (row.good_with_kids === true || row.goodWithKids === true) {
    parts.push('Kids');
  }
  if (row.good_with_dogs === true || row.goodWithDogs === true) {
    parts.push('Dogs');
  }
  if (row.good_with_cats === true || row.goodWithCats === true) {
    parts.push('Cats');
  }
  if (row.good_with_pets === true || row.goodWithPets === true) {
    parts.push('Other Pets');
  }

  return parts.length > 0 ? parts.join(', ') : undefined;
};

const mapSupabasePet = (row: any): Pet => {
  const rawCategory = String(row?.category ?? '').trim();
  const rawSpecies = String(row?.species ?? '').trim().toLowerCase();

  let category: string = rawCategory ? toUniformTitleCase(rawCategory) : '';
  if (!category) {
    if (rawSpecies === 'cat' || rawSpecies === 'cats') {
      category = 'Cats';
    } else if (rawSpecies === 'dog' || rawSpecies === 'dogs') {
      category = 'Dogs';
    } else {
      category = 'Others';
    }
  }

  const rawHouseTrained =
    row.house_trained ??
    row.houseTrained ??
    row.is_house_trained ??
    row.isHouseTrained ??
    row.potty_trained ??
    row.pottyTrained;

  return {
    id: row.id,
    name: displayUniformText(row.name, 'Unnamed Pet'),
    breed: displayUniformText(row.breed, 'Not Specified'),
    gender: displayUniformText(row.gender, 'Not Specified'),
    age: formatUniformAge(row.age),
    weight: toFactString(row.weight),
    description: toFactString(row.description ?? row.about ?? row.bio),
    category,
    status: toFactString(row.status) ?? 'Available',
    location: toFactString(row.location ?? row.city ?? row.address),
    imageUrl: toFactString(row.image_url ?? row.imageUrl),
    shelter: displayUniformText(
      row.shelter ?? row.shelter_name ?? row.shelter_type ?? row.shelterType
    ),
    goodWith: displayUniformText(resolveGoodWith(row)),
    houseTrained: displayUniformText(rawHouseTrained),
    personality: displayUniformText(row.personality ?? row.temperament),
  };
};

const stripPlaceholderValue = (value?: string): string => {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed === '--' || trimmed.toLowerCase() === 'not specified') {
    return '';
  }
  return trimmed;
};

const normalizeToken = (token: string): string => {
  const clean = token.replace(/[^a-z0-9]/g, '');
  if (!clean) return '';
  if (clean === 'cats' || clean === 'felines' || clean === 'feline') {
    return 'cat';
  }
  if (clean === 'dogs' || clean === 'canines' || clean === 'canine') {
    return 'dog';
  }
  if (clean === 'children' || clean === 'child' || clean === 'kid') {
    return 'kids';
  }
  if (clean === 'puppies') return 'puppy';
  if (clean === 'kittens') return 'kitten';
  return clean;
};

const tokenizeNormalized = (text: string): Set<string> => {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .map(normalizeToken)
      .filter(Boolean)
  );
};

const matchesPetSearch = (pet: Pet, rawQuery: string): boolean => {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) return true;

  let workingQuery = trimmed.replace(/['’]/g, '');

  const categoryLower = stripPlaceholderValue(pet.category).toLowerCase();
  const isDog = categoryLower === 'dogs' || categoryLower === 'dog';
  const isCat = categoryLower === 'cats' || categoryLower === 'cat';

  const goodWithClean = stripPlaceholderValue(pet.goodWith).toLowerCase();
  const goodWithMatch = workingQuery.match(
    /\bgood\s+with\s+(kids?|children|dogs?|cats?|other\s+pets?|pets?)\b/
  );
  if (goodWithMatch) {
    const target = normalizeToken(goodWithMatch[1]);
    const goodWithTokens = tokenizeNormalized(goodWithClean);
    if (!goodWithTokens.has(target)) {
      return false;
    }
    workingQuery = workingQuery.replace(goodWithMatch[0], ' ');
  }

  const houseTrainedClean = stripPlaceholderValue(pet.houseTrained).toLowerCase();
  const isHouseTrained =
    houseTrainedClean === 'yes' ||
    houseTrainedClean === 'true' ||
    houseTrainedClean === 'house-trained' ||
    houseTrainedClean === 'house trained' ||
    houseTrainedClean === 'potty trained';
  const isNotHouseTrained =
    houseTrainedClean === 'no' ||
    houseTrainedClean === 'false' ||
    houseTrainedClean === 'not house-trained' ||
    houseTrainedClean === 'not house trained' ||
    houseTrainedClean === 'not potty trained';

  const wantsNotHouseTrained =
    /\b(not|no|un)\s*(house|potty)[\s-]*trained\b/.test(workingQuery);
  const wantsHouseTrained =
    !wantsNotHouseTrained &&
    /\b(house|potty)[\s-]*trained\b/.test(workingQuery);

  if (wantsNotHouseTrained) {
    if (!isNotHouseTrained) return false;
    workingQuery = workingQuery.replace(
      /\b(not|no|un)\s*(house|potty)[\s-]*trained\b/g,
      ' '
    );
  } else if (wantsHouseTrained) {
    if (!isHouseTrained) return false;
    workingQuery = workingQuery.replace(
      /\b(house|potty)[\s-]*trained\b/g,
      ' '
    );
  }

  const wantsDog = /\b(dogs?|pupp(?:y|ies)|canines?)\b/.test(workingQuery);
  const wantsCat = /\b(cats?|kittens?|felines?)\b/.test(workingQuery);

  if (wantsDog && !isDog) return false;
  if (wantsCat && !isCat) return false;

  workingQuery = workingQuery
    .replace(/\b(dogs?|pupp(?:y|ies)|canines?)\b/g, ' ')
    .replace(/\b(cats?|kittens?|felines?)\b/g, ' ');

  const categoryAliases = isCat
    ? 'cat cats feline kitten'
    : isDog
      ? 'dog dogs canine puppy'
      : `${categoryLower} other others`;

  const houseTrainedAliases = isHouseTrained
    ? 'house trained housetrained potty trained yes'
    : isNotHouseTrained
      ? 'not house trained not housetrained no'
      : '';

  const fieldParts = [
    stripPlaceholderValue(pet.name),
    stripPlaceholderValue(pet.breed),
    categoryLower,
    categoryAliases,
    stripPlaceholderValue(pet.gender),
    stripPlaceholderValue(pet.age),
    stripPlaceholderValue(pet.weight),
    stripPlaceholderValue(pet.location),
    stripPlaceholderValue(pet.shelter),
    houseTrainedAliases,
    stripPlaceholderValue(pet.personality),
    stripPlaceholderValue(pet.status),
  ].filter(Boolean);

  const searchablePhrase = fieldParts.join(' ').toLowerCase();
  const searchableTokens = tokenizeNormalized(searchablePhrase);

  const meaningfulTokens = workingQuery
    .split(/[^a-z0-9]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0 && !SEARCH_STOP_WORDS.has(word))
    .map(normalizeToken)
    .filter(Boolean);

  if (meaningfulTokens.length === 0) {
    return true;
  }

  return meaningfulTokens.every((token) => {
    if (searchableTokens.has(token)) {
      return true;
    }

    if (token.length >= 2) {
      for (const candidate of searchableTokens) {
        if (candidate.startsWith(token)) {
          return true;
        }
      }
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}`).test(searchablePhrase)) {
        return true;
      }
    }

    return false;
  });
};

type PetFlipCardProps = {
  pet: Pet;
  isFavorite: boolean;
  onToggleFavorite: (id: number | string) => void;
};

function PetFlipCard({
  pet,
  isFavorite,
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

  const uniformName = displayUniformText(pet.name, 'Unnamed Pet');
  const uniformBreed = displayUniformText(pet.breed, 'Not Specified');
  const uniformGender = displayUniformText(pet.gender, 'Not Specified');
  const uniformAge = formatUniformAge(pet.age);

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
              onPress={() => onToggleFavorite(pet.id)}
            >
              <Ionicons
                name="heart"
                size={22}
                color={isFavorite ? '#FF5A5F' : '#FFFFFF'}
              />
            </TouchableOpacity>
          </ImageBackground>

          <View style={styles.petDetails}>
            <Text style={styles.petName} numberOfLines={1}>
              {uniformName}
            </Text>

            <Text style={styles.petBreed} numberOfLines={1}>
              {uniformBreed}
            </Text>

            <View style={styles.petTags}>
              <View style={styles.tag}>
                <Ionicons
                  name={uniformGender === 'Male' ? 'male' : 'female'}
                  size={12}
                  color="#FFFFFF"
                />
                <Text style={styles.tagText}>{uniformGender}</Text>
              </View>

              <View style={styles.tag}>
                <Ionicons name="paw" size={12} color="#FFFFFF" />
                <Text style={styles.tagText}>{uniformAge}</Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.viewProfileButton}
              onPress={() =>
                router.push({
                  pathname: '/pet-profile',
                  params: { petId: String(pet.id) },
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

      {/* BACK SIDE - FAST FACTS */}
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
            About {uniformName}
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
              {displayUniformText(pet.shelter)}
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
              {displayUniformText(pet.goodWith)}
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
              {displayUniformText(pet.houseTrained)}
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
              {displayUniformText(pet.personality)}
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

export default function HomeScreen({ pets, onLogout }: HomeScreenProps) {
  const insets = useSafeAreaInsets();
  const { isAdmin, profile, firebaseUser } = useAuth();

  const currentUserId = String(
    profile?.id || firebaseUser?.uid || ''
  ).trim();

  const [fetchedPets, setFetchedPets] = useState<Pet[]>(
    (pets ?? []).filter((p) => !isAdoptedPet(p.status))
  );
  const [loadingPets, setLoadingPets] = useState<boolean>(!pets);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchText, setSearchText] = useState('');
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);
  const hasLoadedOnceRef = useRef(false);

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

  const fetchPetsFromSupabase = useCallback(async () => {
    if (pets) {
      const activePets = pets.filter((p) => !isAdoptedPet(p.status));
      setFetchedPets(activePets);
      setLoadingPets(false);
      hasLoadedOnceRef.current = true;
      return;
    }

    if (!hasLoadedOnceRef.current) {
      setLoadingPets(true);
    }

    try {
      const { data, error } = await supabase
        .from('pets')
        .select('*')
        .neq('status', 'Adopted');

      if (error) {
        console.error('Failed to fetch pets from Supabase:', error);
        if (!hasLoadedOnceRef.current) {
          setFetchedPets([]);
        }
        return;
      }

      const mapped = (data ?? [])
        .map(mapSupabasePet)
        .filter((p) => !isAdoptedPet(p.status));
      setFetchedPets(mapped);
      hasLoadedOnceRef.current = true;
    } catch (err) {
      console.error('Unexpected error fetching pets:', err);
      if (!hasLoadedOnceRef.current) {
        setFetchedPets([]);
      }
    } finally {
      setLoadingPets(false);
    }
  }, [pets]);

  useFocusEffect(
    useCallback(() => {
      void fetchPetsFromSupabase();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();

      if (Platform.OS !== 'android') return;

      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        () => {
          BackHandler.exitApp();
          return true;
        }
      );

      return () => subscription.remove();
    }, [
      fetchPetsFromSupabase,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!currentUserId) return;

    const channel = supabase
      .channel(`home-menu-badges:${currentUserId}:${Date.now()}`)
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

  useEffect(() => {
    if (pets) return;

    const channel = supabase
      .channel(`home_pets_realtime:${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'pets',
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deletedId = String((payload.old as any)?.id ?? '');
            if (deletedId) {
              setFetchedPets((prev) =>
                prev.filter((item) => String(item.id) !== deletedId)
              );
            }
            return;
          }

          if (payload.eventType === 'UPDATE') {
            const updatedRow: any = payload.new;
            const updatedId = String(updatedRow?.id ?? '');
            if (!updatedId) return;

            if (isAdoptedPet(updatedRow?.status)) {
              setFetchedPets((prev) =>
                prev.filter((item) => String(item.id) !== updatedId)
              );
              return;
            }

            const mappedUpdated = mapSupabasePet(updatedRow);
            setFetchedPets((prev) => {
              const exists = prev.some((item) => String(item.id) === updatedId);
              if (exists) {
                return prev.map((item) =>
                  String(item.id) === updatedId ? mappedUpdated : item
                );
              }
              return [mappedUpdated, ...prev];
            });
            return;
          }

          if (payload.eventType === 'INSERT') {
            const insertedRow: any = payload.new;
            if (!insertedRow || isAdoptedPet(insertedRow?.status)) return;
            const mappedInserted = mapSupabasePet(insertedRow);
            setFetchedPets((prev) => {
              if (
                prev.some(
                  (item) => String(item.id) === String(mappedInserted.id)
                )
              ) {
                return prev;
              }
              return [mappedInserted, ...prev];
            });
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [pets]);

  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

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

  const navigateFromMenu = (destination: string) => {
    if (destination === 'Home') {
      closeMenu();
      return;
    }

    const route = MENU_ROUTES[destination];
    if (route) {
      closeMenu(() => {
        router.push(route as never);
      });
      return;
    }

    closeMenu(() => {
      Alert.alert(
        destination,
        'This section is not available yet. We will connect it when its screen is ready.'
      );
    });
  };

  const confirmLogout = () => {
    closeMenu(() => {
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
                const keys = await AsyncStorage.getAllKeys();
                const msgKeys = keys.filter(
                  (k) =>
                    k.toLowerCase().includes('message') ||
                    k.toLowerCase().includes('chat') ||
                    k.toLowerCase().includes('conversation')
                );
                if (msgKeys.length > 0) {
                  await AsyncStorage.multiRemove(msgKeys);
                }
                hasLoadedOnceRef.current = false;
                setFetchedPets([]);
                setSearchText('');
                setSelectedCategory('All');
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
    });
  };

  const favoritesContext = useFavorites();

  const filteredPets = fetchedPets.filter((pet) => {
    if (isAdoptedPet(pet.status)) {
      return false;
    }

    const normalizedPetCategory = (pet.category ?? '').trim().toLowerCase();
    const matchesCategory =
      selectedCategory === 'All' ||
      (selectedCategory === 'Others'
        ? normalizedPetCategory !== 'dogs' &&
          normalizedPetCategory !== 'cats' &&
          normalizedPetCategory !== 'dog' &&
          normalizedPetCategory !== 'cat'
        : pet.category === selectedCategory);

    if (!matchesCategory) {
      return false;
    }

    return matchesPetSearch(pet, searchText);
  });

  const petCountLabel = formatPetCount(filteredPets.length);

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
        {/* STICKY HEADER */}
        <View
          style={[
            styles.stickyHeader,
            { paddingTop: insets.top },
          ]}
        >
          <View style={styles.stickyHeaderContent}>
            <View style={styles.header}>
              <View style={styles.headerTop}>
                <View style={styles.logoContainer}>
                  <Image
                    source={require('../../assets/images/pawlink-logo.png')}
                    style={styles.logo}
                    resizeMode="contain"
                  />

                  <Text style={styles.logoText}>PawLink</Text>
                </View>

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
                  placeholder="Search for pets..."
                  placeholderTextColor="#999999"
                  value={searchText}
                  onChangeText={setSearchText}
                  returnKeyType="search"
                />

                {searchText.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearSearchButton}
                    onPress={() => setSearchText('')}
                    accessibilityLabel="Clear search"
                  >
                    <Ionicons name="close-circle" size={18} color="#999999" />
                  </TouchableOpacity>
                )}

                <TouchableOpacity style={styles.searchButton}>
                  <Ionicons name="search" size={22} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </View>

            {/* CATEGORY FILTERS */}
            <View style={styles.categoryRow}>
              {CATEGORIES.map((category) => (
                <TouchableOpacity
                  key={category}
                  style={[
                    styles.categoryButton,
                    selectedCategory === category &&
                      styles.selectedCategoryButton,
                  ]}
                  onPress={() => setSelectedCategory(category)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.categoryText,
                      selectedCategory === category &&
                        styles.selectedCategoryText,
                    ]}
                    numberOfLines={1}
                  >
                    {category}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>

        {/* SECTION TITLE */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Available Pets</Text>
          <Text style={styles.petCount}>{petCountLabel}</Text>
        </View>

        {/* PET GRID */}
        {loadingPets ? (
          <View style={styles.noResults}>
            <ActivityIndicator size="large" color="#FF9F4B" />
            <Text style={styles.noResultsText}>Loading pets...</Text>
          </View>
        ) : filteredPets.length > 0 ? (
          <View style={styles.petGrid}>
            {filteredPets.map((pet) => {
              const favCtx = favoritesContext as {
                isFavorite?: (id: number | string) => boolean;
                favoriteIds?: Array<number | string>;
                toggleFavorite: (id: number | string) => void;
              };
              const isPetFavorite = favCtx.isFavorite
                ? favCtx.isFavorite(pet.id)
                : Array.isArray(favCtx.favoriteIds)
                  ? favCtx.favoriteIds.includes(pet.id)
                  : false;

              return (
                <PetFlipCard
                  key={pet.id}
                  pet={pet}
                  isFavorite={isPetFavorite}
                  onToggleFavorite={favCtx.toggleFavorite}
                />
              );
            })}
          </View>
        ) : (
          <View style={styles.noResults}>
            <Ionicons name="paw-outline" size={45} color="#FF9F4B" />
            <Text style={styles.noResultsTitle}>No pets found</Text>
            <Text style={styles.noResultsText}>
              Try searching for another pet.
            </Text>
          </View>
        )}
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
              <Text style={styles.menuSectionTitle}>Main Menu</Text>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('Home')}
              >
                <Ionicons name="home-outline" size={18} color="#FF9F4B" />
                <Text style={styles.activeMenuText}>Home</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('Favorites')}
              >
                <Ionicons name="heart-outline" size={18} color="#555555" />
                <Text style={styles.menuText}>Favorites</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('Messages')}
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
                onPress={() => navigateFromMenu('Notifications')}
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

              <Text style={styles.menuSectionTitle}>My Activities</Text>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('My Adoption Requests')}
              >
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>My Adoption Requests</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('My Pet Listings')}
              >
                <Ionicons name="paw-outline" size={18} color="#555555" />
                <Text style={styles.menuText}>My Pet Listings</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('Adoption Management')}
              >
                <Ionicons
                  name="people-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>Adoption Management</Text>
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
                  onPress={() => navigateFromMenu('Admin Panel')}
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

              <Text style={styles.menuSectionTitle}>Account</Text>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('My Profile')}
              >
                <Ionicons name="person-outline" size={18} color="#555555" />
                <Text style={styles.menuText}>My Profile</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => navigateFromMenu('Settings')}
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
                onPress={() => navigateFromMenu('Help & Support')}
              >
                <Ionicons
                  name="help-circle-outline"
                  size={18}
                  color="#555555"
                />
                <Text style={styles.menuText}>Help & Support</Text>
              </TouchableOpacity>

              <View style={styles.menuDivider} />

              <TouchableOpacity
                style={styles.menuItem}
                onPress={confirmLogout}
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
        <TouchableOpacity style={styles.navItem}>
          <Ionicons name="home-outline" size={24} color="#FF9F4B" />
          <Text style={styles.activeNavText}>Home</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/favorites' as never)}
        >
          <Ionicons name="heart-outline" size={24} color="#777777" />
          <Text style={styles.navText}>Favorites</Text>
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
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    elevation: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    zIndex: 10,
  },

  stickyHeaderContent: {
    backgroundColor: '#FFFFFF',
  },

  header: {
    marginBottom: 22,
    backgroundColor: '#FFFFFF',
  },

  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: -10,
    marginTop: 2,
  },

  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },

  logo: {
    width: 100,
    height: 100,
    marginLeft: -30,
  },

  logoText: {
    fontFamily: 'GochiHand_400Regular',
    fontSize: 35,
    color: '#FF9F4B',
    marginLeft: -20,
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
  },

  searchInput: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
  },

  clearSearchButton: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },

  searchButton: {
    width: 40,
    height: 40,
    borderRadius: 25,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
  },

  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 24,
    backgroundColor: '#FFFFFF',
  },

  categoryButton: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 25,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center',
  },

  selectedCategoryButton: {
    backgroundColor: '#93CC65',
  },

  categoryText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
    color: '#777777',
  },

  selectedCategoryText: {
    color: '#FFFFFF',
  },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 25,
    marginBottom: 15,
  },

  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 17,
    color: '#271209',
  },

  petCount: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#999999',
  },

  petGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 18,
  },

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

  noResults: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },

  noResultsTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
    marginTop: 12,
  },

  noResultsText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
    marginTop: 5,
  },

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
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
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