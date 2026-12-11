import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react';
import {
    Animated,
    Easing,
    PanResponder,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../context/AuthContext';
import { auth } from '../services/firebaseConfig';
import { NotificationType, supabase } from '../services/supabase';

export type PopupNotification = {
  id: string;
  user_id?: string;
  title: string;
  body: string;
  type: NotificationType;
  is_read?: boolean;
  created_at?: string;
  route?: string | null;
  pet_id?: string | null;
};

type NotificationToastContextValue = {
  showNotificationToast: (item: PopupNotification) => void;
  dismissNotificationToast: () => void;
  triggerTestToast: () => void;
};

const NotificationToastContext = createContext<NotificationToastContextValue>({
  showNotificationToast: () => {},
  dismissNotificationToast: () => {},
  triggerTestToast: () => {},
});

export function useNotificationToast() {
  return useContext(NotificationToastContext);
}

const TYPE_STYLES: Record<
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

const AUTO_DISMISS_MS = 4500;

export function NotificationToastProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser } = useAuth();

  const rawUserId =
    profile?.id || firebaseUser?.uid || auth.currentUser?.uid || null;
  const userId = rawUserId ? String(rawUserId).trim() : null;

  const [currentNotif, setCurrentNotif] = useState<PopupNotification | null>(
    null
  );
  const [visible, setVisible] = useState(false);

  const queueRef = useRef<PopupNotification[]>([]);
  const currentRef = useRef<PopupNotification | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const translateY = useRef(new Animated.Value(-180)).current;

  const clearDismissTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissNotificationToast = useCallback(() => {
    clearDismissTimer();

    Animated.timing(translateY, {
      toValue: -180,
      duration: 220,
      easing: Easing.in(Easing.ease),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        const next = queueRef.current.shift() ?? null;
        if (!next) {
          currentRef.current = null;
          setCurrentNotif(null);
          setVisible(false);
          return;
        }

        currentRef.current = next;
        setCurrentNotif(next);
        setVisible(true);
        translateY.setValue(-180);

        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          damping: 18,
          stiffness: 190,
          mass: 0.9,
        }).start();

        timerRef.current = setTimeout(() => {
          dismissNotificationToast();
        }, AUTO_DISMISS_MS);
      }
    });
  }, [clearDismissTimer, translateY]);

  const presentToast = useCallback(
    (item: PopupNotification) => {
      clearDismissTimer();
      currentRef.current = item;
      setCurrentNotif(item);
      setVisible(true);
      translateY.setValue(-180);

      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        damping: 18,
        stiffness: 190,
        mass: 0.9,
      }).start();

      timerRef.current = setTimeout(() => {
        dismissNotificationToast();
      }, AUTO_DISMISS_MS);
    },
    [clearDismissTimer, dismissNotificationToast, translateY]
  );

  const showNotificationToast = useCallback(
    (item: PopupNotification) => {
      if (!item?.title) return;

      const isDuplicate =
        currentRef.current?.id === item.id ||
        queueRef.current.some((q) => q.id === item.id);
      if (isDuplicate) return;

      if (currentRef.current) {
        queueRef.current = [item];
        dismissNotificationToast();
      } else {
        presentToast(item);
      }
    },
    [dismissNotificationToast, presentToast]
  );

  const triggerTestToast = useCallback(() => {
    showNotificationToast({
      id: `test-${Date.now()}`,
      title: 'New Message from Sarah',
      body: 'Hi! Is Buddy still available for adoption this weekend?',
      type: 'message',
      route: '/messages',
    });
  }, [showNotificationToast]);

  const navigateForNotification = useCallback(
    async (item: PopupNotification) => {
      if (userId && item.id && !item.id.startsWith('test-')) {
        try {
          await supabase
            .from('notifications')
            .update({ is_read: true })
            .eq('id', item.id)
            .eq('user_id', userId);
        } catch {
          // Non-blocking read sync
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
      } else {
        router.push('/notification' as never);
      }
    },
    [userId]
  );

  const handlePressToast = useCallback(() => {
    const active = currentRef.current;
    if (!active) return;

    dismissNotificationToast();
    void navigateForNotification(active);
  }, [dismissNotificationToast, navigateForNotification]);

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dy) > 6 &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
      onPanResponderGrant: () => {
        clearDismissTimer();
      },
      onPanResponderMove: (_, gestureState) => {
        const nextY = Math.min(18, gestureState.dy);
        translateY.setValue(nextY);
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dy < -28 || gestureState.vy < -0.5) {
          dismissNotificationToast();
        } else {
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver: true,
            damping: 18,
            stiffness: 200,
          }).start();

          clearDismissTimer();
          timerRef.current = setTimeout(() => {
            dismissNotificationToast();
          }, AUTO_DISMISS_MS);
        }
      },
    })
  ).current;

  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`popup-notifications-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
        },
        (payload) => {
          const row = payload.new as any;
          if (!row) return;

          const rowUserId = row.user_id ? String(row.user_id).trim() : '';
          if (rowUserId !== userId) return;

          showNotificationToast({
            id: String(row.id),
            user_id: rowUserId,
            title: row.title || 'New Notification',
            body: row.body || '',
            type: (row.type as NotificationType) || 'system',
            is_read: Boolean(row.is_read),
            created_at: row.created_at,
            route: row.route ?? null,
            pet_id: row.pet_id ?? null,
          });
        }
      )
      .subscribe();

    return () => {
      clearDismissTimer();
      void supabase.removeChannel(channel);
    };
  }, [userId, showNotificationToast, clearDismissTimer]);

  const meta = currentNotif
    ? TYPE_STYLES[currentNotif.type] ?? TYPE_STYLES.system
    : TYPE_STYLES.system;

  return (
    <NotificationToastContext.Provider
      value={{
        showNotificationToast,
        dismissNotificationToast,
        triggerTestToast,
      }}
    >
      {children}

      {visible && currentNotif && (
        <Animated.View
          style={[
            styles.toastWrapper,
            {
              top: insets.top + 8,
              transform: [{ translateY }],
            },
          ]}
          {...panResponder.panHandlers}
        >
          <TouchableOpacity
            style={styles.toastCard}
            onPress={handlePressToast}
            activeOpacity={0.88}
          >
            <View style={[styles.iconCircle, { backgroundColor: meta.badgeBg }]}>
              <Ionicons name={meta.icon} size={21} color={meta.iconColor} />
            </View>

            <View style={styles.textColumn}>
              <View style={styles.brandRow}>
                <Text style={styles.timeLabel}>Just now</Text>
              </View>

              <Text style={styles.titleText} numberOfLines={1}>
                {currentNotif.title}
              </Text>

              {!!currentNotif.body && (
                <Text style={styles.bodyText} numberOfLines={2}>
                  {currentNotif.body}
                </Text>
              )}

              <View style={styles.handleRow}>
                <View style={styles.dragPill} />
              </View>
            </View>

            <View style={styles.chevronCircle}>
              <Ionicons name="chevron-forward" size={15} color="#FF9F4B" />
            </View>
          </TouchableOpacity>
        </Animated.View>
      )}
    </NotificationToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toastWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    elevation: 9999,
  },

  toastCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 8,
    gap: 12,
    elevation: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
  },

  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  textColumn: {
    flex: 1,
    minWidth: 0,
  },

  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 2,
  },

  timeLabel: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#999999',
  },

  titleText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 13.5,
    color: '#271209',
  },

  bodyText: {
    marginTop: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 11.5,
    lineHeight: 16,
    color: '#777777',
  },

  handleRow: {
    alignItems: 'center',
    marginTop: 7,
  },

  dragPill: {
    width: 30,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#FFE5CC',
  },

  chevronCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFF3E4',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});