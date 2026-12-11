import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  PanResponder,
  RefreshControl,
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
import { auth } from '../services/firebaseConfig';
import { NotificationType, supabase } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

type NotificationItem = {
  id: string;
  title: string;
  body: string;
  type: NotificationType;
  is_read: boolean;
  created_at: string;
  route?: string | null;
  pet_id?: string | null;
};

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

const TYPE_META: Record<
  NotificationType,
  {
    icon: keyof typeof Ionicons.glyphMap;
    badgeBg: string;
    iconColor: string;
  }
> = {
  adoption_request: {
    icon: 'document-text-outline',
    badgeBg: '#FFF3E4',
    iconColor: '#FF9F4B',
  },
  adoption_approved: {
    icon: 'checkmark-circle-outline',
    badgeBg: '#EEF8E6',
    iconColor: '#7BB847',
  },
  adoption_declined: {
    icon: 'close-circle-outline',
    badgeBg: '#FFE8E6',
    iconColor: '#E65B50',
  },
  message: {
    icon: 'chatbubble-ellipses-outline',
    badgeBg: '#EBF4FF',
    iconColor: '#56A5FB',
  },
  listing: {
    icon: 'paw-outline',
    badgeBg: '#FFF3E4',
    iconColor: '#FF9F4B',
  },
  system: {
    icon: 'notifications-outline',
    badgeBg: '#FFF3E4',
    iconColor: '#FF9F4B',
  },
};

const DELETE_ACTION_WIDTH = 68;
const SWIPE_OPEN_THRESHOLD = -24;
const SWIPE_SETTLE_GUARD_MS = 300;

function formatRelativeTime(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) return 'Just now';

  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return 'Just now';

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return new Date(isoDate).toLocaleDateString();
}

function SwipeableNotificationRow({
  item,
  meta,
  isOpen,
  onOpenRow,
  onCloseRow,
  onPressItem,
  onDeleteItem,
}: {
  item: NotificationItem;
  meta: {
    icon: keyof typeof Ionicons.glyphMap;
    badgeBg: string;
    iconColor: string;
  };
  isOpen: boolean;
  onOpenRow: (id: string) => void;
  onCloseRow: () => void;
  onPressItem: (item: NotificationItem) => void;
  onDeleteItem: (item: NotificationItem) => void;
}) {
  const translateX = useRef(new Animated.Value(0)).current;
  const currentOffsetRef = useRef(0);
  const lastSwipeEndAtRef = useRef(0);
  const [isRevealed, setIsRevealed] = useState(false);

  const rightCornerRadius = translateX.interpolate({
    inputRange: [-20, 0],
    outputRange: [0, 20],
    extrapolate: 'clamp',
  });

  useEffect(() => {
    if (!isOpen) {
      currentOffsetRef.current = 0;
      Animated.spring(translateX, {
        toValue: 0,
        useNativeDriver: false,
        damping: 18,
        stiffness: 260,
        mass: 0.8,
      }).start(({ finished }) => {
        if (finished) {
          setIsRevealed(false);
        }
      });
    }
  }, [isOpen, translateX]);

  const animateTo = useCallback(
    (toValue: number, after?: () => void) => {
      currentOffsetRef.current = toValue;
      Animated.spring(translateX, {
        toValue,
        useNativeDriver: false,
        damping: 18,
        stiffness: 260,
        mass: 0.8,
      }).start(({ finished }) => {
        if (toValue === 0 && finished) {
          setIsRevealed(false);
        } else if (toValue < 0) {
          setIsRevealed(true);
        }
        if (finished) {
          after?.();
        }
      });
    },
    [translateX]
  );

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dx) > 3 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
      onPanResponderGrant: () => {
        onOpenRow(item.id);
      },
      onPanResponderMove: (_, gestureState) => {
        lastSwipeEndAtRef.current = Date.now();
        const nextX = Math.min(
          0,
          Math.max(
            -DELETE_ACTION_WIDTH,
            currentOffsetRef.current + gestureState.dx
          )
        );
        if (nextX < -3) {
          setIsRevealed(true);
        }
        translateX.setValue(nextX);
      },
      onPanResponderRelease: (_, gestureState) => {
        lastSwipeEndAtRef.current = Date.now();
        const finalX = currentOffsetRef.current + gestureState.dx;
        if (finalX < SWIPE_OPEN_THRESHOLD || gestureState.vx < -0.45) {
          animateTo(-DELETE_ACTION_WIDTH);
        } else {
          animateTo(0, onCloseRow);
        }
      },
      onPanResponderTerminate: () => {
        lastSwipeEndAtRef.current = Date.now();
        const shouldStayOpen = currentOffsetRef.current < SWIPE_OPEN_THRESHOLD;
        animateTo(shouldStayOpen ? -DELETE_ACTION_WIDTH : 0, () => {
          if (!shouldStayOpen) {
            onCloseRow();
          }
        });
      },
    })
  ).current;

  const handleDeletePress = () => {
    if (Date.now() - lastSwipeEndAtRef.current < SWIPE_SETTLE_GUARD_MS) {
      return;
    }
    if (!isOpen && currentOffsetRef.current > SWIPE_OPEN_THRESHOLD) {
      return;
    }
    onDeleteItem(item);
  };

  const handleRowPress = () => {
    if (Date.now() - lastSwipeEndAtRef.current < SWIPE_SETTLE_GUARD_MS) {
      return;
    }
    if (currentOffsetRef.current < -8) {
      animateTo(0, onCloseRow);
      return;
    }
    onPressItem(item);
  };

  return (
    <View style={styles.swipeRowWrapper}>
      {isRevealed && (
        <View style={styles.deleteActionBackdrop}>
          <TouchableOpacity
            style={styles.deleteActionButton}
            onPress={handleDeletePress}
            activeOpacity={0.8}
          >
            <Ionicons name="trash-outline" size={19} color="#FFFFFF" />
            <Text style={styles.deleteActionText}>Delete</Text>
          </TouchableOpacity>
        </View>
      )}

      <Animated.View
        style={[
          styles.slidingCardShell,
          {
            transform: [{ translateX }],
            borderTopRightRadius: rightCornerRadius,
            borderBottomRightRadius: rightCornerRadius,
          },
        ]}
        {...panResponder.panHandlers}
      >
        <TouchableOpacity
          style={[
            styles.notificationContainer,
            !item.is_read && styles.unreadContainer,
          ]}
          onPress={handleRowPress}
          activeOpacity={0.85}
        >
          <View
            style={[
              styles.iconCircle,
              { backgroundColor: meta.badgeBg },
            ]}
          >
            <Ionicons
              name={meta.icon}
              size={21}
              color={meta.iconColor}
            />
          </View>

          <View style={styles.contentColumn}>
            <View style={styles.topRow}>
              <Text
                style={[
                  styles.notificationTitle,
                  !item.is_read && styles.unreadTitle,
                ]}
                numberOfLines={1}
              >
                {item.title}
              </Text>

              <View style={styles.rightMeta}>
                <Text style={styles.timeText}>
                  {formatRelativeTime(item.created_at)}
                </Text>
                {!item.is_read && <View style={styles.unreadDot} />}
              </View>
            </View>

            {!!item.body && (
              <Text style={styles.notificationBody} numberOfLines={2}>
                {item.body}
              </Text>
            )}
          </View>

          <Ionicons
            name="chevron-forward"
            size={15}
            color="#BBBBBB"
            style={styles.rowChevron}
          />
        </TouchableOpacity>
      </Animated.View>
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

export default function NotificationScreen() {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, isAdmin } = useAuth();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'All' | 'Unread'>('All');
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const userId = String(
    profile?.id || firebaseUser?.uid || auth.currentUser?.uid || ''
  ).trim();

  const fetchNotifications = useCallback(async () => {
    if (!userId) {
      setNotifications([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('id, title, body, type, is_read, created_at, route, pet_id')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching notifications:', error.message);
        setNotifications([]);
      } else {
        const mapped: NotificationItem[] = (data ?? []).map((row: any) => ({
          id: String(row.id),
          title: row.title || 'Update',
          body: row.body || '',
          type: (row.type as NotificationType) || 'system',
          is_read: Boolean(row.is_read),
          created_at: row.created_at || new Date().toISOString(),
          route: row.route ?? null,
          pet_id: row.pet_id ?? null,
        }));
        setNotifications(mapped);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId]);

  const fetchUnseenMessageCount = useCallback(async () => {
    if (!userId) {
      setUnseenMessageCount(0);
      return;
    }

    try {
      const count = await queryUnseenMessagesCount(userId);
      setUnseenMessageCount(count);
    } catch {
      // Keep existing count if messages query fails
    }
  }, [userId]);

  const fetchUnreviewedAdoptionCount = useCallback(async () => {
    if (!userId) {
      setUnreviewedAdoptionCount(0);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('adoption_requests')
        .select('id, status')
        .eq('owner_id', userId)
        .eq('status', 'Pending');

      if (error || !data) {
        setUnreviewedAdoptionCount(0);
        return;
      }

      const rawSeen = await AsyncStorage.getItem(
        `${SEEN_ADOPTION_REQUESTS_KEY}_${userId}`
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
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      setOpenRowId(null);
      void fetchNotifications();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      fetchNotifications,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!userId) return;

    const channelName = `notification_screen_realtime:${userId}:${Date.now()}`;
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
          if (!row || String(row.user_id ?? '').trim() === userId) {
            void fetchNotifications();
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
          if (!row || String(row.owner_id ?? '').trim() === userId) {
            void fetchUnreviewedAdoptionCount();
          }
        }
      );

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, fetchNotifications, fetchUnseenMessageCount, fetchUnreviewedAdoptionCount]);

  const onRefresh = () => {
    setOpenRowId(null);
    setRefreshing(true);
    void fetchNotifications();
    void fetchUnseenMessageCount();
    void fetchUnreviewedAdoptionCount();
  };

  const handleDeleteNotification = async (target: NotificationItem) => {
    setOpenRowId(null);
    const previous = notifications;
    setNotifications((prev) => prev.filter((n) => n.id !== target.id));

    if (!userId) return;

    const { error } = await supabase
      .from('notifications')
      .delete()
      .eq('id', target.id)
      .eq('user_id', userId);

    if (error) {
      console.error('Failed to delete notification:', error.message);
      setNotifications(previous);
      Alert.alert(
        'Delete Failed',
        'Could not delete notification. Please try again.'
      );
    }
  };

  const markAsRead = async (item: NotificationItem) => {
    if (!item.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      );

      if (userId) {
        const { error } = await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('id', item.id)
          .eq('user_id', userId);

        if (error) {
          console.error('Failed to mark notification as read:', error.message);
        }
      }
    }

    if (item.route) {
      if (
        item.route === '/adoption-management' ||
        item.type === 'adoption_request'
      ) {
        router.push({
          pathname: '/adoption-management' as never,
          params: { tab: 'received' },
        });
      } else if (item.pet_id) {
        router.push({
          pathname: item.route as never,
          params: { petId: String(item.pet_id) },
        });
      } else {
        router.push(item.route as never);
      }
      return;
    }

    if (item.type === 'adoption_request') {
      router.push({
        pathname: '/adoption-management' as never,
        params: { tab: 'received' },
      });
    } else if (
      item.type === 'adoption_approved' ||
      item.type === 'adoption_declined'
    ) {
      router.push('/my-adoption-requests' as never);
    } else if (item.type === 'message') {
      router.push('/messages' as never);
    } else if (item.pet_id) {
      router.push({
        pathname: '/pet-profile' as never,
        params: { petId: String(item.pet_id) },
      });
    }
  };

  const handleMarkAllAsRead = async () => {
    const hasUnread = notifications.some((n) => !n.is_read);
    if (!hasUnread) return;

    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));

    if (userId) {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', userId)
        .eq('is_read', false);

      if (error) {
        console.error('Failed to mark all notifications as read:', error.message);
      }
    }
  };

  const openMenu = () => {
    setOpenRowId(null);
    setIsMenuVisible(true);
    void fetchUnseenMessageCount();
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
        Alert.alert('Log Out', 'Are you sure you want to log out?', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Log Out',
            style: 'destructive',
            onPress: async () => {
              try {
                await logoutUser();
                setNotifications([]);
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
        ]);
        return;
      }

      if (item === 'Notifications') {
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

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const visibleNotifications =
    activeTab === 'Unread'
      ? notifications.filter((n) => !n.is_read)
      : notifications;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* ROUNDED HEADER CONTAINER WITH TABS */}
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

          <Text style={styles.headerTitle}>Notifications</Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>

        <View style={styles.statusTabs}>
          {(['All', 'Unread'] as const).map((tab) => {
            const isSelected = activeTab === tab;
            const countLabel =
              tab === 'All'
                ? `All (${notifications.length})`
                : `Unread (${unreadCount})`;

            return (
              <TouchableOpacity
                key={tab}
                style={[
                  styles.statusTab,
                  isSelected && styles.activeStatusTab,
                ]}
                onPress={() => {
                  setOpenRowId(null);
                  setActiveTab(tab);
                }}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.statusTabText,
                    isSelected && styles.activeStatusTabText,
                  ]}
                >
                  {countLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* SUB-ACTION ROW */}
      {!loading && unreadCount > 0 && (
        <View style={styles.subActionBar}>
          <TouchableOpacity
            style={styles.markAllPill}
            onPress={() => void handleMarkAllAsRead()}
            activeOpacity={0.75}
          >
            <Ionicons name="checkmark-done-outline" size={14} color="#FFFFFF" />
            <Text style={styles.markAllPillText}>Mark all as read</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* NOTIFICATION LIST */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => {
          if (openRowId) setOpenRowId(null);
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#FF9F4B"
            colors={['#FF9F4B']}
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          unreadCount === 0 || loading ? styles.scrollContentSpacious : null,
          { paddingBottom: 30 + insets.bottom },
        ]}
      >
        {loading ? (
          <ActivityIndicator
            size="large"
            color="#FF9F4B"
            style={{ marginTop: 40 }}
          />
        ) : visibleNotifications.length > 0 ? (
          visibleNotifications.map((item) => {
            const meta = TYPE_META[item.type] ?? TYPE_META.system;

            return (
              <SwipeableNotificationRow
                key={item.id}
                item={item}
                meta={meta}
                isOpen={openRowId === item.id}
                onOpenRow={(id) =>
                  setOpenRowId((prev) => (prev && prev !== id ? id : id))
                }
                onCloseRow={() => setOpenRowId(null)}
                onPressItem={(target) => void markAsRead(target)}
                onDeleteItem={(target) => void handleDeleteNotification(target)}
              />
            );
          })
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="paw-outline" size={42} color="#FF9F4B" />

            <Text style={styles.emptyTitle}>
              {activeTab === 'Unread'
                ? 'No unread notifications'
                : 'No notifications yet'}
            </Text>

            <Text style={styles.emptyDescription}>
              {activeTab === 'Unread'
                ? 'You are all caught up on your alerts.'
                : 'Adoption updates, messages, and listing alerts will appear here.'}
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
                active
                badgeCount={unreadCount}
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
    paddingHorizontal: 46,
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

  subActionBar: {
    paddingHorizontal: 17,
    paddingTop: 14,
    alignItems: 'flex-end',
  },

  markAllPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#FF9F4B',
  },

  markAllPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: 'Poppins_500Medium',
  },

  scrollContent: {
    paddingHorizontal: 17,
    paddingTop: 12,
    gap: 12,
  },

  scrollContentSpacious: {
    paddingTop: 22,
  },

  swipeRowWrapper: {
    position: 'relative',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },

  slidingCardShell: {
    borderRadius: 20,
    overflow: 'hidden',
  },

  deleteActionBackdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: DELETE_ACTION_WIDTH,
    backgroundColor: '#E65B50',
    borderTopRightRadius: 20,
    borderBottomRightRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },

  deleteActionButton: {
    width: DELETE_ACTION_WIDTH,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },

  deleteActionText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: 'Poppins_600SemiBold',
  },

  notificationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },

  unreadContainer: {
    backgroundColor: '#FFFAF5',
  },

  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  contentColumn: {
    flex: 1,
    minWidth: 0,
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },

  notificationTitle: {
    flex: 1,
    color: '#271209',
    fontSize: 13.5,
    fontFamily: 'Poppins_600SemiBold',
  },

  unreadTitle: {
    fontFamily: 'Poppins_700Bold',
  },

  rightMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },

  timeText: {
    color: '#999999',
    fontSize: 10,
    fontFamily: 'Poppins_400Regular',
  },

  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF9F4B',
  },

  notificationBody: {
    marginTop: 3,
    color: '#777777',
    fontSize: 11.5,
    fontFamily: 'Poppins_400Regular',
    lineHeight: 16.5,
  },

  rowChevron: {
    flexShrink: 0,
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