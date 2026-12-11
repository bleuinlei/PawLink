import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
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
import { useAuth } from '../../context/AuthContext';
import { logoutUser } from '../../services/authService';
import { supabase, type PetListing } from '../../services/supabase';
import {
  consumeNextManagePetsStatus,
  type ManagePetsStatusFilter,
} from '../../utils/managePetsNavigation';

const STATUS_FILTERS: readonly ManagePetsStatusFilter[] = [
  'All',
  'Available',
  'Pending',
  'Adopted',
];

const PET_STATUS_CHOICES: PetListing['status'][] = [
  'Available',
  'Pending',
  'Adopted',
];

const ADMIN_MENU_ROUTES: Record<string, string> = {
  'Admin Panel': '/admin',
  'Manage Users': '/admin/manage-users',
  'Manage Pet Listings': '/admin/manage-pets',
  Reports: '/admin/reports',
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

const formatUniformText = (
  value?: string | null,
  fallback = 'Not Specified'
): string => {
  const cleaned = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned === '--' || cleaned.toLowerCase() === 'not specified') {
    return fallback;
  }

  return toUniformTitleCase(cleaned);
};

const formatUniformAge = (value?: string | null): string => {
  const cleaned = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned === '--' || cleaned.toLowerCase() === 'not specified') {
    return 'Not Specified';
  }

  return toUniformTitleCase(cleaned);
};

const formatCityOnly = (value?: string | null): string => {
  if (!value) return 'Location Not Set';

  const trimmed = value.replace(/\s+/g, ' ').trim();

  if (
    !trimmed ||
    ['not specified', 'pet owner', '--', 'n/a'].includes(
      trimmed.toLowerCase()
    )
  ) {
    return 'Location Not Set';
  }

  const parts = trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) return 'Location Not Set';

  const cityPart = parts.find((part) => /\bcity\b/i.test(part));

  if (cityPart) return toUniformTitleCase(cityPart);

  const withoutCountry = parts.filter(
    (part) => !/^philippines$/i.test(part)
  );

  if (withoutCountry.length >= 3) {
    return toUniformTitleCase(withoutCountry[withoutCountry.length - 2]);
  }

  return toUniformTitleCase(withoutCountry[0] || 'Location Not Set');
};

function AvailabilityBadge({
  status,
}: {
  status?: string | null;
}) {
  const normalized = (status ?? 'Available').trim().toLowerCase();

  if (normalized === 'adopted') {
    return (
      <View style={[styles.availabilityBadge, styles.adoptedBadge]}>
        <View style={styles.adoptedIconCircle}>
          <Ionicons name="heart" size={10} color="#D94343" />
        </View>

        <Text style={styles.availabilityText}>Adopted</Text>
      </View>
    );
  }

  if (normalized === 'pending') {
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
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  color?: string;
  active?: boolean;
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
    </TouchableOpacity>
  );
}

export default function ManagePetsAdminScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { setAdminBrowseAsUser } = useAuth();

  const [pets, setPets] = useState<PetListing[]>([]);
  const [pendingPetIds, setPendingPetIds] = useState<string[]>([]);

  const [manualStatusByPetId, setManualStatusByPetId] = useState<
    Record<string, PetListing['status']>
  >({});

  const [statusFilter, setStatusFilter] =
    useState<ManagePetsStatusFilter>(
      () => consumeNextManagePetsStatus() ?? 'All'
    );

  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [brokenImages, setBrokenImages] = useState<
    Record<string, boolean>
  >({});

  // STATUS PICKER MODAL STATE
  const [statusTargetPet, setStatusTargetPet] =
    useState<PetListing | null>(null);

  const [updatingStatus, setUpdatingStatus] = useState(false);

  // ADMIN SIDE MENU STATE
  const [isMenuVisible, setIsMenuVisible] = useState(false);

  const isAnimatingMenuRef = useRef(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const loadAllPets = useCallback(async () => {
    setLoading(true);

    try {
      const [petsRes, pendingReqsRes] = await Promise.all([
        supabase
          .from('pets')
          .select('*')
          .order('created_at', { ascending: false }),

        supabase
          .from('adoption_requests')
          .select('pet_id')
          .eq('status', 'Pending'),
      ]);

      let fetchedPendingIds: string[] = [];

      if (!pendingReqsRes.error && pendingReqsRes.data) {
        fetchedPendingIds = Array.from(
          new Set(
            (
              pendingReqsRes.data as {
                pet_id?: string | null;
              }[]
            )
              .map((r) => r.pet_id)
              .filter((id): id is string => Boolean(id))
          )
        );
      }

      if (!petsRes.error && petsRes.data) {
        const rows = petsRes.data as PetListing[];

        setBrokenImages({});

        setManualStatusByPetId((prev) => {
          const next = { ...prev };

          for (const row of rows) {
            const dbStatus = (row.status || '')
              .trim()
              .toLowerCase();

            if (
              next[row.id] &&
              dbStatus === next[row.id].toLowerCase()
            ) {
              delete next[row.id];
            }
          }

          return next;
        });

        setPets(rows);
      }

      setPendingPetIds(fetchedPendingIds);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      const requestedStatus = consumeNextManagePetsStatus();

      if (requestedStatus !== null) {
        setStatusFilter(requestedStatus);
      }

      void loadAllPets();
    }, [loadAllPets])
  );

  const openMenu = () => {
    if (isAnimatingMenuRef.current || isMenuVisible) return;

    isAnimatingMenuRef.current = true;
    setIsMenuVisible(true);
    menuSlide.setValue(270);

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

  const handleBrowseAsUser = () => {
    setAdminBrowseAsUser(true);
    router.push('/home' as never);
  };

  const handleMenuNavigation = (item: string) => {
    closeMenu(() => {
      if (item === 'Manage Pet Listings') {
        setStatusFilter('All');
        return;
      }

      if (item === 'Browse App as a User') {
        handleBrowseAsUser();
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

      const route = ADMIN_MENU_ROUTES[item];

      if (route) {
        router.push(route as never);
      }
    });
  };

  const openStatusPicker = (pet: PetListing) => {
    setStatusTargetPet(pet);
  };

  const closeStatusPicker = () => {
    if (updatingStatus) return;

    setStatusTargetPet(null);
  };

  const selectPetStatus = async (
    nextStatus: PetListing['status']
  ) => {
    if (!statusTargetPet || updatingStatus) return;

    const target = statusTargetPet;

    const activeStatus = (target.status || 'Available')
      .trim()
      .toLowerCase();

    if (activeStatus === nextStatus.toLowerCase()) {
      setStatusTargetPet(null);
      return;
    }

    setUpdatingStatus(true);

    try {
      const now = new Date().toISOString();

      const { data: updatedRow, error } = await supabase
        .from('pets')
        .update({
          status: nextStatus,
          updated_at: now,
        })
        .eq('id', target.id)
        .select('id, status')
        .maybeSingle();

      if (error) {
        Alert.alert('Update Failed', error.message);
        return;
      }

      const confirmedStatus =
        (updatedRow?.status as
          | PetListing['status']
          | undefined) || nextStatus;

      if (confirmedStatus === 'Available') {
        const { error: requestError } = await supabase
          .from('adoption_requests')
          .update({
            status: 'Rejected',
            updated_at: now,
          })
          .eq('pet_id', target.id)
          .eq('status', 'Pending');

        if (requestError) {
          Alert.alert(
            'Request Update Failed',
            `The pet status was updated, but pending adoption requests could not be rejected: ${requestError.message}`
          );
        }
      }

      setManualStatusByPetId((prev) => ({
        ...prev,
        [target.id]: confirmedStatus,
      }));

      setPendingPetIds((prev) =>
        prev.filter((id) => id !== target.id)
      );

      setPets((prev) =>
        prev.map((pet) =>
          pet.id === target.id
            ? { ...pet, status: confirmedStatus }
            : pet
        )
      );

      setStatusTargetPet(null);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const deletePetListing = (pet: PetListing) => {
    const displayName = formatUniformText(pet.name, 'Unnamed Pet');

    Alert.alert(
      'Delete Listing',
      `Permanently remove "${displayName}" from PawLink?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase
              .from('pets')
              .delete()
              .eq('id', pet.id);

            if (error) {
              Alert.alert('Delete Failed', error.message);
            } else {
              setPets((prev) =>
                prev.filter((p) => p.id !== pet.id)
              );

              setPendingPetIds((prev) =>
                prev.filter((id) => id !== pet.id)
              );
            }
          },
        },
      ]
    );
  };

  const getEffectiveStatus = (
    item: PetListing
  ): PetListing['status'] => {
    const raw = (item.status || 'Available')
      .trim()
      .toLowerCase();

    if (raw === 'adopted') return 'Adopted';
    if (raw === 'pending') return 'Pending';

    return 'Available';
  };

  const visiblePets = pets.filter((p) => {
    const effective = getEffectiveStatus(p);

    const matchesStatus =
      statusFilter === 'All' || effective === statusFilter;

    const q = search.trim().toLowerCase();

    const matchesSearch =
      !q ||
      formatUniformText(p.name, 'Unnamed Pet').toLowerCase().includes(q) ||
      formatUniformText(p.breed, 'Not Specified').toLowerCase().includes(q) ||
      formatCityOnly(p.location).toLowerCase().includes(q);

    return matchesStatus && matchesSearch;
  });

  const getStatusDotStyle = (
    status: PetListing['status']
  ) => {
    if (status === 'Pending') return styles.pendingBadge;
    if (status === 'Adopted') return styles.adoptedBadge;

    return styles.availableBadge;
  };

  return (
    <View style={styles.screen}>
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
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons
              name="arrow-back"
              size={23}
              color="#271209"
            />
          </TouchableOpacity>

          <Text style={styles.headerTitle} numberOfLines={1}>
            Manage Pets
          </Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open admin menu"
          >
            <Ionicons
              name="menu"
              size={25}
              color="#271209"
            />
          </TouchableOpacity>
        </View>

        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search pet name, breed, or location..."
            placeholderTextColor="#999999"
            value={search}
            onChangeText={setSearch}
            returnKeyType="search"
          />

          <View style={styles.searchButton}>
            <Ionicons
              name="search"
              size={22}
              color="#FFFFFF"
            />
          </View>
        </View>

        <View style={styles.statusTabs}>
          {STATUS_FILTERS.map((st) => {
            const isSelected = statusFilter === st;

            return (
              <TouchableOpacity
                key={st}
                style={[
                  styles.statusTab,
                  isSelected && styles.activeStatusTab,
                ]}
                onPress={() => setStatusFilter(st)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.statusTabText,
                    isSelected && styles.activeStatusTabText,
                  ]}
                >
                  {st}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.loaderContainer}>
          <ActivityIndicator
            size="large"
            color="#FF9F4B"
          />

          <Text style={styles.loaderText}>
            Loading pet listings...
          </Text>
        </View>
      ) : (
        <FlatList
          data={visiblePets}
          extraData={`${statusFilter}-${pendingPetIds.join(',')}-${JSON.stringify(manualStatusByPetId)}`}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: 28 + insets.bottom },
          ]}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons
                name="paw-outline"
                size={42}
                color="#FF9F4B"
              />

              <Text style={styles.emptyTitle}>
                No Pet Listings Found
              </Text>

              <Text style={styles.emptyDescription}>
                {search.trim()
                  ? 'Try searching for another pet.'
                  : statusFilter === 'All'
                  ? 'Pet listings will appear here.'
                  : `No ${statusFilter.toLowerCase()} pet listings will appear here.`}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const hasImage =
              Boolean(item.image_url?.trim()) &&
              !brokenImages[item.id];

            const displayStatus = getEffectiveStatus(item);
            const uniformName = formatUniformText(item.name, 'Unnamed Pet');
            const uniformBreed = formatUniformText(
              item.breed,
              'Not Specified'
            );
            const uniformGender = formatUniformText(
              item.gender,
              'Not Specified'
            );
            const uniformAge = formatUniformAge(item.age);
            const uniformLocation = formatCityOnly(item.location);

            return (
              <View style={styles.card}>
                <View style={styles.topRow}>
                  <View style={styles.petImageContainer}>
                    {hasImage ? (
                      <Image
                        source={{ uri: item.image_url! }}
                        style={styles.thumb}
                        resizeMode="cover"
                        onError={() =>
                          setBrokenImages((prev) => ({
                            ...prev,
                            [item.id]: true,
                          }))
                        }
                      />
                    ) : (
                      <View style={styles.thumbPlaceholder}>
                        <Ionicons
                          name="paw-outline"
                          size={36}
                          color="#FF9F4B"
                        />
                      </View>
                    )}
                  </View>

                  <View style={styles.infoCol}>
                    <Text style={styles.petName} numberOfLines={1}>
                      {uniformName}
                    </Text>

                    <Text style={styles.breedText} numberOfLines={1}>
                      {uniformBreed}
                    </Text>

                    <View style={styles.tagsRow}>
                      <View style={styles.metaTag}>
                        <Ionicons
                          name={
                            uniformGender === 'Male'
                              ? 'male'
                              : 'female'
                          }
                          size={11}
                          color="#FFFFFF"
                        />

                        <Text style={styles.metaTagText}>
                          {uniformGender}
                        </Text>
                      </View>

                      <View style={styles.metaTag}>
                        <Ionicons
                          name="paw"
                          size={11}
                          color="#FFFFFF"
                        />

                        <Text style={styles.metaTagText}>
                          {uniformAge}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.loc} numberOfLines={1}>
                      {uniformLocation}
                    </Text>

                    <TouchableOpacity
                      style={styles.statusRow}
                      onPress={() => openStatusPicker(item)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Change status for ${uniformName}`}
                    >
                      <AvailabilityBadge
                        status={displayStatus}
                      />

                      <View style={styles.statusDropdownBtn}>
                        <Ionicons
                          name="chevron-down"
                          size={15}
                          color="#555555"
                        />
                      </View>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={styles.viewBtn}
                    onPress={() =>
                      router.push({
                        pathname: '/pet-profile' as never,
                        params: { petId: item.id },
                      })
                    }
                    activeOpacity={0.8}
                  >
                    <Text style={styles.viewBtnText}>
                      View Profile
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.delBtn}
                    onPress={() => deletePetListing(item)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.delBtnText}>
                      Delete
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
      )}

      {/* STATUS PICKER MODAL */}
      <Modal
        visible={Boolean(statusTargetPet)}
        transparent
        animationType="fade"
        onRequestClose={closeStatusPicker}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={closeStatusPicker}
        >
          <TouchableOpacity
            style={styles.modalContent}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={styles.modalTitle}>
              Change Pet Status
            </Text>

            {PET_STATUS_CHOICES.map((choice) => {
              const targetCurrent = statusTargetPet
                ? getEffectiveStatus(statusTargetPet)
                : 'Available';

              const isCurrent = targetCurrent === choice;

              return (
                <TouchableOpacity
                  key={choice}
                  style={styles.optionButton}
                  onPress={() => void selectPetStatus(choice)}
                  disabled={updatingStatus}
                  activeOpacity={0.75}
                >
                  <View style={styles.optionLeft}>
                    <View
                      style={[
                        styles.choiceDot,
                        getStatusDotStyle(choice),
                      ]}
                    />

                    <Text style={styles.optionText}>
                      {choice}
                    </Text>
                  </View>

                  {updatingStatus && isCurrent ? (
                    <ActivityIndicator
                      size="small"
                      color="#FF9F4B"
                    />
                  ) : isCurrent ? (
                    <Ionicons
                      name="checkmark"
                      size={19}
                      color="#FF9F4B"
                    />
                  ) : null}
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              style={styles.modalCancel}
              onPress={closeStatusPicker}
              disabled={updatingStatus}
            >
              <Text style={styles.modalCancelText}>
                Cancel
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ADMIN SIDE MENU */}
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
                accessibilityLabel="Close admin menu"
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
              <Text style={styles.menuSectionTitle}>
                Admin Controls
              </Text>

              <MenuItem
                icon="shield-checkmark-outline"
                label="Admin Panel"
                onPress={() =>
                  handleMenuNavigation('Admin Panel')
                }
              />

              <MenuItem
                icon="people-outline"
                label="Manage Users"
                onPress={() =>
                  handleMenuNavigation('Manage Users')
                }
              />

              <MenuItem
                icon="paw-outline"
                label="Manage Pet Listings"
                active
                onPress={() =>
                  handleMenuNavigation('Manage Pet Listings')
                }
              />

              <MenuItem
                icon="flag-outline"
                label="Reports"
                onPress={() =>
                  handleMenuNavigation('Reports')
                }
              />

              <View style={styles.menuDivider} />

              <Text style={styles.menuSectionTitle}>
                Member Mode
              </Text>

              <MenuItem
                icon="home-outline"
                label="Browse App as a User"
                onPress={() =>
                  handleMenuNavigation('Browse App as a User')
                }
              />

              <View style={styles.menuDivider} />

              <MenuItem
                icon="log-out-outline"
                label="Log Out"
                color="#E65B50"
                onPress={() =>
                  handleMenuNavigation('Log Out')
                }
              />
            </ScrollView>
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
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

  activeStatusTab: {
    backgroundColor: '#FF9F4B',
  },

  statusTabText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#555555',
  },

  activeStatusTabText: {
    color: '#FFFFFF',
  },

  loaderContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },

  loaderText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
    marginTop: 10,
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

  listContent: {
    paddingHorizontal: 17,
    paddingTop: 16,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 9,
    marginBottom: 14,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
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

  thumb: {
    width: '100%',
    height: '100%',
  },

  thumbPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF3E6',
  },

  infoCol: {
    flex: 1,
    minWidth: 0,
    paddingTop: 2,
  },

  petName: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 18,
    color: '#271209',
  },

  breedText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
    marginTop: 2,
  },

  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 7,
  },

  metaTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#93CC65',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 20,
  },

  metaTagText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#FFFFFF',
  },

  loc: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10.5,
    color: '#777777',
    marginTop: 6,
  },

  statusRow: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 7,
  },

  statusDropdownBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center',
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

  btnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F2F2F2',
  },

  viewBtn: {
    flex: 1,
    backgroundColor: '#FF9F4B',
    borderRadius: 20,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },

  viewBtnText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  delBtn: {
    flex: 1,
    backgroundColor: '#E65B50',
    borderRadius: 20,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },

  delBtnText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  // STATUS PICKER MODAL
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

  optionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  choiceDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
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

  // ADMIN SIDE MENU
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