import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { logoutUser } from '../services/authService';

interface TopBarProps {
  title?: string;
  showBack?: boolean;
  showLogo?: boolean;
  onBackPress?: () => void;
  rightElement?: React.ReactNode;
}

export function TopBar({
  title,
  showBack = false,
  showLogo = false,
  onBackPress,
  rightElement,
}: TopBarProps) {
  const router = useRouter();
  const { isAdmin } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  const navigateFromDrawer = (route: string) => {
    setMenuOpen(false);
    router.push(route as never);
  };

  const handleLogout = async () => {
    setMenuOpen(false);
    await logoutUser();
    router.replace('/login' as never);
  };

  return (
    <>
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          {showBack && (
            <TouchableOpacity
              onPress={() => (onBackPress ? onBackPress() : router.back())}
              style={styles.iconBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="arrow-back" size={22} color="#1F2937" />
            </TouchableOpacity>
          )}
          {showLogo ? (
            <View style={styles.brandRow}>
              <View style={styles.brandBadge}>
                <Ionicons name="paw" size={18} color="#F59E42" />
              </View>
              <Text style={styles.brandTitle}>PawLink</Text>
            </View>
          ) : (
            <Text style={styles.screenTitle} numberOfLines={1}>
              {title}
            </Text>
          )}
        </View>

        <View style={styles.topBarRight}>
          {rightElement}
          <TouchableOpacity
            onPress={() => setMenuOpen(true)}
            style={styles.iconBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="menu" size={24} color="#1F2937" />
          </TouchableOpacity>
        </View>
      </View>

      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <View style={styles.drawerOverlay}>
          <Pressable
            style={styles.drawerBackdrop}
            onPress={() => setMenuOpen(false)}
          />
          <View style={styles.drawerCard}>
            <View style={styles.drawerHeader}>
              <TouchableOpacity
                onPress={() => setMenuOpen(false)}
                style={styles.iconBtn}
              >
                <Ionicons name="menu" size={26} color="#111827" />
              </TouchableOpacity>
            </View>

            <Text style={styles.drawerSectionLabel}>Main Menu</Text>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/home')}
            >
              <Ionicons name="home-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Home</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/favorites')}
            >
              <Ionicons name="heart-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Favorites</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/messages')}
            >
              <Ionicons name="mail-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Messages</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/notifications')}
            >
              <Ionicons name="notifications-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Notifications</Text>
            </TouchableOpacity>

            <View style={styles.drawerDivider} />

            <Text style={styles.drawerSectionLabel}>My Activities</Text>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/my-adoption-requests')}
            >
              <Ionicons name="document-text-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>My Adoption Requests</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/my-pet-listings')}
            >
              <Ionicons name="add-circle-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>My Pet Listings</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/my-adoption-requests')}
            >
              <Ionicons name="paw-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Adoption Management</Text>
            </TouchableOpacity>

            {isAdmin && (
              <TouchableOpacity
                style={styles.drawerItem}
                onPress={() => navigateFromDrawer('/admin')}
              >
                <Ionicons name="shield-checkmark-outline" size={20} color="#EA7A24" />
                <Text
                  style={[
                    styles.drawerItemText,
                    styles.adminDrawerItemText,
                  ]}
                >
                  Admin Panel
                </Text>
              </TouchableOpacity>
            )}

            <View style={styles.drawerDivider} />

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/profile')}
            >
              <Ionicons name="person-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>My Profile</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/edit-profile')}
            >
              <Ionicons name="settings-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Settings</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => navigateFromDrawer('/help-support')}
            >
              <Ionicons name="help-circle-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Help & Support</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.drawerItem} onPress={handleLogout}>
              <Ionicons name="log-out-outline" size={20} color="#374151" />
              <Text style={styles.drawerItemText}>Log Out</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

export function BottomNavBar() {
  const router = useRouter();
  const pathname = usePathname();

  const isActive = (route: string) => pathname === route;

  return (
    <View style={styles.bottomNavWrapper}>
      <View style={styles.bottomNav}>
        <TouchableOpacity
          style={styles.navBtn}
          onPress={() => router.push('/home' as never)}
        >
          <Ionicons
            name={isActive('/home') ? 'home' : 'home-outline'}
            size={23}
            color={isActive('/home') ? '#F59E42' : '#4B5563'}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navBtn}
          onPress={() => router.push('/favorites' as never)}
        >
          <Ionicons
            name={isActive('/favorites') ? 'heart' : 'heart-outline'}
            size={23}
            color={isActive('/favorites') ? '#F59E42' : '#4B5563'}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.centerPlusBtn}
          onPress={() => router.push('/add-pet' as never)}
        >
          <Ionicons name="add" size={28} color="#FFFFFF" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navBtn}
          onPress={() => router.push('/messages' as never)}
        >
          <Ionicons
            name={isActive('/messages') ? 'mail' : 'mail-outline'}
            size={23}
            color={isActive('/messages') ? '#F59E42' : '#4B5563'}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navBtn}
          onPress={() => router.push('/profile' as never)}
        >
          <Ionicons
            name={isActive('/profile') ? 'person' : 'person-outline'}
            size={23}
            color={isActive('/profile') ? '#F59E42' : '#4B5563'}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    padding: 4,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandBadge: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#FFF3E4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 22,
    color: '#F59E42',
    letterSpacing: 0.3,
  },
  screenTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 20,
    color: '#F59E42',
  },
  drawerOverlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  drawerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  drawerCard: {
    width: 270,
    backgroundColor: '#FFFFFF',
    paddingTop: 44,
    paddingHorizontal: 22,
    paddingBottom: 24,
    borderTopLeftRadius: 28,
    borderBottomLeftRadius: 28,
    elevation: 10,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  drawerSectionLabel: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 17,
    color: '#F59E42',
    marginTop: 6,
    marginBottom: 10,
  },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },
  drawerItemText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 13.5,
    color: '#374151',
  },
  adminDrawerItemText: {
    fontFamily: 'Poppins_700Bold',
    color: '#EA7A24',
  },
  drawerDivider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginVertical: 12,
  },
  bottomNavWrapper: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    paddingTop: 6,
    backgroundColor: 'transparent',
  },
  bottomNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 6,
  },
  navBtn: {
    padding: 6,
  },
  centerPlusBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F59E42',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
});