import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  PanResponder,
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
import {
  supabase,
  type PetListing,
  type PetReport,
} from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

type ReportKind = 'pet' | 'support';
type FilterTab = 'All' | 'Pet Reports' | 'Support';

interface ReportRow extends Omit<PetReport, 'pet_id'> {
  pet_id?: string | null;
  report_kind?: ReportKind | string | null;
  subject?: string | null;
}

interface EnrichedReport extends ReportRow {
  pet?: PetListing;
  reportKind: ReportKind;
  displayTitle: string;
  displayReason: string;
}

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

const FILTER_TABS: FilterTab[] = ['All', 'Pet Reports', 'Support'];

const STATUS_BADGE_THEME: Record<
  string,
  { bg: string; dotBorder: string; text: string }
> = {
  Open: { bg: '#E65B50', dotBorder: '#FBCACA', text: '#FFFFFF' },
  Pending: { bg: '#F4BE49', dotBorder: '#FCE7B2', text: '#FFFFFF' },
  Reviewed: { bg: '#56A5FB', dotBorder: '#DCEBFF', text: '#FFFFFF' },
  Resolved: { bg: '#93CC65', dotBorder: '#D4EEBE', text: '#FFFFFF' },
  Dismissed: { bg: '#9CA3AF', dotBorder: '#E5E7EB', text: '#FFFFFF' },
};

const PLACEHOLDER_PET_IDS = new Set([
  '',
  '0',
  'none',
  'null',
  'undefined',
  'support',
  'help',
  'help-support',
  'general',
  '00000000-0000-0000-0000-000000000000',
]);

const DELETE_ACTION_WIDTH = 68;
const SWIPE_OPEN_THRESHOLD = -24;
const SWIPE_SETTLE_GUARD_MS = 300;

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

function hasValidPetId(petId?: string | null): boolean {
  if (!petId) return false;
  const normalized = String(petId).trim().toLowerCase();
  return !PLACEHOLDER_PET_IDS.has(normalized);
}

function isSupportRow(row: ReportRow): boolean {
  const normalizedKind = String(row.report_kind ?? '').trim().toLowerCase();
  if (normalizedKind === 'support') {
    return true;
  }

  const raw = row as ReportRow & {
    report_type?: string;
    type?: string;
    category?: string;
    source?: string;
  };
  const metadataText = `${raw.report_type ?? ''} ${raw.type ?? ''} ${raw.category ?? ''} ${raw.source ?? ''}`
    .trim()
    .toLowerCase();
  const reasonAndSubject = `${row.reason ?? ''} ${row.subject ?? ''}`
    .trim()
    .toLowerCase();

  return (
    metadataText.includes('support') ||
    metadataText.includes('help') ||
    metadataText.includes('general') ||
    metadataText.includes('feedback') ||
    reasonAndSubject.startsWith('support') ||
    reasonAndSubject.includes('support [') ||
    reasonAndSubject.includes('help & support') ||
    reasonAndSubject.includes('support request')
  );
}

function resolveReportKind(row: ReportRow, pet?: PetListing): ReportKind {
  if (isSupportRow(row)) {
    return 'support';
  }

  const normalizedKind = String(row.report_kind ?? '').trim().toLowerCase();
  if (normalizedKind === 'pet' && pet) {
    return 'pet';
  }

  if (pet) {
    return 'pet';
  }

  return 'support';
}

function formatSupportIssue(reason?: string | null): string {
  const raw = (reason ?? '').trim();
  if (!raw) return 'General Issue';

  const colonSplit = raw.split(':');
  let candidate =
    colonSplit.length > 1
      ? colonSplit.slice(1).join(':').trim()
      : raw;

  candidate = candidate
    .replace(/^help\s*&\s*support\s*[-–—:]?\s*/i, '')
    .replace(/^support\s*(\[[^\]]*\])?\s*[-–—:]?\s*/i, '')
    .replace(/\s+request$/i, '')
    .trim();

  if (!candidate) {
    const bracketMatch = raw.match(/\[([^\]]+)\]/);
    if (bracketMatch?.[1]?.trim()) {
      return bracketMatch[1].trim();
    }
    return 'General Issue';
  }

  return candidate;
}

function SwipeableReportCard({
  item,
  isOpen,
  onOpenCard,
  onCloseCard,
  onDeleteItem,
  formatDate,
}: {
  item: EnrichedReport;
  isOpen: boolean;
  onOpenCard: (id: string) => void;
  onCloseCard: () => void;
  onDeleteItem: (item: EnrichedReport) => void;
  formatDate: (iso?: string) => string;
}) {
  const translateX = useRef(new Animated.Value(0)).current;
  const currentOffsetRef = useRef(0);
  const lastSwipeEndAtRef = useRef(0);
  const [isRevealed, setIsRevealed] = useState(false);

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
        onOpenCard(item.id);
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
          animateTo(0, onCloseCard);
        }
      },
      onPanResponderTerminate: () => {
        lastSwipeEndAtRef.current = Date.now();
        const shouldStayOpen = currentOffsetRef.current < SWIPE_OPEN_THRESHOLD;
        animateTo(shouldStayOpen ? -DELETE_ACTION_WIDTH : 0, () => {
          if (!shouldStayOpen) {
            onCloseCard();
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

  const handleActionNavigate = (action: () => void) => {
    if (Date.now() - lastSwipeEndAtRef.current < SWIPE_SETTLE_GUARD_MS) {
      return;
    }
    if (currentOffsetRef.current < -8) {
      animateTo(0, onCloseCard);
      return;
    }
    action();
  };

  const isPetReport = item.reportKind === 'pet';
  const badge = STATUS_BADGE_THEME[item.status] ?? STATUS_BADGE_THEME.Open;
  const dateLabel = formatDate(item.created_at);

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
          },
        ]}
        {...panResponder.panHandlers}
      >
        <View style={styles.reportCard}>
          <View style={styles.cardMainRow}>
            <View
              style={[
                styles.kindIconBox,
                isPetReport ? styles.petIconBox : styles.supportIconBox,
              ]}
            >
              <Ionicons
                name={isPetReport ? 'paw-outline' : 'help-buoy-outline'}
                size={22}
                color={isPetReport ? '#FF9F4B' : '#56A5FB'}
              />
            </View>

            <View style={styles.cardContent}>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.kindPill,
                    isPetReport ? styles.petKindPill : styles.supportKindPill,
                  ]}
                >
                  <Text
                    style={[
                      styles.kindPillText,
                      isPetReport
                        ? styles.petKindPillText
                        : styles.supportKindPillText,
                    ]}
                  >
                    {isPetReport ? 'Pet Report' : 'Help & Support'}
                  </Text>
                </View>

                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: badge.bg },
                  ]}
                >
                  <View
                    style={[
                      styles.statusDot,
                      { borderColor: badge.dotBorder },
                    ]}
                  />
                  <Text style={styles.statusBadgeText}>{item.status}</Text>
                </View>
              </View>

              <Text style={styles.reportTitle} numberOfLines={1}>
                {item.displayTitle}
              </Text>

              <Text
                style={[
                  styles.reportReason,
                  !isPetReport && styles.supportReasonText,
                ]}
              >
                {item.displayReason}
              </Text>

              {!!dateLabel && (
                <Text style={styles.reportDate}>Submitted {dateLabel}</Text>
              )}
            </View>
          </View>

          {!!item.additional_details && (
            <Text style={styles.reportDetails}>{item.additional_details}</Text>
          )}

          {isPetReport && item.pet && (
            <TouchableOpacity
              style={styles.primaryPillButton}
              onPress={() =>
                handleActionNavigate(() =>
                  router.push({
                    pathname: '/pet-profile' as never,
                    params: { petId: String(item.pet!.id) },
                  })
                )
              }
              activeOpacity={0.75}
            >
              <Text style={styles.primaryPillButtonText}>View Pet</Text>
            </TouchableOpacity>
          )}
        </View>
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

export default function MyReportsScreen() {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, isAdmin } = useAuth();

  const userId = (
    profile?.id ||
    firebaseUser?.uid ||
    auth.currentUser?.uid ||
    ''
  ).trim();

  const [reports, setReports] = useState<EnrichedReport[]>([]);
  const [searchText, setSearchText] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<FilterTab>('All');
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  const menuSlide = useRef(new Animated.Value(270)).current;

  const fetchNotificationCount = useCallback(async () => {
    if (!userId) {
      setNotificationCount(0);
      return;
    }

    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false);

      if (!error && typeof count === 'number') {
        setNotificationCount(count);
      }
    } catch {
      // Keep existing count if notifications query fails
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

  const loadMyReports = useCallback(async () => {
    if (!userId) {
      setReports([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const { data: repData, error } = await supabase
        .from('reports')
        .select('*')
        .eq('reporter_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching my reports:', error.message);
        setReports([]);
        return;
      }

      const rows = (repData as ReportRow[]) ?? [];
      if (rows.length === 0) {
        setReports([]);
        return;
      }

      const petIds = Array.from(
        new Set(
          rows
            .filter((r) => !isSupportRow(r))
            .map((r) => r.pet_id)
            .filter((id): id is string => hasValidPetId(id))
        )
      );
      let petMap: Record<string, PetListing> = {};

      if (petIds.length > 0) {
        const { data: petsData } = await supabase
          .from('pets')
          .select('*')
          .in('id', petIds);

        if (petsData) {
          petMap = Object.fromEntries(
            (petsData as PetListing[]).map((p) => [String(p.id), p])
          );
        }
      }

      setReports(
        rows.map((r) => {
          const support = isSupportRow(r);
          const pet =
            !support && hasValidPetId(r.pet_id)
              ? petMap[String(r.pet_id)]
              : undefined;
          const reportKind = resolveReportKind(r, pet);
          const displayTitle =
            reportKind === 'pet'
              ? pet?.name || 'Pet Listing'
              : 'Help & Support Request';
          const displayReason =
            reportKind === 'pet'
              ? r.reason || ''
              : formatSupportIssue(r.reason);

          return {
            ...r,
            pet,
            reportKind,
            displayTitle,
            displayReason,
          };
        })
      );
    } catch (err) {
      console.error('Unexpected error loading reports:', err);
      setReports([]);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      setOpenCardId(null);
      void loadMyReports();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      loadMyReports,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!userId) return;

    const channelName = `my_reports_realtime:${userId}:${Date.now()}`;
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
            String(row.user_id ?? '').trim() === String(userId).trim()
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
            String(row.owner_id ?? '').trim() === String(userId).trim()
          ) {
            void fetchUnreviewedAdoptionCount();
          }
        }
      );

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    userId,
    fetchNotificationCount,
    fetchUnseenMessageCount,
    fetchUnreviewedAdoptionCount,
  ]);

  const filteredReports = useMemo(() => {
    const query = searchText.trim().toLowerCase();

    return reports.filter((item) => {
      const matchesKind =
        selectedFilter === 'All' ||
        (selectedFilter === 'Pet Reports' && item.reportKind === 'pet') ||
        (selectedFilter === 'Support' && item.reportKind === 'support');

      const matchesQuery =
        !query ||
        item.displayTitle.toLowerCase().includes(query) ||
        item.displayReason.toLowerCase().includes(query) ||
        (item.reason || '').toLowerCase().includes(query) ||
        (item.additional_details || '').toLowerCase().includes(query);

      return matchesKind && matchesQuery;
    });
  }, [reports, searchText, selectedFilter]);

  const handleDeleteReport = async (target: EnrichedReport) => {
    setOpenCardId(null);
    const previous = reports;
    setReports((prev) => prev.filter((item) => item.id !== target.id));

    if (!userId) return;

    const { error } = await supabase
      .from('reports')
      .delete()
      .eq('id', target.id);

    if (error) {
      console.error('Failed to delete report:', error.message);
      setReports(previous);
      Alert.alert(
        'Delete Failed',
        'Could not delete report. Please try again.'
      );
    }
  };

  const openMenu = () => {
    setOpenCardId(null);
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

      const route = MENU_ROUTES[item];
      if (route) {
        router.push(route as never);
        return;
      }

      Alert.alert(item, 'This section will be connected later.');
    });
  };

  const formatDate = (iso?: string) => {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* HEADER, SEARCH, AND FILTER TABS */}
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

          <Text style={styles.headerTitle} numberOfLines={1}>
            My Reports
          </Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>

        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search reports or support requests..."
            placeholderTextColor="#999999"
            value={searchText}
            onChangeText={setSearchText}
            returnKeyType="search"
          />

          <View style={styles.searchButton}>
            <Ionicons name="search" size={22} color="#FFFFFF" />
          </View>
        </View>

        <View style={styles.filterTabs}>
          {FILTER_TABS.map((tab) => {
            const isSelected = selectedFilter === tab;
            return (
              <TouchableOpacity
                key={tab}
                style={[
                  styles.filterTab,
                  isSelected && styles.activeFilterTab,
                ]}
                onPress={() => setSelectedFilter(tab)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.filterTabText,
                    isSelected && styles.activeFilterTabText,
                  ]}
                  numberOfLines={1}
                >
                  {tab}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.emptyState}>
          <ActivityIndicator size="large" color="#FF9F4B" />
          <Text style={styles.emptyDescription}>
            Loading your submitted reports...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredReports}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          onScrollBeginDrag={() => {
            if (openCardId) setOpenCardId(null);
          }}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: 32 + insets.bottom },
          ]}
          ListHeaderComponent={
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Submitted Reports</Text>
              <Text style={styles.reportCount}>
                {filteredReports.length}{' '}
                {filteredReports.length === 1 ? 'item' : 'items'}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <SwipeableReportCard
              item={item}
              isOpen={openCardId === item.id}
              onOpenCard={(id) =>
                setOpenCardId((prev) => (prev && prev !== id ? id : id))
              }
              onCloseCard={() => setOpenCardId(null)}
              onDeleteItem={(target) => void handleDeleteReport(target)}
              formatDate={formatDate}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="flag-outline" size={42} color="#FF9F4B" />
              <Text style={styles.emptyTitle}>No reports found</Text>
              <Text style={styles.emptyDescription}>
                {searchText.trim()
                  ? 'Try searching with another keyword.'
                  : selectedFilter === 'Support'
                  ? 'Help & Support requests you submit will appear here.'
                  : selectedFilter === 'Pet Reports'
                  ? 'Reports you submit on pet listings will appear here.'
                  : 'Your submitted pet reports and support requests will appear here.'}
              </Text>
            </View>
          }
        />
      )}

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

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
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
  filterTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 14,
    paddingBottom: 17,
  },
  filterTab: {
    flex: 1,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 25,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeFilterTab: { backgroundColor: '#FF9F4B' },
  filterTabText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#555555',
  },
  activeFilterTabText: { color: '#FFFFFF' },
  listContent: {
    paddingHorizontal: 17,
    paddingTop: 16,
    gap: 14,
    flexGrow: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 3,
    marginBottom: -4,
    paddingHorizontal: 10,
  },
  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
  },
  reportCount: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
  },
  swipeRowWrapper: {
    position: 'relative',
    borderRadius: 20,
    backgroundColor: 'transparent',
  },
  slidingCardShell: {
    borderRadius: 20,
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
  reportCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 12,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 3,
  },
  cardMainRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
  },
  kindIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: 2,
  },
  petIconBox: {
    backgroundColor: '#FFF3E6',
  },
  supportIconBox: {
    backgroundColor: '#E0EEFF',
  },
  cardContent: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 5,
  },
  kindPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 20,
  },
  petKindPill: {
    backgroundColor: '#93CC65',
  },
  supportKindPill: {
    backgroundColor: '#56A5FB',
  },
  kindPillText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    color: '#FFFFFF',
  },
  petKindPillText: {
    color: '#FFFFFF',
  },
  supportKindPillText: {
    color: '#FFFFFF',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 2,
  },
  statusBadgeText: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 10,
    color: '#FFFFFF',
  },
  reportTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
  },
  reportReason: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    color: '#E65B50',
    marginTop: 2,
  },
  supportReasonText: {
    color: '#56A5FB',
  },
  reportDate: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
    marginTop: 3,
  },
  reportDetails: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    lineHeight: 18,
    color: '#555555',
    backgroundColor: '#F5F5F5',
    borderRadius: 14,
    padding: 10,
    marginTop: 10,
  },
  primaryPillButton: {
    backgroundColor: '#FF9F4B',
    paddingVertical: 8,
    borderRadius: 20,
    alignItems: 'center',
    marginTop: 10,
  },
  primaryPillButtonText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
    color: '#FFFFFF',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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