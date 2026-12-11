import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../context/AuthContext';
import { logoutUser } from '../services/authService';
import {
  supabase,
  type AdoptionRequest,
  type PetListing,
  type UserProfile,
} from '../services/supabase';
import { PetStatusBadge } from './my-adoption-requests';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

interface EnrichedReceivedRequest extends AdoptionRequest {
  pet?: PetListing;
  adopter?: UserProfile;
}

const MENU_ROUTES: Record<string, string> = {
  Home: '/home',
  Favorites: '/favorites',
  Messages: '/messages',
  Notifications: '/notification',
  'My Adoption Requests': '/my-adoption-requests',
  'My Pet Listings': '/my-pet-listings',
  'Adoption Management': '/adoption-management',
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

function getApplicantName(req: EnrichedReceivedRequest): string {
  const fromRequest = `${req.first_name ?? ''} ${req.last_name ?? ''}`.trim();
  if (fromRequest) return fromRequest;
  if (req.adopter?.full_name?.trim()) return req.adopter.full_name.trim();
  const fromProfile =
    `${req.adopter?.first_name ?? ''} ${req.adopter?.last_name ?? ''}`.trim();
  return fromProfile || 'Applicant';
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

export default function AdoptionManagementScreen() {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser } = useAuth();
  const currentUserId = (profile?.id || firebaseUser?.uid || '').trim();

  const [requests, setRequests] = useState<EnrichedReceivedRequest[]>([]);
  const [seenRequestIds, setSeenRequestIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] =
    useState<EnrichedReceivedRequest | null>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);

  const menuSlide = useRef(new Animated.Value(270)).current;

  const seenStorageKey = currentUserId
    ? `${SEEN_ADOPTION_REQUESTS_KEY}_${currentUserId}`
    : '';

  const loadSeenRequestIds = useCallback(async (): Promise<string[]> => {
    if (!seenStorageKey) {
      setSeenRequestIds([]);
      return [];
    }

    try {
      const raw = await AsyncStorage.getItem(seenStorageKey);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      const validIds = Array.isArray(parsed) ? parsed.map(String) : [];
      setSeenRequestIds(validIds);
      return validIds;
    } catch {
      setSeenRequestIds([]);
      return [];
    }
  }, [seenStorageKey]);

  const markRequestAsSeen = useCallback(
    async (requestId: string) => {
      if (!requestId) return;
      const cleanId = String(requestId);
      setSeenRequestIds((prev) => {
        if (prev.includes(cleanId)) return prev;
        const next = [...prev, cleanId];
        if (seenStorageKey) {
          void AsyncStorage.setItem(seenStorageKey, JSON.stringify(next));
        }
        return next;
      });
    },
    [seenStorageKey]
  );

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

  const loadReceivedRequests = useCallback(async () => {
    if (!currentUserId) {
      setRequests([]);
      setSeenRequestIds([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const currentSeenIds = await loadSeenRequestIds();

      const { data: reqData, error } = await supabase
        .from('adoption_requests')
        .select('*')
        .eq('owner_id', currentUserId)
        .order('created_at', { ascending: false });

      if (error || !reqData) {
        if (error) {
          console.error(
            'Error loading received adoption requests:',
            error.message
          );
        }
        setRequests([]);
        return;
      }

      const activeIds = new Set(reqData.map((r: any) => String(r.id)));
      const prunedSeenIds = currentSeenIds.filter((id) => activeIds.has(id));
      if (prunedSeenIds.length !== currentSeenIds.length && seenStorageKey) {
        setSeenRequestIds(prunedSeenIds);
        await AsyncStorage.setItem(
          seenStorageKey,
          JSON.stringify(prunedSeenIds)
        );
      }

      const petIds = Array.from(
        new Set(reqData.map((r: any) => r.pet_id).filter(Boolean))
      );
      let petMap: Record<string, PetListing> = {};

      if (petIds.length > 0) {
        const { data: petsData } = await supabase
          .from('pets')
          .select('*')
          .in('id', petIds);

        if (petsData) {
          petMap = Object.fromEntries(
            (petsData as PetListing[]).map((p) => [p.id, p])
          );
        }
      }

      const adopterIds = Array.from(
        new Set(reqData.map((r: any) => r.adopter_id).filter(Boolean))
      );
      let adopterMap: Record<string, UserProfile> = {};

      if (adopterIds.length > 0) {
        const { data: adoptersData } = await supabase
          .from('profiles')
          .select('*')
          .in('id', adopterIds);

        if (adoptersData) {
          adopterMap = Object.fromEntries(
            (adoptersData as UserProfile[]).map((u) => [u.id, u])
          );
        }
      }

      setRequests(
        reqData.map((r: any) => ({
          ...(r as AdoptionRequest),
          pet: petMap[r.pet_id],
          adopter: r.adopter_id ? adopterMap[r.adopter_id] : undefined,
        }))
      );
    } catch (err) {
      console.error('Unexpected error loading received adoption requests:', err);
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [currentUserId, loadSeenRequestIds, seenStorageKey]);

  useFocusEffect(
    useCallback(() => {
      void loadReceivedRequests();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
    }, [
      loadReceivedRequests,
      fetchNotificationCount,
      fetchUnseenMessageCount,
    ])
  );

  useEffect(() => {
    if (!currentUserId) return;

    const channelName = `adoption_management_realtime:${currentUserId}:${Date.now()}`;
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
            String(row.user_id ?? '').trim() === String(currentUserId).trim()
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
            String(row.owner_id ?? '').trim() === String(currentUserId).trim()
          ) {
            void loadReceivedRequests();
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
    loadReceivedRequests,
  ]);

  // Only unseen Pending requests count toward the badge; default is 0 when none exist
  const unreviewedAdoptionCount = requests.filter(
    (req) =>
      req.status === 'Pending' && !seenRequestIds.includes(String(req.id))
  ).length;

  const handleOpenReviewRequest = (req: EnrichedReceivedRequest) => {
    void markRequestAsSeen(String(req.id));
    setSelectedRequest(req);
  };

  // SIDE MENU ANIMATION
  const openMenu = () => {
    setIsMenuVisible(true);
    void fetchUnseenMessageCount();
    void fetchNotificationCount();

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
                setNotificationCount(0);
                setUnseenMessageCount(0);
                setSeenRequestIds([]);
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
        ]);
        return;
      }

      if (item === 'Adoption Management') {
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

  const handleDecision = (
    req: EnrichedReceivedRequest,
    decision: 'Approved' | 'Rejected'
  ) => {
    const petName = req.pet?.name || 'this pet';
    const adopterName = getApplicantName(req);

    Alert.alert(
      `${decision === 'Approved' ? 'Approve' : 'Reject'} Request`,
      decision === 'Approved'
        ? `Approve ${adopterName}'s adoption request for ${petName}?`
        : `Reject ${adopterName}'s adoption request for ${petName}?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: decision === 'Approved' ? 'Approve' : 'Reject',
          style: decision === 'Approved' ? 'default' : 'destructive',
          onPress: async () => {
            setActionBusyId(req.id);
            try {
              await markRequestAsSeen(String(req.id));

              const { error: reqErr } = await supabase
                .from('adoption_requests')
                .update({ status: decision })
                .eq('id', req.id);

              if (reqErr) throw reqErr;

              const nextPetStatus =
                decision === 'Approved' ? 'Adopted' : 'Available';
              await supabase
                .from('pets')
                .update({
                  status: nextPetStatus,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', req.pet_id);

              setSelectedRequest(null);
              Alert.alert(
                `Request ${decision}`,
                decision === 'Approved'
                  ? `Marked ${petName} as Adopted.`
                  : 'Request rejected and listing set back to Available.'
              );
              await loadReceivedRequests();
            } catch (err: any) {
              Alert.alert(
                'Action Failed',
                err?.message || 'Could not update request.'
              );
            } finally {
              setActionBusyId(null);
            }
          },
        },
      ]
    );
  };

  const rawDetails = selectedRequest
    ? (Object.entries(selectedRequest).filter(
        ([key]) =>
          ![
            'id',
            'pet_id',
            'adopter_id',
            'owner_id',
            'status',
            'created_at',
            'updated_at',
            'pet',
            'adopter',
          ].includes(key)
      ) as [string, unknown][])
    : [];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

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

          <Text style={styles.headerTitle}>Adoption Management</Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 30 + insets.bottom },
        ]}
      >
        {loading ? (
          <ActivityIndicator
            size="large"
            color="#FF9F4B"
            style={{ marginTop: 40 }}
          />
        ) : requests.length > 0 ? (
          requests.map((req) => {
            const pet = req.pet;
            const petName = pet?.name || 'Pet Listing';
            const breed = pet?.breed || 'Mixed Breed';
            const gender = pet?.gender || 'Unspecified';
            const age = pet?.age || 'Unspecified';
            const badgeStatus =
              req.status === 'Approved'
                ? 'Adopted'
                : req.status || pet?.status || 'Pending';
            const adopterDisplayName = getApplicantName(req);

            return (
              <View key={req.id} style={styles.requestCard}>
                {pet?.image_url ? (
                  <Image
                    source={{ uri: pet.image_url }}
                    style={styles.petImage}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.petImagePlaceholder}>
                    <Ionicons name="paw-outline" size={32} color="#FF9F4B" />
                  </View>
                )}

                <View style={styles.petDetails}>
                  <TouchableOpacity
                    onPress={() =>
                      router.push({
                        pathname: '/pet-profile' as never,
                        params: { petId: req.pet_id },
                      })
                    }
                    activeOpacity={0.75}
                  >
                    <Text style={styles.petName}>{petName}</Text>
                  </TouchableOpacity>

                  <Text style={styles.petBreed} numberOfLines={2}>
                    {breed}
                  </Text>

                  <View style={styles.petTags}>
                    <View style={styles.petTag}>
                      <Text style={styles.petTagText}>{gender}</Text>
                    </View>

                    <View style={styles.petTag}>
                      <Text style={styles.petTagText}>{age}</Text>
                    </View>
                  </View>

                  <PetStatusBadge status={badgeStatus} />

                  <Text style={styles.metaLine} numberOfLines={1}>
                    {`From: ${adopterDisplayName}`}
                  </Text>

                  {req.status === 'Pending' ? (
                    <TouchableOpacity
                      style={styles.requestButton}
                      onPress={() => handleOpenReviewRequest(req)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.requestButtonText}>
                        Review Request
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={styles.requestButton}
                      onPress={() =>
                        router.push({
                          pathname: '/pet-profile' as never,
                          params: { petId: req.pet_id },
                        })
                      }
                      activeOpacity={0.8}
                    >
                      <Text style={styles.requestButtonText}>View Pet</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="paw-outline" size={42} color="#FF9F4B" />

            <Text style={styles.emptyTitle}>
              No received adoption requests
            </Text>

            <Text style={styles.emptyDescription}>
              Requests from other users for your listed pets will appear here.
            </Text>
          </View>
        )}
      </ScrollView>

      {/* REVIEW REQUEST MODAL */}
      <Modal
        visible={Boolean(selectedRequest)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedRequest(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { marginBottom: Math.max(insets.bottom, 16) },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Review Adoption Request</Text>
              <TouchableOpacity
                onPress={() => setSelectedRequest(null)}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={22} color="#271209" />
              </TouchableOpacity>
            </View>

            {selectedRequest && (
              <ScrollView
                style={styles.modalScroll}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalPetLabel}>
                  {`Pet: ${selectedRequest.pet?.name || 'Pet Listing'}`}
                </Text>
                <Text style={styles.modalApplicantLabel}>
                  {`Applicant: ${getApplicantName(selectedRequest)}`}
                </Text>

                {rawDetails
                  .filter(
                    ([, val]) =>
                      val !== null &&
                      val !== undefined &&
                      String(val).trim() !== ''
                  )
                  .map(([key, val]) => (
                    <View key={key} style={styles.detailRow}>
                      <Text style={styles.detailKey}>
                        {key.replace(/_/g, ' ')}
                      </Text>
                      <Text style={styles.detailValue}>
                        {typeof val === 'boolean'
                          ? val
                            ? 'Yes'
                            : 'No'
                          : String(val)}
                      </Text>
                    </View>
                  ))}
              </ScrollView>
            )}

            {selectedRequest && (
              <View style={styles.decisionRow}>
                <TouchableOpacity
                  style={styles.rejectButton}
                  onPress={() => handleDecision(selectedRequest, 'Rejected')}
                  disabled={actionBusyId === selectedRequest.id}
                  activeOpacity={0.8}
                >
                  <Text style={styles.rejectButtonText}>Reject</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.approveButton}
                  onPress={() => handleDecision(selectedRequest, 'Approved')}
                  disabled={actionBusyId === selectedRequest.id}
                  activeOpacity={0.8}
                >
                  {actionBusyId === selectedRequest.id ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.approveButtonText}>Approve</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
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
                active
                badgeCount={unreviewedAdoptionCount}
                onPress={() => handleMenuNavigation('Adoption Management')}
              />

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
    marginLeft: 8,
    color: '#271209',
    fontSize: 18,
    fontFamily: 'Poppins_700Bold',
  },

  scrollContent: {
    paddingHorizontal: 17,
    paddingTop: 38,
    gap: 22,
  },

  requestCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 9,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },

  petImage: {
    width: 140,
    height: 150,
    borderRadius: 13,
    backgroundColor: '#E5E5E5',
    flexShrink: 0,
    marginTop: 10,
  },

  petImagePlaceholder: {
    width: 140,
    height: 150,
    borderRadius: 13,
    backgroundColor: '#FFF3E6',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: 10,
  },

  petDetails: {
    flex: 1,
    minWidth: 0,
    paddingLeft: 11,
    paddingRight: 1,
    paddingTop: 2,
    alignItems: 'flex-start',
  },

  petName: {
    color: '#271209',
    fontSize: 18,
    fontFamily: 'Poppins_700Bold',
  },

  petBreed: {
    width: '100%',
    marginTop: 2,
    color: '#777777',
    fontSize: 12,
    fontFamily: 'Poppins_400Regular',
  },

  petTags: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 7,
  },

  petTag: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 20,
    backgroundColor: '#93CC65',
  },

  petTagText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: 'Poppins_500Medium',
  },

  metaLine: {
    width: '100%',
    marginTop: 6,
    color: '#777777',
    fontSize: 10,
    fontFamily: 'Poppins_400Regular',
  },

  requestButton: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#FF9F4B',
  },

  requestButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Poppins_500Medium',
  },

  decisionRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },

  rejectButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#E65B50',
  },

  rejectButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Poppins_600SemiBold',
  },

  approveButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#FF9F4B',
  },

  approveButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'Poppins_600SemiBold',
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },

  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    maxHeight: '80%',
  },

  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },

  modalTitle: {
    color: '#271209',
    fontSize: 16,
    fontFamily: 'Poppins_700Bold',
  },

  modalScroll: {
    maxHeight: 340,
  },

  modalPetLabel: {
    color: '#271209',
    fontSize: 13,
    fontFamily: 'Poppins_600SemiBold',
  },

  modalApplicantLabel: {
    marginTop: 2,
    marginBottom: 10,
    color: '#777777',
    fontSize: 12,
    fontFamily: 'Poppins_400Regular',
  },

  detailRow: {
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: '#F3F3F3',
  },

  detailKey: {
    color: '#888888',
    fontSize: 10.5,
    fontFamily: 'Poppins_500Medium',
    textTransform: 'capitalize',
  },

  detailValue: {
    marginTop: 2,
    color: '#271209',
    fontSize: 12,
    fontFamily: 'Poppins_400Regular',
  },

  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 25,
    paddingVertical: 45,
  },

  emptyTitle: {
    marginTop: 12,
    color: '#271209',
    fontSize: 14,
    fontFamily: 'Poppins_700Bold',
    textAlign: 'center',
  },

  emptyDescription: {
    marginTop: 5,
    color: '#777777',
    fontSize: 11,
    textAlign: 'center',
    fontFamily: 'Poppins_400Regular',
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