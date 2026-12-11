import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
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
import { logoutUser } from '../services/authService';
import { auth } from '../services/firebaseConfig';
import { supabase, uploadImageToSupabase } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

type AgeUnit = 'year' | 'month';

const NOT_SPECIFIED = 'Not specified';

const SHELTER_OPTIONS = [
  'Private Owner',
  'Animal Shelter',
  'Rescue Group',
  'Foster Home',
];

const HOUSE_TRAINED_OPTIONS = ['Yes', 'No', 'In Progress'];

const GOOD_WITH_OPTIONS = ['Dogs', 'Cats', 'Children'];

const DOG_BREEDS = [
  'Aspin',
  'Affenpinscher',
  'Afghan Hound',
  'Airedale Terrier',
  'Akita',
  'Alaskan Malamute',
  'American Bulldog',
  'American Cocker Spaniel',
  'American Pit Bull Terrier',
  'American Staffordshire Terrier',
  'Australian Cattle Dog',
  'Australian Shepherd',
  'Basset Hound',
  'Beagle',
  'Belgian Malinois',
  'Bernese Mountain Dog',
  'Bichon Frise',
  'Bloodhound',
  'Border Collie',
  'Boston Terrier',
  'Boxer',
  'Brittany',
  'Bullmastiff',
  'Cairn Terrier',
  'Cavalier King Charles Spaniel',
  'Chihuahua',
  'Chinese Crested',
  'Chow Chow',
  'Cocker Spaniel',
  'Collie',
  'Corgi',
  'Dachshund',
  'Dalmatian',
  'Doberman Pinscher',
  'English Bulldog',
  'English Cocker Spaniel',
  'English Setter',
  'English Springer Spaniel',
  'French Bulldog',
  'German Shepherd',
  'German Shorthaired Pointer',
  'Golden Retriever',
  'Goldendoodle',
  'Great Dane',
  'Great Pyrenees',
  'Greyhound',
  'Havanese',
  'Irish Setter',
  'Irish Terrier',
  'Italian Greyhound',
  'Jack Russell Terrier',
  'Japanese Chin',
  'Keeshond',
  'Labradoodle',
  'Labrador Retriever',
  'Lhasa Apso',
  'Maltese',
  'Maltipoo',
  'Miniature Pinscher',
  'Miniature Poodle',
  'Miniature Schnauzer',
  'Mixed Breed',
  'Newfoundland',
  'Norfolk Terrier',
  'Norwich Terrier',
  'Papillon',
  'Pekingese',
  'Pembroke Welsh Corgi',
  'Pomeranian',
  'Poodle',
  'Portuguese Water Dog',
  'Pug',
  'Rat Terrier',
  'Rhodesian Ridgeback',
  'Rottweiler',
  'Saint Bernard',
  'Samoyed',
  'Schnauzer',
  'Scottish Terrier',
  'Shar Pei',
  'Shetland Sheepdog',
  'Shiba Inu',
  'Shih Tzu',
  'Siberian Husky',
  'Silky Terrier',
  'Staffordshire Bull Terrier',
  'Standard Poodle',
  'Toy Poodle',
  'Vizsla',
  'Weimaraner',
  'West Highland White Terrier',
  'Whippet',
  'Yorkshire Terrier',
];

const CAT_BREEDS = [
  'Puspin',
  'Abyssinian',
  'American Bobtail',
  'American Curl',
  'American Shorthair',
  'American Wirehair',
  'Balinese',
  'Bengal',
  'Birman',
  'Bombay',
  'British Longhair',
  'British Shorthair',
  'Burmese',
  'Burmilla',
  'Chartreux',
  'Cornish Rex',
  'Devon Rex',
  'Domestic Longhair',
  'Domestic Mediumhair',
  'Domestic Shorthair',
  'Egyptian Mau',
  'Exotic Shorthair',
  'Havana Brown',
  'Himalayan',
  'Japanese Bobtail',
  'Korat',
  'LaPerm',
  'Maine Coon',
  'Manx',
  'Mixed Breed',
  'Munchkin',
  'Norwegian Forest Cat',
  'Ocicat',
  'Oriental Shorthair',
  'Persian',
  'Ragdoll',
  'Russian Blue',
  'Savannah',
  'Scottish Fold',
  'Selkirk Rex',
  'Siamese',
  'Siberian',
  'Singapura',
  'Somali',
  'Sphynx',
  'Tonkinese',
  'Turkish Angora',
  'Turkish Van',
];

const OTHER_PET_BREEDS = [
  'Holland Lop',
  'Mini Lop',
  'Lionhead',
  'Flemish Giant',
  'Rex Rabbit',
  'Netherland Dwarf',
  'Syrian Hamster',
  'Dwarf Hamster',
  'Winter White Hamster',
  'Roborovski Hamster',
  'Guinea Pig',
  'American Guinea Pig',
  'Abyssinian Guinea Pig',
  'Peruvian Guinea Pig',
  'Chinchilla',
  'Ferret',
  'Budgerigar',
  'Cockatiel',
  'Lovebird',
  'Conure',
  'African Grey Parrot',
  'Canary',
  'Finch',
  'Red-Eared Slider',
  'Sulcata Tortoise',
  'Russian Tortoise',
  'Bearded Dragon',
  'Leopard Gecko',
  'Mixed Breed',
];

const ALL_KNOWN_BREEDS = Array.from(
  new Set([...DOG_BREEDS, ...CAT_BREEDS, ...OTHER_PET_BREEDS])
);

const KNOWN_BREED_LOOKUP = new Map(
  ALL_KNOWN_BREEDS.map((b) => [b.toLowerCase(), b])
);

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

const PRESET_SPECIES = ['Dog', 'Cat'];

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

const sanitizeLettersOnly = (value: string): string =>
  value.replace(/[^A-Za-z\s]/g, '');

const isValidPetName = (value: string): boolean => {
  const trimmed = value.trim();
  return trimmed.length > 0 && /^[A-Za-z]+(?:\s+[A-Za-z]+)*$/.test(trimmed);
};

const normalizeBreedInput = (rawBreed?: string | null): string | null => {
  const cleaned = (rawBreed ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return NOT_SPECIFIED;
  }

  const lower = cleaned.toLowerCase();
  if (lower === 'not specified' || lower === 'n/a' || lower === 'none') {
    return NOT_SPECIFIED;
  }

  const matched = KNOWN_BREED_LOOKUP.get(lower);
  return matched ?? null;
};

const formatCommaListTitleCase = (value?: string | null): string => {
  if (!value) return '';
  return value
    .split(',')
    .map((item) => toTitleCase(item))
    .filter(Boolean)
    .join(', ');
};

const normalizeHouseTrainedValue = (value: unknown): string => {
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().toLowerCase();
    if (!cleaned) return NOT_SPECIFIED;
    if (
      cleaned === 'yes' ||
      cleaned === 'true' ||
      cleaned === 'house-trained' ||
      cleaned === 'house trained'
    ) {
      return 'Yes';
    }
    if (
      cleaned === 'in progress' ||
      cleaned === 'in-progress' ||
      cleaned === 'inprogress' ||
      cleaned === 'training'
    ) {
      return 'In Progress';
    }
    if (
      cleaned === 'no' ||
      cleaned === 'false' ||
      cleaned === 'not house-trained' ||
      cleaned === 'not house trained'
    ) {
      return 'No';
    }
    return toTitleCase(value.trim());
  }
  return NOT_SPECIFIED;
};

const mapDetectedSpecies = (
  rawSpecies: unknown
): {
  pickerSpecies: 'Dog' | 'Cat' | 'Other' | null;
  customValue: string;
} => {
  if (typeof rawSpecies !== 'string') {
    return { pickerSpecies: null, customValue: '' };
  }

  const cleaned = toTitleCase(rawSpecies);
  if (!cleaned) {
    return { pickerSpecies: null, customValue: '' };
  }

  const lower = cleaned.toLowerCase();
  if (lower === 'dog' || lower === 'dogs' || lower === 'canine') {
    return { pickerSpecies: 'Dog', customValue: '' };
  }
  if (lower === 'cat' || lower === 'cats' || lower === 'feline') {
    return { pickerSpecies: 'Cat', customValue: '' };
  }
  if (lower === 'other' || lower === 'others') {
    return { pickerSpecies: 'Other', customValue: '' };
  }

  return { pickerSpecies: 'Other', customValue: cleaned };
};

const parseAgeInput = (rawValue?: string | null): { count: string; unit: AgeUnit } => {
  const trimmed = (rawValue || '').trim();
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

const formatAgeWithUnit = (value: string, unit: AgeUnit = 'year'): string => {
  const { count } = parseAgeInput(value);
  if (!count) return '';

  const numeric = Number(count);
  const isSingular = !Number.isNaN(numeric) && numeric === 1;

  if (unit === 'month') {
    return `${count} ${isSingular ? 'month' : 'months'} old`;
  }
  return `${count} ${isSingular ? 'year' : 'years'} old`;
};

const stripWeightUnit = (value: string) =>
  value
    .trim()
    .replace(/\s*(kilograms?|kgs?)$/i, '')
    .trim();

const formatWeightWithUnit = (value: string) => {
  const clean = stripWeightUnit(value);
  return clean ? `${clean} kg` : '';
};

const parseCommaItems = (raw: string): string[] =>
  raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export default function EditPetScreen() {
  const insets = useSafeAreaInsets();
  const { petId } = useLocalSearchParams<{ petId?: string }>();
  const resolvedPetId = Array.isArray(petId) ? petId[0] : petId;
  const { profile, firebaseUser, isAdmin } = useAuth();

  const currentUserId = String(
    profile?.id || firebaseUser?.uid || auth.currentUser?.uid || ''
  ).trim();

  const [loadingPet, setLoadingPet] = useState(true);
  const [petName, setPetName] = useState('');
  const [species, setSpecies] = useState('');
  const [customSpecies, setCustomSpecies] = useState('');
  const [breed, setBreed] = useState('');
  const [suggestedFromPhoto, setSuggestedFromPhoto] = useState(false);
  const [age, setAge] = useState('');
  const [ageUnit, setAgeUnit] = useState<AgeUnit>('year');
  const [showAgeUnitModal, setShowAgeUnitModal] = useState(false);
  const [gender, setGender] = useState('');
  const [weight, setWeight] = useState('');
  const [shelterType, setShelterType] = useState('Private Owner');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [imageUri, setImageUri] = useState('');
  const [photoVerified, setPhotoVerified] = useState(false);
  const [verifyingPhoto, setVerifyingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  // FAST FACTS
  const [goodWith, setGoodWith] = useState('');
  const [houseTrained, setHouseTrained] = useState('');
  const [personality, setPersonality] = useState('');

  const [showPicker, setShowPicker] = useState(false);
  const [pickerTitle, setPickerTitle] = useState('');
  const [pickerOptions, setPickerOptions] = useState<string[]>([]);
  const [pickerTarget, setPickerTarget] = useState<
    'species' | 'gender' | 'shelter' | 'houseTrained' | null
  >(null);

  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const isBusy = loadingPet || submitting || verifyingPhoto;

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

  useFocusEffect(
    useCallback(() => {
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!currentUserId) return;

    const channelName = `edit_pet_realtime:${currentUserId}:${Date.now()}`;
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
          if (!row || String(row.owner_id ?? '').trim() === currentUserId) {
            void fetchUnreviewedAdoptionCount();
          }
        }
      );

    channel.subscribe();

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
    let active = true;

    const loadExistingPet = async () => {
      if (!resolvedPetId) {
        if (active) setLoadingPet(false);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('pets')
          .select('*')
          .eq('id', resolvedPetId)
          .single();

        if (!active) return;

        if (error || !data) {
          Alert.alert('Not Found', 'Could not load this pet listing.');
          router.back();
          return;
        }

        if (currentUserId && data.owner_id !== currentUserId && !isAdmin) {
          Alert.alert(
            'Access Denied',
            'You can only edit your own pet listings.'
          );
          router.back();
          return;
        }

        setPetName(sanitizeLettersOnly(data.name || ''));

        const rawSpecies = toTitleCase(data.species || '');
        if (PRESET_SPECIES.includes(rawSpecies)) {
          setSpecies(rawSpecies);
          setCustomSpecies('');
        } else if (rawSpecies) {
          setSpecies('Other');
          setCustomSpecies(rawSpecies);
        } else {
          setSpecies('');
          setCustomSpecies('');
        }

        const loadedBreed = (data.breed || '').trim();
        setBreed(
          !loadedBreed || loadedBreed.toLowerCase() === 'not specified'
            ? NOT_SPECIFIED
            : KNOWN_BREED_LOOKUP.get(loadedBreed.toLowerCase()) ||
                toTitleCase(loadedBreed)
        );

        const parsedAge = parseAgeInput(data.age);
        setAge(parsedAge.count);
        setAgeUnit(parsedAge.unit);

        setGender(toTitleCase(data.gender || ''));
        setWeight(stripWeightUnit(data.weight || ''));
        setShelterType(toTitleCase(data.shelter_type || '') || 'Private Owner');
        setLocation(toTitleCase(data.location || ''));
        setDescription(data.description || '');
        setGoodWith(
          data.good_with && data.good_with !== NOT_SPECIFIED
            ? formatCommaListTitleCase(data.good_with)
            : ''
        );
        setHouseTrained(normalizeHouseTrainedValue(data.house_trained));
        setPersonality(
          data.personality && data.personality !== NOT_SPECIFIED
            ? formatCommaListTitleCase(data.personality)
            : ''
        );

        const existingUrl = (data.image_url || '').trim();
        setImageUri(existingUrl);
        setPhotoVerified(Boolean(existingUrl));
      } catch (err: any) {
        if (active) {
          Alert.alert('Error', err?.message || 'Failed to load pet details.');
          router.back();
        }
      } finally {
        if (active) setLoadingPet(false);
      }
    };

    loadExistingPet();
    return () => {
      active = false;
    };
  }, [resolvedPetId, currentUserId, isAdmin]);

  const handleSelectAgeUnit = (unit: AgeUnit) => {
    setAgeUnit(unit);
    setShowAgeUnitModal(false);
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

  const showUnavailable = (section: string) => {
    Alert.alert(section, 'This section will be connected later.');
  };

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

  const processSelectedPhoto = async (asset: ImagePicker.ImagePickerAsset) => {
    setVerifyingPhoto(true);
    setPhotoVerified(false);
    setSuggestedFromPhoto(false);

    try {
      const imageRef = await ImageManipulator.manipulate(asset.uri)
        .resize({ width: 800 })
        .renderAsync();

      const compressed = await imageRef.saveAsync({
        compress: 0.7,
        format: SaveFormat.JPEG,
        base64: true,
      });

      const { data, error } = await supabase.functions.invoke(
        'verify-pet-photo',
        {
          body: {
            imageBase64: compressed.base64,
            expectedSpecies:
              species === 'Other' ? customSpecies.trim() : species,
          },
        }
      );

      if (error) throw error;

      if (!data?.isPet) {
        setImageUri('');
        setPhotoVerified(false);
        Alert.alert(
          'Invalid Pet Photo',
          data?.reason || 'Please upload a clear photo of an actual pet.'
        );
        return;
      }

      const rawSpecies =
        data?.species ??
        data?.detectedSpecies ??
        data?.detectedAnimal ??
        data?.animalType ??
        '';
      const detected = mapDetectedSpecies(rawSpecies);

      let appliedSuggestion = false;
      if (detected.pickerSpecies) {
        setSpecies(detected.pickerSpecies);
        setCustomSpecies(
          detected.pickerSpecies === 'Other' ? detected.customValue : ''
        );
        appliedSuggestion = true;
      }

      setImageUri(compressed.uri);
      setPhotoVerified(true);
      setSuggestedFromPhoto(appliedSuggestion);
    } catch (err: any) {
      setImageUri('');
      setPhotoVerified(false);

      let detail =
        err?.message || 'Could not verify the photo. Please try again.';
      if (err?.context && typeof err.context.json === 'function') {
        try {
          const body = await err.context.json();
          detail = body?.reason || body?.error || body?.message || detail;
        } catch {
          // ignore non-JSON error body
        }
      }

      Alert.alert('Verification Failed', detail);
    } finally {
      setVerifyingPhoto(false);
    }
  };

  const launchCameraCapture = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Camera Permission Required',
        'Please allow camera access in your device settings to take a pet photo.'
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (result.canceled || !result.assets[0]?.uri) return;
    await processSelectedPhoto(result.assets[0]);
  };

  const launchLibraryPicker = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (result.canceled || !result.assets[0]?.uri) return;
    await processSelectedPhoto(result.assets[0]);
  };

  const pickPetPhoto = () => {
    if (isBusy) return;

    Alert.alert(
      'Change Pet Photo',
      'Choose how you want to update your pet’s photo.',
      [
        {
          text: 'Take Photo',
          onPress: () => {
            void launchCameraCapture();
          },
        },
        {
          text: 'Choose from Library',
          onPress: () => {
            void launchLibraryPicker();
          },
        },
        {
          text: 'Cancel',
          style: 'cancel',
        },
      ]
    );
  };

  const openPicker = (
    title: string,
    options: string[],
    target: 'species' | 'gender' | 'shelter' | 'houseTrained'
  ) => {
    setPickerTitle(title);
    setPickerOptions(options);
    setPickerTarget(target);
    setShowPicker(true);
  };

  const selectPickerOption = (option: string) => {
    if (pickerTarget === 'species') {
      setSpecies(option);
      if (option !== 'Other') {
        setCustomSpecies('');
      }
    } else if (pickerTarget === 'gender') {
      setGender(option);
    } else if (pickerTarget === 'shelter') {
      setShelterType(option);
    } else if (pickerTarget === 'houseTrained') {
      setHouseTrained(option);
    }

    setShowPicker(false);
  };

  const isGoodWithChecked = (option: string) => {
    const items = parseCommaItems(goodWith).map((item) => item.toLowerCase());
    return items.includes(option.toLowerCase());
  };

  const toggleGoodWithOption = (option: string) => {
    if (isBusy) return;
    const currentItems = parseCommaItems(goodWith);
    const exists = currentItems.some(
      (item) => item.toLowerCase() === option.toLowerCase()
    );

    const updatedItems = exists
      ? currentItems.filter(
          (item) => item.toLowerCase() !== option.toLowerCase()
        )
      : [...currentItems, option];

    setGoodWith(formatCommaListTitleCase(updatedItems.join(', ')));
  };

  const renderInput = (
    label: string,
    placeholder: string,
    value: string,
    onChangeText: (text: string) => void,
    options?: {
      keyboardType?: 'default' | 'numeric' | 'decimal-pad';
      multiline?: boolean;
      height?: number;
    }
  ) => (
    <View style={styles.inputGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>

      <TextInput
        style={[
          styles.textInput,
          options?.multiline && styles.multilineInput,
          options?.height ? { height: options.height } : null,
        ]}
        placeholder={placeholder}
        placeholderTextColor="#999999"
        value={value}
        onChangeText={onChangeText}
        keyboardType={options?.keyboardType || 'default'}
        multiline={options?.multiline || false}
        textAlignVertical={options?.multiline ? 'top' : 'center'}
        editable={!isBusy}
      />
    </View>
  );

  const handleSaveChanges = () => {
    if (isBusy || !resolvedPetId) return;

    const ownerId = profile?.id || firebaseUser?.uid || auth.currentUser?.uid;
    if (!ownerId) {
      Alert.alert('Sign In Required', 'Please log in before editing a pet.');
      return;
    }

    if (!imageUri || !photoVerified) {
      Alert.alert(
        'Verified Photo Required',
        'Please upload and verify a clear photo of your pet before saving.'
      );
      return;
    }

    const cleanedNameInput = sanitizeLettersOnly(petName)
      .replace(/\s+/g, ' ')
      .trim();
    if (!isValidPetName(cleanedNameInput)) {
      Alert.alert(
        'Invalid Pet Name',
        'Pet name must contain letters only (no numbers or symbols).'
      );
      return;
    }

    const resolvedBreed = normalizeBreedInput(breed);
    if (!resolvedBreed) {
      Alert.alert(
        'Invalid Breed',
        `Please enter a recognized pet breed or leave it blank to save as "${NOT_SPECIFIED}".`
      );
      return;
    }

    const formattedName = toTitleCase(cleanedNameInput);
    const resolvedSpecies = toTitleCase(
      species === 'Other' ? customSpecies.trim() : species
    );
    const formattedAge = formatAgeWithUnit(age, ageUnit);
    const formattedWeight = formatWeightWithUnit(weight);
    const formattedLocation = toTitleCase(location);
    const formattedGoodWith = formatCommaListTitleCase(goodWith);
    const formattedPersonality = formatCommaListTitleCase(personality);
    const formattedHouseTrained = normalizeHouseTrainedValue(houseTrained);

    if (
      !formattedName ||
      !resolvedSpecies ||
      !formattedAge ||
      !gender ||
      !formattedWeight ||
      !shelterType.trim() ||
      !formattedLocation ||
      !description.trim()
    ) {
      Alert.alert(
        'Incomplete Information',
        species === 'Other' && !customSpecies.trim()
          ? 'Please specify the species for your pet before saving changes.'
          : 'Please complete all required fields before saving changes.'
      );
      return;
    }

    Alert.alert(
      'Save Changes',
      `Are you sure you want to update ${formattedName}'s listing?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save Changes',
          onPress: async () => {
            setSubmitting(true);
            try {
              const trimmedUri = imageUri.trim();
              const uploadedUrl = /^https?:\/\//i.test(trimmedUri)
                ? trimmedUri
                : await uploadImageToSupabase(trimmedUri, 'pets');

              const basePayload = {
                name: formattedName,
                species: resolvedSpecies,
                breed: resolvedBreed,
                age: formattedAge,
                gender: toTitleCase(gender),
                weight: formattedWeight,
                shelter_type: toTitleCase(shelterType) || 'Private Owner',
                location: formattedLocation,
                description: description.trim(),
                image_url: uploadedUrl,
                good_with: formattedGoodWith || NOT_SPECIFIED,
                personality: formattedPersonality || NOT_SPECIFIED,
                updated_at: new Date().toISOString(),
              };

              let { data: updatedPet, error } = await supabase
                .from('pets')
                .update({
                  ...basePayload,
                  house_trained: formattedHouseTrained,
                })
                .eq('id', resolvedPetId)
                .select('id')
                .single();

              if (
                error &&
                /invalid input syntax for type boolean/i.test(
                  error.message || ''
                )
              ) {
                const retry = await supabase
                  .from('pets')
                  .update({
                    ...basePayload,
                    house_trained: formattedHouseTrained === 'Yes',
                  })
                  .eq('id', resolvedPetId)
                  .select('id')
                  .single();
                updatedPet = retry.data;
                error = retry.error;
              }

              if (error || !updatedPet) {
                throw (
                  error ||
                  new Error(
                    'No rows updated. Check Supabase RLS policies for pets.'
                  )
                );
              }

              Alert.alert(
                'Listing Updated',
                `${formattedName}'s listing has been updated.`,
                [
                  {
                    text: 'OK',
                    onPress: () => router.back(),
                  },
                ]
              );
            } catch (err: any) {
              Alert.alert(
                'Update Failed',
                err?.message || 'Could not update pet listing.'
              );
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  };

  const ageUnitLabel = ageUnit === 'month' ? 'Month(s) old' : 'Year(s) old';

  if (loadingPet) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#FF9F4B" />
        <Text style={styles.loadingText}>Loading pet listing...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* HEADER */}
      <View
        style={[
          styles.headerContainer,
          { paddingTop: insets.top + 5 },
        ]}
      >
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() => router.back()}
            disabled={isBusy}
          >
            <Ionicons name="arrow-back" size={22} color="#271209" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Edit Pet Listing</Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
            disabled={isBusy}
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>
      </View>

      {/* FORM CONTENT */}
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 120 + insets.bottom },
          ]}
        >
          {/* PHOTO PLACEHOLDER / PREVIEW */}
          <View style={styles.photoCard}>
            <TouchableOpacity
              style={styles.photoUpload}
              activeOpacity={0.8}
              onPress={pickPetPhoto}
              disabled={isBusy}
            >
              {verifyingPhoto ? (
                <View style={styles.verifyingContainer}>
                  <ActivityIndicator size="small" color="#FF9F4B" />
                  <Text style={styles.photoTitle}>
                    Verifying & Identifying Species...
                  </Text>
                  <Text style={styles.photoSubtitle}>
                    Checking photo and suggesting species
                  </Text>
                </View>
              ) : imageUri ? (
                <View style={styles.previewWrapper}>
                  <Image
                    source={{ uri: imageUri }}
                    style={styles.previewImage}
                    resizeMode="cover"
                  />
                  {photoVerified && (
                    <View style={styles.verifiedBadge}>
                      <Ionicons
                        name="checkmark-circle"
                        size={14}
                        color="#FFFFFF"
                      />
                      <Text style={styles.verifiedBadgeText}>
                        Verified Pet • Tap to change
                      </Text>
                    </View>
                  )}
                </View>
              ) : (
                <>
                  <Ionicons
                    name="camera-outline"
                    size={30}
                    color="#FF9F4B"
                  />
                  <Text style={styles.photoTitle}>Change Pet Photo</Text>
                  <Text style={styles.photoSubtitle}>
                    Take a photo or choose from library to verify species
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* PET INFORMATION */}
          <View style={styles.formCard}>
            <Text style={styles.sectionTitle}>Pet Information</Text>

            {suggestedFromPhoto && (
              <View style={styles.suggestionBanner}>
                <Ionicons
                  name="sparkles-outline"
                  size={15}
                  color="#FF9F4B"
                />
                <Text style={styles.suggestionBannerText}>
                  Species suggested from photo — tap or type to adjust anytime.
                </Text>
              </View>
            )}

            {renderInput(
              'Pet Name',
              'Letters only (e.g. Mochi)',
              petName,
              (text) => setPetName(sanitizeLettersOnly(text))
            )}

            <View style={styles.twoColumnRow}>
              <View style={styles.column}>
                <Text style={styles.fieldLabel}>Species</Text>

                <TouchableOpacity
                  style={styles.dropdown}
                  onPress={() =>
                    openPicker(
                      'Select Species',
                      ['Dog', 'Cat', 'Other'],
                      'species'
                    )
                  }
                  activeOpacity={0.8}
                  disabled={isBusy}
                >
                  <Text
                    style={[
                      styles.dropdownText,
                      !species && styles.placeholderText,
                    ]}
                    numberOfLines={1}
                  >
                    {species || 'Select'}
                  </Text>

                  <Ionicons
                    name="chevron-down"
                    size={18}
                    color="#777777"
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.column}>
                {renderInput(
                  'Breed',
                  `e.g. Golden Retriever or ${NOT_SPECIFIED}`,
                  breed,
                  setBreed
                )}
              </View>
            </View>

            {species === 'Other' &&
              renderInput(
                'Specify Species',
                'e.g. Rabbit, Bird, Hamster',
                customSpecies,
                setCustomSpecies
              )}

            <View style={styles.twoColumnRow}>
              <View style={styles.column}>
                {renderInput(
                  'Age',
                  'e.g. 1, 2, or 6',
                  age,
                  setAge,
                  { keyboardType: 'decimal-pad' }
                )}
              </View>

              <View style={styles.column}>
                <Text style={styles.fieldLabel}>Age Unit</Text>

                <TouchableOpacity
                  style={styles.dropdown}
                  onPress={() => setShowAgeUnitModal(true)}
                  activeOpacity={0.8}
                  disabled={isBusy}
                >
                  <Text style={styles.dropdownText} numberOfLines={1}>
                    {ageUnitLabel}
                  </Text>

                  <Ionicons
                    name="chevron-down"
                    size={18}
                    color="#777777"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {age.trim().length > 0 && (
              <Text style={styles.agePreviewText}>
                Saved as: {formatAgeWithUnit(age, ageUnit)}
              </Text>
            )}

            <View style={styles.twoColumnRow}>
              <View style={styles.column}>
                <Text style={styles.fieldLabel}>Gender</Text>

                <TouchableOpacity
                  style={styles.dropdown}
                  onPress={() =>
                    openPicker(
                      'Select Gender',
                      ['Male', 'Female'],
                      'gender'
                    )
                  }
                  activeOpacity={0.8}
                  disabled={isBusy}
                >
                  <Text
                    style={[
                      styles.dropdownText,
                      !gender && styles.placeholderText,
                    ]}
                    numberOfLines={1}
                  >
                    {gender || 'Select'}
                  </Text>

                  <Ionicons
                    name="chevron-down"
                    size={18}
                    color="#777777"
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.column}>
                {renderInput(
                  'Weight (kg)',
                  'e.g. 5',
                  weight,
                  setWeight,
                  { keyboardType: 'decimal-pad' }
                )}
              </View>
            </View>

            <Text style={styles.fieldLabel}>Shelter / Source</Text>
            <TouchableOpacity
              style={styles.dropdown}
              onPress={() =>
                openPicker(
                  'Select Shelter / Source',
                  SHELTER_OPTIONS,
                  'shelter'
                )
              }
              activeOpacity={0.8}
              disabled={isBusy}
            >
              <Text
                style={[
                  styles.dropdownText,
                  !shelterType && styles.placeholderText,
                ]}
                numberOfLines={1}
              >
                {shelterType || 'Select'}
              </Text>

              <Ionicons
                name="chevron-down"
                size={18}
                color="#777777"
              />
            </TouchableOpacity>

            {renderInput(
              'Location',
              'Enter pet’s location',
              location,
              setLocation
            )}

            {/* FAST FACTS */}
            <View style={styles.fastFactsSection}>
              <Text style={styles.sectionTitle}>Fast Facts</Text>

              {/* GOOD WITH CHECKBOXES + TYPEABLE INPUT */}
              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Good with</Text>

                <View style={styles.checkboxRow}>
                  {GOOD_WITH_OPTIONS.map((option) => {
                    const checked = isGoodWithChecked(option);
                    return (
                      <TouchableOpacity
                        key={option}
                        style={[
                          styles.checkboxOption,
                          checked && styles.checkboxOptionActive,
                        ]}
                        onPress={() => toggleGoodWithOption(option)}
                        activeOpacity={0.8}
                        disabled={isBusy}
                      >
                        <Ionicons
                          name={checked ? 'checkbox' : 'square-outline'}
                          size={15}
                          color={checked ? '#FFFFFF' : '#777777'}
                        />
                        <Text
                          style={[
                            styles.checkboxOptionText,
                            checked && styles.checkboxOptionTextActive,
                          ]}
                        >
                          {option}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TextInput
                  style={styles.textInput}
                  placeholder="Type or pick above (e.g. Dogs, Cats, Children)"
                  placeholderTextColor="#999999"
                  value={goodWith}
                  onChangeText={setGoodWith}
                  editable={!isBusy}
                />
              </View>

              {/* HOUSE-TRAINED MODAL PICKER */}
              <Text style={styles.fieldLabel}>House-trained?</Text>
              <TouchableOpacity
                style={styles.dropdown}
                onPress={() =>
                  openPicker(
                    'House-trained?',
                    HOUSE_TRAINED_OPTIONS,
                    'houseTrained'
                  )
                }
                activeOpacity={0.8}
                disabled={isBusy}
              >
                <Text
                  style={[
                    styles.dropdownText,
                    !houseTrained && styles.placeholderText,
                  ]}
                  numberOfLines={1}
                >
                  {houseTrained || 'Select'}
                </Text>

                <Ionicons
                  name="chevron-down"
                  size={18}
                  color="#777777"
                />
              </TouchableOpacity>

              {renderInput(
                'Personality',
                'e.g. Active, Friendly, Calm',
                personality,
                setPersonality
              )}
            </View>

            {/* DESCRIPTION */}
            <View style={styles.descriptionSection}>
              <Text style={styles.sectionTitle}>About the Pet</Text>

              {renderInput(
                'Description',
                'Share details about the pet’s personality, health, and needs...',
                description,
                setDescription,
                { multiline: true, height: 110 }
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* BOTTOM BUTTON */}
      <View
        style={[
          styles.bottomContainer,
          { paddingBottom: Math.max(insets.bottom + 12, 20) },
        ]}
      >
        <TouchableOpacity
          style={[styles.submitButton, isBusy && styles.disabledButton]}
          onPress={handleSaveChanges}
          activeOpacity={0.85}
          disabled={isBusy}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.submitButtonText}>
              {verifyingPhoto ? 'Verifying Photo...' : 'Save Changes'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* AGE UNIT MODAL (MONTH(S) OLD OR YEAR(S) OLD) */}
      <Modal
        visible={showAgeUnitModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAgeUnitModal(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowAgeUnitModal(false)}
        >
          <TouchableOpacity
            style={styles.pickerModalCard}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={styles.pickerModalTitle}>Select Age Unit</Text>

            <View style={styles.modalOptionRow}>
              {(['month', 'year'] as AgeUnit[]).map((unitOption) => {
                const label =
                  unitOption === 'month' ? 'Month(s) old' : 'Year(s) old';
                const isSelected = ageUnit === unitOption;

                return (
                  <TouchableOpacity
                    key={unitOption}
                    style={[
                      styles.modalOptionPill,
                      isSelected && styles.modalOptionPillActive,
                    ]}
                    onPress={() => handleSelectAgeUnit(unitOption)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.modalOptionPillText,
                        isSelected && styles.modalOptionPillTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.pickerModalActions}>
              <TouchableOpacity
                style={styles.pickerCancelBtn}
                onPress={() => setShowAgeUnitModal(false)}
              >
                <Text style={styles.pickerCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* SPECIES, GENDER, SHELTER & HOUSE-TRAINED PICKER MODAL */}
      <Modal
        visible={showPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPicker(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowPicker(false)}
        >
          <TouchableOpacity
            style={styles.pickerModalCard}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={styles.pickerModalTitle}>{pickerTitle}</Text>

            <View style={styles.pickerList}>
              {pickerOptions.map((option) => {
                const isSelected =
                  (pickerTarget === 'species' && species === option) ||
                  (pickerTarget === 'gender' && gender === option) ||
                  (pickerTarget === 'shelter' && shelterType === option) ||
                  (pickerTarget === 'houseTrained' && houseTrained === option);

                return (
                  <TouchableOpacity
                    key={option}
                    style={[
                      styles.pickerOptionPill,
                      isSelected && styles.pickerOptionPillActive,
                    ]}
                    onPress={() => selectPickerOption(option)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.pickerOptionPillText,
                        isSelected && styles.pickerOptionPillTextActive,
                      ]}
                    >
                      {option}
                    </Text>
                    {isSelected && (
                      <Ionicons
                        name="checkmark"
                        size={16}
                        color="#FFFFFF"
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.pickerModalActions}>
              <TouchableOpacity
                style={styles.pickerCancelBtn}
                onPress={() => setShowPicker(false)}
              >
                <Text style={styles.pickerCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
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
  container: {
    flex: 1,
    backgroundColor: '#FFFDFC',
  },

  loadingContainer: {
    flex: 1,
    backgroundColor: '#FFFDFC',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },

  loadingText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
  },

  keyboardContainer: {
    flex: 1,
  },

  /* HEADER */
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
    height: 65,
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
    paddingTop: 17,
  },

  /* PHOTO */
  photoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 12,
    marginBottom: 12,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  photoUpload: {
    minHeight: 130,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#FFBE88',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFAF5',
    overflow: 'hidden',
  },

  verifyingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 4,
  },

  previewWrapper: {
    width: '100%',
    position: 'relative',
  },

  previewImage: {
    width: '100%',
    height: 170,
  },

  verifiedBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(22, 163, 74, 0.92)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },

  verifiedBadgeText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#FFFFFF',
  },

  photoTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 13,
    color: '#271209',
    marginTop: 7,
    textAlign: 'center',
    paddingHorizontal: 16,
  },

  photoSubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    lineHeight: 14,
    textAlign: 'center',
    paddingHorizontal: 18,
    color: '#999999',
    marginTop: 3,
  },

  /* FORM CARD */
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 17,
    paddingBottom: 16,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
    marginBottom: 11,
  },

  suggestionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#FFF7EE',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },

  suggestionBannerText: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#7A491C',
  },

  inputGroup: {
    flex: 1,
    marginBottom: 10,
  },

  fieldLabel: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#271209',
    marginLeft: 5,
    marginBottom: 5,
  },

  checkboxRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },

  checkboxOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#F5F5F5',
  },

  checkboxOptionActive: {
    backgroundColor: '#FF9F4B',
  },

  checkboxOptionText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#555555',
  },

  checkboxOptionTextActive: {
    color: '#FFFFFF',
  },

  textInput: {
    height: 43,
    backgroundColor: '#FFFFFF',
    borderRadius: 25,
    paddingHorizontal: 16,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },

  multilineInput: {
    paddingTop: 12,
  },

  twoColumnRow: {
    flexDirection: 'row',
    gap: 9,
  },

  column: {
    flex: 1,
  },

  dropdown: {
    height: 43,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 2,
  },

  dropdownText: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#271209',
  },

  placeholderText: {
    color: '#999999',
  },

  agePreviewText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#FF9F4B',
    marginLeft: 5,
    marginTop: -4,
    marginBottom: 10,
  },

  /* FAST FACTS */
  fastFactsSection: {
    marginTop: 8,
    marginBottom: 12,
  },

  descriptionSection: {
    marginTop: 3,
  },

  /* BOTTOM BUTTON */
  bottomContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 17,
    paddingTop: 10,
  },

  submitButton: {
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

  disabledButton: {
    opacity: 0.65,
  },

  submitButtonText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#FFFFFF',
  },

  /* PICKER MODAL */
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

  modalOptionRow: {
    flexDirection: 'row',
    gap: 10,
  },

  modalOptionPill: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
  },

  modalOptionPillActive: {
    backgroundColor: '#FF9F4B',
  },

  modalOptionPillText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#555555',
  },

  modalOptionPillTextActive: {
    color: '#FFFFFF',
  },

  pickerList: {
    gap: 8,
  },

  pickerOptionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#F5F5F5',
  },

  pickerOptionPillActive: {
    backgroundColor: '#FF9F4B',
  },

  pickerOptionPillText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#555555',
  },

  pickerOptionPillTextActive: {
    color: '#FFFFFF',
  },

  pickerModalActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 16,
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