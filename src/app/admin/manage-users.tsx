import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Image,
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
import { supabase, type UserProfile } from '../../services/supabase';

const ADMIN_MENU_ROUTES: Record<string, string> = {
  'Admin Panel': '/admin',
  'Manage Users': '/admin/manage-users',
  'Manage Pet Listings': '/admin/manage-pets',
  Reports: '/admin/reports',
};

const isUnspecified = (value?: string | null) => {
  if (!value) return true;
  const trimmed = value.trim();
  return !trimmed || ['Not specified', 'Pet Owner', '--', 'N/A'].includes(trimmed);
};

const formatCityOnly = (value?: string | null) => {
  if (isUnspecified(value)) return 'Location not set';
  const parts = value!
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) return 'Location not set';

  const cityPart = parts.find((part) => /\bcity\b/i.test(part));
  if (cityPart) return cityPart;

  const withoutCountry = parts.filter((part) => !/^philippines$/i.test(part));
  if (withoutCountry.length >= 3) {
    return withoutCountry[withoutCountry.length - 2];
  }
  return withoutCountry[0] || 'Location not set';
};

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

export default function ManageUsersScreen() {
  const insets = useSafeAreaInsets();
  const { profile: currentAdmin, setAdminBrowseAsUser } = useAuth();

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // ADMIN SIDE MENU STATE
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const isAnimatingMenuRef = useRef(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && data) {
        setUsers(data as UserProfile[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadUsers();
    }, [loadUsers])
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
      if (item === 'Manage Users') {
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
        ]);
        return;
      }

      const route = ADMIN_MENU_ROUTES[item];
      if (route) {
        router.push(route as never);
      }
    });
  };

  const toggleRole = async (target: UserProfile) => {
    if (target.id === currentAdmin?.id) {
      Alert.alert('Action Blocked', 'You cannot change your own admin role.');
      return;
    }

    const nextRole = target.role === 'admin' ? 'user' : 'admin';
    const { error } = await supabase
      .from('profiles')
      .update({ role: nextRole, updated_at: new Date().toISOString() })
      .eq('id', target.id);

    if (error) {
      Alert.alert('Update Failed', error.message);
      return;
    }

    setUsers((prev) =>
      prev.map((u) => (u.id === target.id ? { ...u, role: nextRole } : u))
    );
  };

  const toggleSuspend = async (target: UserProfile) => {
    if (target.id === currentAdmin?.id) {
      Alert.alert('Action Blocked', 'You cannot suspend your own account.');
      return;
    }

    const nextSuspended = !target.is_suspended;
    const { error } = await supabase
      .from('profiles')
      .update({
        is_suspended: nextSuspended,
        updated_at: new Date().toISOString(),
      })
      .eq('id', target.id);

    if (error) {
      Alert.alert('Update Failed', error.message);
      return;
    }

    setUsers((prev) =>
      prev.map((u) =>
        u.id === target.id ? { ...u, is_suspended: nextSuspended } : u
      )
    );
  };

  const visibleUsers = users.filter((u) => {
    const q = search.trim().toLowerCase();
    const city = formatCityOnly(u.location).toLowerCase();
    return (
      !q ||
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      city.includes(q) ||
      (u.location || '').toLowerCase().includes(q)
    );
  });

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      {/* TOP HEADER CARD */}
      <View style={[styles.headerContainer, { paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={23} color="#271209" />
          </TouchableOpacity>

          <Text style={styles.headerTitle} numberOfLines={1}>
            Manage Users
          </Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open admin menu"
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>

        {/* SEARCH BAR */}
        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search name, email, or city..."
            placeholderTextColor="#999999"
            value={search}
            onChangeText={setSearch}
          />

          <TouchableOpacity
            style={styles.searchButton}
            onPress={() => setSearch((prev) => prev.trim())}
            activeOpacity={0.8}
          >
            <Ionicons name="search" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.loaderContainer}>
          <ActivityIndicator size="large" color="#FF9F4B" />
          <Text style={styles.loaderText}>Loading users...</Text>
        </View>
      ) : (
        <FlatList
          data={visibleUsers}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: 28 + insets.bottom },
          ]}
          ListHeaderComponent={
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Users</Text>
              <Text style={styles.userCount}>{visibleUsers.length} users</Text>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Ionicons name="people-outline" size={34} color="#FF9F4B" />
              <Text style={styles.emptyTitle}>No users found</Text>
              <Text style={styles.emptySubtitle}>
                Try searching for another name, email, or city.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isSelf = item.id === currentAdmin?.id;
            const userCity = formatCityOnly(item.location);

            return (
              <View style={styles.card}>
                <View style={styles.topRow}>
                  <View style={styles.avatar}>
                    {item.avatar_url ? (
                      <Image
                        source={{ uri: item.avatar_url }}
                        style={styles.avatarImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <Ionicons name="person" size={24} color="#FFFFFF" />
                    )}
                  </View>

                  <View style={styles.infoGroup}>
                    <View style={styles.nameAndBadgesRow}>
                      <Text style={styles.name} numberOfLines={1}>
                        {item.full_name}
                      </Text>

                      <View style={styles.badges}>
                        {isSelf && (
                          <View style={[styles.badge, styles.youBadge]}>
                            <Text style={styles.badgeText}>You</Text>
                          </View>
                        )}

                        <View
                          style={[
                            styles.badge,
                            item.role === 'admin'
                              ? styles.adminBadge
                              : styles.userBadge,
                          ]}
                        >
                          <Text style={styles.badgeText}>
                            {item.role === 'admin' ? 'Admin' : 'User'}
                          </Text>
                        </View>

                        {item.is_suspended && (
                          <View style={[styles.badge, styles.suspendedBadge]}>
                            <Text style={styles.badgeText}>Suspended</Text>
                          </View>
                        )}
                      </View>
                    </View>

                    <Text style={styles.email} numberOfLines={1}>
                      {item.email}
                    </Text>

                    <View style={styles.metaRow}>
                      <Ionicons
                        name="location-outline"
                        size={13}
                        color="#777777"
                      />
                      <Text style={styles.loc} numberOfLines={1}>
                        {userCity}
                      </Text>
                      {item.gender ? (
                        <Text style={styles.loc}>• {item.gender}</Text>
                      ) : null}
                    </View>
                  </View>
                </View>

                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={[styles.roleBtn, isSelf && styles.disabledBtn]}
                    onPress={() => toggleRole(item)}
                    disabled={isSelf}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.roleBtnText}>
                      {item.role === 'admin' ? 'Demote to User' : 'Make Admin'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.suspendBtn,
                      item.is_suspended && styles.unsuspendBtn,
                      isSelf && styles.disabledBtn,
                    ]}
                    onPress={() => toggleSuspend(item)}
                    disabled={isSelf}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.suspendBtnText}>
                      {item.is_suspended ? 'Unsuspend' : 'Suspend'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
      )}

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
                onPress={() => handleMenuNavigation('Admin Panel')}
              />

              <MenuItem
                icon="people-outline"
                label="Manage Users"
                active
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
                onPress={() => handleMenuNavigation('Reports')}
              />

              <View style={styles.menuDivider} />

              <Text style={styles.menuSectionTitle}>Member Mode</Text>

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

  headerContainer: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 18,
    paddingBottom: 16,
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
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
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
    fontSize: 20,
    color: '#271209',
    marginLeft: 8,
  },

  searchContainer: {
    height: 48,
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

  searchButton: {
    width: 38,
    height: 38,
    borderRadius: 20,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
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

  listContent: {
    paddingHorizontal: 10,
    paddingTop: 12,
  },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 13,
    marginBottom: 8,
  },

  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
  },

  userCount: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
  },

  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingVertical: 32,
    paddingHorizontal: 20,
    marginTop: 8,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },

  emptyTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
    marginTop: 10,
  },

  emptySubtitle: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
    marginTop: 3,
    textAlign: 'center',
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 13,
    marginBottom: 10,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#DCD9D9',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },

  avatarImage: {
    width: '100%',
    height: '100%',
  },

  infoGroup: {
    flex: 1,
    minWidth: 0,
  },

  nameAndBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },

  name: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
    flex: 1,
  },

  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },

  badge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 20,
  },

  youBadge: {
    backgroundColor: '#93CC65',
  },

  adminBadge: {
    backgroundColor: '#FF9F4B',
  },

  userBadge: {
    backgroundColor: '#56A5FB',
  },

  suspendedBadge: {
    backgroundColor: '#E65B50',
  },

  badgeText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 10,
    color: '#FFFFFF',
  },

  email: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11.5,
    color: '#777777',
    marginTop: 2,
  },

  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },

  loc: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10.5,
    color: '#777777',
    flexShrink: 1,
  },

  btnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F2F2F2',
  },

  roleBtn: {
    flex: 1,
    backgroundColor: '#FF9F4B',
    borderRadius: 20,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },

  roleBtnText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  suspendBtn: {
    flex: 1,
    backgroundColor: '#E65B50',
    borderRadius: 20,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },

  unsuspendBtn: {
    backgroundColor: '#93CC65',
  },

  suspendBtnText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11.5,
    color: '#FFFFFF',
  },

  disabledBtn: {
    opacity: 0.45,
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