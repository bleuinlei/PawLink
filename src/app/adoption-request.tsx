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
  Keyboard,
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
import { supabase, type PetListing } from '../services/supabase';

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

const experienceOptions = [
  'Yes, I have experience',
  'No, this will be my first time',
  'I have some experience',
];

const SURNAME_PARTICLES = new Set([
  'de',
  'del',
  'dela',
  'los',
  'las',
  'la',
  'san',
  'santo',
  'santa',
  'van',
  'von',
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

const splitLegacyFullName = (fullName: string) => {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };

  let lastStartIndex = parts.length - 1;
  while (
    lastStartIndex > 1 &&
    SURNAME_PARTICLES.has(parts[lastStartIndex - 1].toLowerCase())
  ) {
    lastStartIndex -= 1;
  }

  return {
    first: parts.slice(0, lastStartIndex).join(' '),
    last: parts.slice(lastStartIndex).join(' '),
  };
};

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

export default function AdoptionRequestScreen() {
  const insets = useSafeAreaInsets();
  const { petId } = useLocalSearchParams<{ petId?: string | string[] }>();
  const resolvedPetId = Array.isArray(petId) ? petId[0] : petId;

  const { profile, firebaseUser, isAdmin } = useAuth();
  const currentUserId = String(
    profile?.id || firebaseUser?.uid || ''
  ).trim();

  const [pet, setPet] = useState<PetListing | null>(null);
  const [loadingPet, setLoadingPet] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [streetAddressLine2, setStreetAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [experience, setExperience] = useState('');
  const [message, setMessage] = useState('');
  const [showExperienceOptions, setShowExperienceOptions] = useState(false);

  // SIDE MENU STATE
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

    const channel = supabase
      .channel(`adoption-request-menu-badges:${currentUserId}`)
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
    let active = true;

    const fetchPet = async () => {
      if (!resolvedPetId) {
        if (active) {
          setPet(null);
          setLoadingPet(false);
        }
        return;
      }

      setLoadingPet(true);
      try {
        const { data, error } = await supabase
          .from('pets')
          .select('*')
          .eq('id', resolvedPetId)
          .maybeSingle();

        if (!active) return;
        if (error) {
          console.error('Error loading pet for adoption request:', error.message);
          setPet(null);
        } else {
          setPet((data as PetListing) || null);
        }
      } catch (err) {
        console.error('Unexpected error loading pet:', err);
        if (active) setPet(null);
      } finally {
        if (active) setLoadingPet(false);
      }
    };

    void fetchPet();

    return () => {
      active = false;
    };
  }, [resolvedPetId]);

  useEffect(() => {
    if (!profile || firstName || lastName) return;

    const savedFirst = profile.first_name?.trim();
    const savedLast = profile.last_name?.trim();

    if (savedFirst || savedLast) {
      if (savedFirst) setFirstName(savedFirst);
      if (savedLast) setLastName(savedLast);
      return;
    }

    if (profile.full_name) {
      const { first, last } = splitLegacyFullName(profile.full_name);
      if (first) setFirstName(first);
      if (last) setLastName(last);
    }
  }, [profile, firstName, lastName]);

  const openMenu = () => {
    if (isAnimatingMenuRef.current || isMenuVisible) return;
    Keyboard.dismiss();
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

  const performSubmit = async () => {
    if (!pet) return;

    if (!currentUserId) {
      Alert.alert(
        'Sign In Required',
        'Please sign in before submitting an adoption request.'
      );
      return;
    }

    if (!pet.owner_id) {
      Alert.alert('Listing Error', 'Pet owner information is missing.');
      return;
    }

    if (currentUserId === pet.owner_id) {
      Alert.alert(
        'Your Listing',
        'You cannot submit an adoption request for your own pet.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const { error: insertErr } = await supabase
        .from('adoption_requests')
        .insert({
          pet_id: pet.id,
          adopter_id: currentUserId,
          owner_id: pet.owner_id,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          contact_number: contactNumber.trim(),
          street_address: streetAddress.trim(),
          street_address_2: streetAddressLine2.trim(),
          city: city.trim(),
          province: province.trim(),
          postal_code: postalCode.trim(),
          pet_experience: experience,
          reason: message.trim(),
          status: 'Pending',
        });

      if (insertErr) throw insertErr;

      await supabase
        .from('pets')
        .update({
          status: 'Pending',
          updated_at: new Date().toISOString(),
        })
        .eq('id', pet.id);

      Alert.alert(
        'Request Submitted!',
        `Your adoption request for ${pet.name} has been sent to the owner.`,
        [
          {
            text: 'View Requests',
            onPress: () => router.replace('/my-adoption-requests' as never),
          },
          {
            text: 'Done',
            onPress: () => router.back(),
          },
        ]
      );
    } catch (err: any) {
      Alert.alert(
        'Submit Failed',
        err?.message || 'Could not submit adoption request.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = () => {
    if (!pet) return;

    if (
      !firstName.trim() ||
      !lastName.trim() ||
      !contactNumber.trim() ||
      !streetAddress.trim() ||
      !city.trim() ||
      !province.trim() ||
      !postalCode.trim() ||
      !experience ||
      !message.trim()
    ) {
      Alert.alert(
        'Incomplete Information',
        'Please fill in all required fields before submitting your adoption request.'
      );
      return;
    }

    Alert.alert(
      'Submit Adoption Request',
      `Are you sure you want to submit your adoption request for ${pet.name}?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Submit',
          onPress: () => {
            void performSubmit();
          },
        },
      ]
    );
  };

  const renderInput = (
    label: string,
    placeholder: string,
    value: string,
    onChangeText: (text: string) => void,
    options?: {
      keyboardType?: 'default' | 'phone-pad' | 'numeric';
      multiline?: boolean;
      height?: number;
    }
  ) => (
    <View style={styles.inputGroup}>
      {label !== '' && <Text style={styles.fieldLabel}>{label}</Text>}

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
      />
    </View>
  );

  if (loadingPet) {
    return (
      <View style={styles.errorContainer}>
        <ActivityIndicator size="large" color="#FF9F4B" />
        <Text style={styles.loadingText}>Loading pet details...</Text>
      </View>
    );
  }

  if (!pet) {
    return (
      <View style={styles.errorContainer}>
        <Ionicons name="paw-outline" size={45} color="#FF9F4B" />
        <Text style={styles.errorTitle}>Pet not found</Text>

        <TouchableOpacity
          style={styles.errorButton}
          onPress={() => router.back()}
        >
          <Text style={styles.errorButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const petBadgeStatus = pet.status || 'Available';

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
          >
            <Ionicons name="arrow-back" size={22} color="#271209" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Adoption Request</Text>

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
            { paddingBottom: 150 + insets.bottom },
          ]}
        >
          {/* PET INFORMATION */}
          <View style={styles.petCard}>
            {pet.image_url ? (
              <Image
                source={{ uri: pet.image_url }}
                style={styles.petImage}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.petImagePlaceholder}>
                <Ionicons name="paw-outline" size={30} color="#FF9F4B" />
              </View>
            )}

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

                <View style={styles.petTag}>
                  <Ionicons name="paw" size={12} color="#FFFFFF" />
                  <Text style={styles.petTagText}>{pet.age || pet.species}</Text>
                </View>
              </View>

              <View
                style={[
                  styles.availableTag,
                  petBadgeStatus === 'Pending' && styles.pendingTag,
                  petBadgeStatus === 'Adopted' && styles.adoptedTag,
                ]}
              >
                <View style={styles.availableCircle} />
                <Text style={styles.availableText}>{petBadgeStatus}</Text>
              </View>
            </View>
          </View>

          {/* ADOPTER'S INFORMATION */}
          <View style={styles.formCard}>
            <Text style={styles.sectionTitle}>Adopter's Information</Text>

            {renderInput(
              'Full Name',
              'FIRST NAME',
              firstName,
              setFirstName
            )}

            {renderInput('', 'LAST NAME', lastName, setLastName)}

            {renderInput(
              'Contact Number',
              'CONTACT NUMBER',
              contactNumber,
              setContactNumber,
              { keyboardType: 'phone-pad' }
            )}

            {renderInput(
              'Address',
              'STREET ADDRESS',
              streetAddress,
              setStreetAddress
            )}

            {renderInput(
              '',
              'STREET ADDRESS LINE 2',
              streetAddressLine2,
              setStreetAddressLine2
            )}

            <View style={styles.addressRow}>
              <View style={styles.addressColumn}>
                {renderInput('', 'CITY', city, setCity)}
              </View>

              <View style={styles.addressColumn}>
                {renderInput('', 'PROVINCE', province, setProvince)}
              </View>
            </View>

            {renderInput(
              '',
              'POSTAL / ZIP CODE',
              postalCode,
              setPostalCode,
              { keyboardType: 'numeric' }
            )}

            {/* ABOUT YOUR HOME */}
            <View style={styles.additionalSection}>
              <Text style={styles.sectionTitle}>About Your Home</Text>

              <Text style={styles.questionLabel}>
                Do You Have Any Experience Caring For Pets?
              </Text>

              <TouchableOpacity
                style={styles.dropdown}
                onPress={() => setShowExperienceOptions(true)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.dropdownText,
                    !experience && styles.placeholderText,
                  ]}
                  numberOfLines={1}
                >
                  {experience || 'SELECT AN ANSWER'}
                </Text>

                <Ionicons name="chevron-down" size={18} color="#777777" />
              </TouchableOpacity>

              <Text style={styles.questionLabel}>
                Why Would You Like To Adopt {pet.name}?
              </Text>

              <TextInput
                style={styles.messageInput}
                placeholder="WRITE A SHORT MESSAGE..."
                placeholderTextColor="#999999"
                value={message}
                onChangeText={setMessage}
                multiline
                textAlignVertical="top"
              />
            </View>

            <Text style={styles.reviewNote}>
              The owner will review your request.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* SUBMIT BUTTON */}
      <View
        style={[
          styles.bottomContainer,
          { paddingBottom: Math.max(insets.bottom + 12, 20) },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.submitButton,
            submitting && styles.submitButtonDisabled,
          ]}
          onPress={handleSubmit}
          disabled={submitting}
          activeOpacity={0.85}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.submitButtonText}>Submit Request</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* EXPERIENCE DROPDOWN MODAL */}
      <Modal
        visible={showExperienceOptions}
        transparent
        animationType="fade"
        onRequestClose={() => setShowExperienceOptions(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowExperienceOptions(false)}
        >
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Pet Care Experience</Text>

            {experienceOptions.map((option) => (
              <TouchableOpacity
                key={option}
                style={styles.optionButton}
                onPress={() => {
                  setExperience(option);
                  setShowExperienceOptions(false);
                }}
              >
                <Text style={styles.optionText}>{option}</Text>

                {experience === option && (
                  <Ionicons name="checkmark" size={19} color="#FF9F4B" />
                )}
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={styles.modalCancel}
              onPress={() => setShowExperienceOptions(false)}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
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

  keyboardContainer: {
    flex: 1,
  },

  // HEADER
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

  // PET CARD
  petCard: {
    minHeight: 105,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  petImage: {
    width: 96,
    height: 87,
    borderRadius: 13,
    backgroundColor: '#E5E5E5',
  },

  petImagePlaceholder: {
    width: 96,
    height: 87,
    borderRadius: 13,
    backgroundColor: '#FFF3E6',
    alignItems: 'center',
    justifyContent: 'center',
  },

  petDetails: {
    flex: 1,
    marginLeft: 11,
    justifyContent: 'center',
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
    marginTop: -1,
  },

  petTags: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 5,
  },

  petTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#93CC65',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 10,
  },

  petTagText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 8,
    color: '#FFFFFF',
  },

  availableTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#56A5FB',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 20,
    marginTop: 4,
  },

  pendingTag: {
    backgroundColor: '#F3A04F',
  },

  adoptedTag: {
    backgroundColor: '#93CC65',
  },

  availableCircle: {
    width: 9,
    height: 9,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#C9DDFB',
  },

  availableText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 8,
    color: '#FFFFFF',
  },

  // FORM CARD
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 17,
    paddingBottom: 16,
    marginTop: 12,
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

  inputGroup: {
    marginBottom: 10,
  },

  fieldLabel: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#271209',
    marginLeft: 5,
    marginBottom: 5,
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

  addressRow: {
    flexDirection: 'row',
    gap: 9,
  },

  addressColumn: {
    flex: 1,
  },

  additionalSection: {
    marginTop: 3,
  },

  questionLabel: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    lineHeight: 18,
    color: '#271209',
    marginHorizontal: 5,
    marginBottom: 7,
  },

  dropdown: {
    minHeight: 44,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 13,
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 2,
  },

  dropdownText: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
  },

  placeholderText: {
    color: '#999999',
  },

  messageInput: {
    height: 88,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingTop: 13,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 2,
    textAlignVertical: 'top',
  },

  reviewNote: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
    textAlign: 'center',
    marginTop: 11,
  },

  // BOTTOM BUTTON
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

  submitButtonDisabled: {
    opacity: 0.7,
  },

  submitButtonText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#FFFFFF',
  },

  // EXPERIENCE MODAL
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 25,
  },

  modalContent: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    elevation: 8,
  },

  modalTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
    marginBottom: 12,
  },

  optionButton: {
    minHeight: 45,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },

  optionText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#555555',
  },

  modalCancel: {
    alignSelf: 'flex-end',
    paddingTop: 15,
  },

  modalCancelText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 11,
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

  // ERROR SCREEN
  errorContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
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

  errorButton: {
    backgroundColor: '#FF9F4B',
    paddingHorizontal: 25,
    paddingVertical: 10,
    borderRadius: 20,
    marginTop: 15,
  },

  errorButtonText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
    color: '#FFFFFF',
  },
});