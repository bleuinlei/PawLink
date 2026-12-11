import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { logoutUser } from '../../services/authService';
import { supabase } from '../../services/supabase';
import {
  setNextManagePetsStatus,
  type ManagePetsStatusFilter,
} from '../../utils/managePetsNavigation';

const SEEN_REPORTS_STORAGE_KEY = '@pawlink_admin_last_seen_reports_at';

interface AdminStats {
  usersCount: number;
  petsCount: number;
  pendingAdoptionsCount: number;
  adoptedPetsCount: number;
  unseenReportsCount: number;
}

const MENU_ROUTES: Record<string, string> = {
  'Admin Panel': '/admin',
  'Manage Users': '/admin/manage-users',
  'Manage Pet Listings': '/admin/manage-pets',
  Reports: '/admin/reports',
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
        <View style={styles.menuBadgePill}>
          <Text style={styles.menuBadgeText}>{badgeCount}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

export default function AdminDashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    profile,
    isAdmin,
    setAdminBrowseAsUser,
    loading: authLoading,
  } = useAuth();

  const [stats, setStats] = useState<AdminStats>({
    usersCount: 0,
    petsCount: 0,
    pendingAdoptionsCount: 0,
    adoptedPetsCount: 0,
    unseenReportsCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // SIDE MENU STATE
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const isAnimatingMenuRef = useRef(false);
  const isLoggingOutRef = useRef(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const loadStats = useCallback(async () => {
    try {
      const [usersRes, petsListRes, pendingReqsRes, reportsRes, savedSeenAt] =
        await Promise.all([
          supabase.from('profiles').select('id', { count: 'exact', head: true }),
          supabase.from('pets').select('id, status'),
          supabase
            .from('adoption_requests')
            .select('pet_id')
            .eq('status', 'Pending'),
          supabase
            .from('reports')
            .select('id, status, created_at')
            .neq('status', 'Resolved'),
          AsyncStorage.getItem(SEEN_REPORTS_STORAGE_KEY),
        ]);

      const petsRows =
        (petsListRes.data as { id: string; status?: string | null }[] | null) ??
        [];
      const petsCount = petsRows.length;
      const adoptedPetsCount = petsRows.filter(
        (p) => (p.status ?? '').trim().toLowerCase() === 'adopted'
      ).length;

      const petStatusById = new Map<string, string>();
      const pendingPetIdsFromPets = new Set<string>();
      for (const p of petsRows) {
        const normalizedStatus = (p.status ?? '').trim().toLowerCase();
        petStatusById.set(p.id, normalizedStatus);
        if (normalizedStatus === 'pending') {
          pendingPetIdsFromPets.add(p.id);
        }
      }

      const pendingRequestRows =
        (pendingReqsRes.data as { pet_id?: string | null }[] | null) ?? [];
      const activePendingPetIds = new Set<string>(pendingPetIdsFromPets);
      let unmatchedPendingRequests = 0;

      for (const req of pendingRequestRows) {
        if (!req.pet_id) {
          unmatchedPendingRequests += 1;
          continue;
        }
        const currentPetStatus = petStatusById.get(req.pet_id);
        if (
          currentPetStatus === undefined ||
          currentPetStatus === 'pending'
        ) {
          activePendingPetIds.add(req.pet_id);
        }
      }

      const pendingAdoptionsCount =
        activePendingPetIds.size + unmatchedPendingRequests;

      const seenTimestamp = savedSeenAt ? Date.parse(savedSeenAt) : NaN;
      const activeReportsRows =
        ((reportsRes.data as
          | { id: string; status?: string | null; created_at?: string | null }[]
          | null) ?? []).filter((r) => {
          if ((r.status ?? '').trim().toLowerCase() === 'resolved') {
            return false;
          }
          if (!Number.isNaN(seenTimestamp) && r.created_at) {
            const createdAtMs = Date.parse(r.created_at);
            if (!Number.isNaN(createdAtMs) && createdAtMs <= seenTimestamp) {
              return false;
            }
          }
          return true;
        });

      setStats({
        usersCount: usersRes.count ?? 0,
        petsCount,
        pendingAdoptionsCount,
        adoptedPetsCount,
        unseenReportsCount: activeReportsRows.length,
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const markReportsAsSeen = useCallback(async () => {
    const nowIso = new Date().toISOString();
    setStats((prev) => ({ ...prev, unseenReportsCount: 0 }));
    try {
      await AsyncStorage.setItem(SEEN_REPORTS_STORAGE_KEY, nowIso);
    } catch (err) {
      console.error('Failed to save seen reports timestamp:', err);
    }
  }, []);

  const openReportsScreen = useCallback(() => {
    void markReportsAsSeen();
    router.push('/admin/reports' as never);
  }, [markReportsAsSeen, router]);

  useFocusEffect(
    useCallback(() => {
      if (isLoggingOutRef.current) return;
      if (!authLoading && !isAdmin) {
        router.replace('/home' as never);
        return;
      }
      if (!authLoading && isAdmin) {
        setAdminBrowseAsUser(false);
        void loadStats();
      }
    }, [authLoading, isAdmin, setAdminBrowseAsUser, loadStats, router])
  );

  useEffect(() => {
    if (authLoading || !isAdmin) return;

    let isMounted = true;
    const channel = supabase
      .channel(`admin_dashboard_reports:${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'reports',
        },
        () => {
          if (isMounted) {
            void loadStats();
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      void supabase.removeChannel(channel);
    };
  }, [authLoading, isAdmin, loadStats]);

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

  const navigateToManagePets = (status: ManagePetsStatusFilter) => {
    setNextManagePetsStatus(status);
    router.push('/admin/manage-pets' as never);
  };

  const handleMenuNavigation = (item: string) => {
    closeMenu(() => {
      if (item === 'Reports') {
        openReportsScreen();
        return;
      }

      if (item === 'Manage Pet Listings') {
        navigateToManagePets('All');
        return;
      }

      if (item === 'Browse App as a User') {
        handleBrowseAsUser();
        return;
      }

      if (item === 'Log Out') {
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
                isLoggingOutRef.current = true;
                await logoutUser();
                if (router.canDismiss()) {
                  router.dismissAll();
                }
                router.replace('/' as never);
              } catch (err: any) {
                isLoggingOutRef.current = false;
                Alert.alert(
                  'Log Out Failed',
                  err?.message || 'Could not log out.'
                );
              }
            },
          },
        ]);
        return;
      }

      if (item === 'Admin Panel') {
        return;
      }

      const route = MENU_ROUTES[item];
      if (route) {
        router.push(route as never);
      }
    });
  };

  const hasNewReports = stats.unseenReportsCount > 0;

  if (authLoading || (!isAdmin && !profile)) {
    return (
      <View style={styles.screen}>
        <StatusBar barStyle="dark-content" />
        <View style={[styles.headerContainer, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <View style={styles.logoContainer}>
              <Image
                source={require('../../../assets/images/pawlink-logo.png')}
                style={styles.logo}
                resizeMode="contain"
              />
              <View style={styles.brandTextGroup}>
                <Text style={styles.logoText}>PawLink</Text>
                <Text style={styles.brandSub}>Admin Panel</Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.menuButton}
              onPress={openMenu}
              accessibilityRole="button"
              accessibilityLabel="Open menu"
            >
              <Ionicons name="menu" size={27} color="#271209" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.loaderContainer}>
          <ActivityIndicator size="small" color="#FF9F4B" />
          <Text style={styles.loaderText}>Loading admin panel...</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      {/* FIXED TOP HEADER CARD */}
      <View style={[styles.headerContainer, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <View style={styles.logoContainer}>
            <Image
              source={require('../../../assets/images/pawlink-logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <View style={styles.brandTextGroup}>
              <Text style={styles.logoText}>PawLink</Text>
              <Text style={styles.brandSub}>Admin Panel</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.menuButton}
            onPress={openMenu}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open menu"
          >
            <Ionicons name="menu" size={27} color="#271209" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadStats();
            }}
            colors={['#FF9F4B']}
            tintColor="#FF9F4B"
          />
        }
      >
        {/* GREETING & PAW BADGE */}
        <View style={styles.greetingRow}>
          <View style={styles.greetingTextGroup}>
            <Text style={styles.greetingTitle}>Hello, Admin!</Text>
            <Text style={styles.greetingSub}>
              Manage users and pet listings in one place.
            </Text>
          </View>

          <View style={styles.pawHeaderCircle}>
            <Ionicons name="paw" size={22} color="#FFFFFF" />
          </View>
        </View>

        {/* 2x2 STAT CARDS */}
        {loading ? (
          <ActivityIndicator
            size="small"
            color="#FF9F4B"
            style={styles.statsLoader}
          />
        ) : (
          <View style={styles.statsGrid}>
            <TouchableOpacity
              style={styles.statCard}
              onPress={() => router.push('/admin/manage-users' as never)}
              activeOpacity={0.8}
            >
              <View style={[styles.statIconCircle, styles.userIconBg]}>
                <Ionicons name="person" size={20} color="#56A5FB" />
              </View>
              <Text style={styles.statTitle}>Total Users</Text>
              <View style={styles.statBottomRow}>
                <Text style={styles.statNum}>{stats.usersCount}</Text>
                <Ionicons name="chevron-forward" size={16} color="#999999" />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigateToManagePets('All')}
              activeOpacity={0.8}
            >
              <View style={[styles.statIconCircle, styles.petIconBg]}>
                <Ionicons name="paw" size={19} color="#F3A04F" />
              </View>
              <Text style={styles.statTitle}>Total Pets</Text>
              <View style={styles.statBottomRow}>
                <Text style={styles.statNum}>{stats.petsCount}</Text>
                <Ionicons name="chevron-forward" size={16} color="#999999" />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigateToManagePets('Pending')}
              activeOpacity={0.8}
            >
              <View style={[styles.statIconCircle, styles.pendingIconBg]}>
                <Ionicons name="time-outline" size={20} color="#F4BE49" />
              </View>
              <Text style={styles.statTitle}>Pending Adoptions</Text>
              <View style={styles.statBottomRow}>
                <Text style={styles.statNum}>{stats.pendingAdoptionsCount}</Text>
                <Ionicons name="chevron-forward" size={16} color="#999999" />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigateToManagePets('Adopted')}
              activeOpacity={0.8}
            >
              <View style={[styles.statIconCircle, styles.adoptedIconBg]}>
                <Ionicons name="heart" size={19} color="#D94343" />
              </View>
              <Text style={styles.statTitle}>Adopted Pets</Text>
              <View style={styles.statBottomRow}>
                <Text style={styles.statNum}>{stats.adoptedPetsCount}</Text>
                <Ionicons name="chevron-forward" size={16} color="#999999" />
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* QUICK ACTIONS */}
        <Text style={styles.sectionTitle}>Quick Actions</Text>

        <TouchableOpacity
          style={styles.actionRow}
          onPress={() => router.push('/admin/manage-users' as never)}
          activeOpacity={0.8}
        >
          <View style={[styles.actionIcon, styles.usersActionBg]}>
            <Ionicons name="people" size={19} color="#F3A04F" />
          </View>
          <View style={styles.actionText}>
            <Text style={styles.actionTitle}>Manage Users</Text>
            <Text style={styles.actionSubtitle}>
              View, edit, or remove users
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={21} color="#777777" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionRow}
          onPress={() => navigateToManagePets('All')}
          activeOpacity={0.8}
        >
          <View style={[styles.actionIcon, styles.petsActionBg]}>
            <Ionicons name="paw" size={18} color="#79B85A" />
          </View>
          <View style={styles.actionText}>
            <Text style={styles.actionTitle}>Manage Pet Listings</Text>
            <Text style={styles.actionSubtitle}>
              Add, update, or remove pets
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={21} color="#777777" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionRow}
          onPress={openReportsScreen}
          activeOpacity={0.8}
        >
          <View style={[styles.actionIcon, styles.reportsActionBg]}>
            <Ionicons name="alert-circle" size={20} color="#E65B50" />
          </View>
          <View style={styles.actionText}>
            <View style={styles.actionTitleRow}>
              <Text style={styles.actionTitle}>Reports</Text>
              {hasNewReports && (
                <View style={styles.newBadgePill}>
                  <Text style={styles.newBadgeText}>New</Text>
                </View>
              )}
            </View>
            <Text style={styles.actionSubtitle}>
              {hasNewReports
                ? `${stats.unseenReportsCount} new ${
                    stats.unseenReportsCount === 1
                      ? 'report or support request'
                      : 'reports & support requests'
                  }`
                : 'Manage pet listing reports and support requests'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={21} color="#777777" />
        </TouchableOpacity>
      </ScrollView>

      {/* PINNED BOTTOM BUTTON */}
      <View
        style={[
          styles.bottomFooter,
          { paddingBottom: Math.max(insets.bottom + 8, 16) },
        ]}
      >
        <TouchableOpacity
          style={styles.adoptButton}
          onPress={handleBrowseAsUser}
          activeOpacity={0.85}
        >
          <Text style={styles.adoptButtonText}>Browse App as a User</Text>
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
              >
                <Ionicons name="menu" size={27} color="#271209" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.menuContent}
              contentContainerStyle={styles.menuScrollContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.menuSectionTitle}>Admin Controls</Text>

              <MenuItem
                icon="shield-checkmark-outline"
                label="Admin Panel"
                active
                onPress={() => handleMenuNavigation('Admin Panel')}
              />

              <MenuItem
                icon="people-outline"
                label="Manage Users"
                onPress={() => handleMenuNavigation('Manage Users')}
              />

              <MenuItem
                icon="paw-outline"
                label="Manage Pet Listings"
                onPress={() => handleMenuNavigation('Manage Pet Listings')}
              />

              <MenuItem
                icon="flag-outline"
                label="Reports"
                badgeCount={stats.unseenReportsCount}
                onPress={() => handleMenuNavigation('Reports')}
              />

              <View style={styles.menuDivider} />

              <MenuItem
                icon="home-outline"
                label="Browse App as a User"
                onPress={() => handleMenuNavigation('Browse App as a User')}
              />

              <View style={styles.menuDivider} />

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
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  scrollContent: {
    paddingHorizontal: 10,
    paddingTop: 24,
    paddingBottom: 90,
  },

  // FIXED TOP HEADER CONTAINER
  headerContainer: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 25,
    paddingBottom: 0,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 0,
    marginBottom: -6,
  },

  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },

  logo: {
    width: 96,
    height: 96,
    marginLeft: -28,
  },

  brandTextGroup: {
    marginLeft: -16,
    justifyContent: 'center',
  },

  logoText: {
    fontFamily: 'GochiHand_400Regular',
    fontSize: 33,
    lineHeight: 35,
    color: '#FF9F4B',
  },

  brandSub: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 10,
    lineHeight: 13,
    color: '#777777',
    marginTop: -2,
  },

  menuButton: {
    padding: 5,
  },

  loaderContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 8,
  },

  loaderText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
  },

  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginBottom: 14,
  },

  greetingTextGroup: {
    flex: 1,
    paddingRight: 12,
  },

  greetingTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 21,
    lineHeight: 27,
    color: '#271209',
  },

  greetingSub: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    lineHeight: 17,
    color: '#777777',
    marginTop: 2,
  },

  pawHeaderCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 3,
  },

  statsLoader: {
    marginVertical: 28,
  },

  // 2x2 STAT CARDS
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },

  statCard: {
    width: '48.8%',
    minHeight: 104,
    backgroundColor: '#FFFFFF',
    borderRadius: 17,
    paddingHorizontal: 13,
    paddingTop: 13,
    paddingBottom: 10,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 3,
  },

  statIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },

  userIconBg: {
    backgroundColor: '#E3F0FF',
  },

  petIconBg: {
    backgroundColor: '#FFE5CC',
  },

  pendingIconBg: {
    backgroundColor: '#FFF7DF',
  },

  adoptedIconBg: {
    backgroundColor: '#E6F8D9',
  },

  statTitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#777777',
  },

  statBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },

  statNum: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 20,
    color: '#271209',
  },

  // QUICK ACTION ROWS
  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
    marginTop: 6,
    marginBottom: 8,
    paddingHorizontal: 13,
  },

  actionRow: {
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

  actionIcon: {
    width: 34,
    height: 34,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  usersActionBg: {
    backgroundColor: '#FFE5CC',
  },

  petsActionBg: {
    backgroundColor: '#E6F8D9',
  },

  reportsActionBg: {
    backgroundColor: '#FFE0DC',
  },

  actionText: {
    flex: 1,
    gap: 1,
  },

  actionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  actionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
  },

  newBadgePill: {
    backgroundColor: '#E65B50',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 12,
  },

  newBadgeText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 9.5,
    color: '#FFFFFF',
  },

  actionSubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
  },

  // PINNED BOTTOM FOOTER
  bottomFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 17,
    paddingTop: 10,
    zIndex: 5,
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

  adoptButtonText: {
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

  menuBadgePill: {
    marginLeft: 'auto',
    backgroundColor: '#E65B50',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 12,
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