import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Modal,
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
import { supabase } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';
const HIDDEN_CONVERSATIONS_KEY_PREFIX = '@pawlink_hidden_conversations';
const CLEARED_CONVERSATIONS_KEY_PREFIX = '@pawlink_cleared_conversations';

export type Conversation = {
  id: string;
  firstName: string;
  fullName: string;
  preview: string;
  initials: string;
  avatarColor: string;
  avatarUrl?: string;
  unread?: boolean;
  searchableMessages?: string[];
};

type UserCandidate = {
  id: string;
  fullName: string;
  firstName: string;
  initials: string;
  avatarColor: string;
  avatarUrl?: string;
};

type MessagesScreenProps = {
  conversations?: Conversation[];
  onLogout?: () => Promise<void> | void;
  onDeleteConversation?: (conversation: Conversation) => Promise<void> | void;
};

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

const AVATAR_COLORS = ['#D9B49B', '#A8C7B5', '#B9C5D8', '#D5B6C6', '#C8B5A5'];

const DELETE_ACTION_WIDTH = 68;
const SWIPE_OPEN_THRESHOLD = -24;
const SWIPE_SETTLE_GUARD_MS = 300;

function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? '').trim();
  const msg = String(error.message ?? '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

async function readLocalHiddenConversations(
  userId: string
): Promise<Set<string>> {
  if (!userId) return new Set();
  try {
    const raw = await AsyncStorage.getItem(
      `${HIDDEN_CONVERSATIONS_KEY_PREFIX}_${userId}`
    );
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

async function writeLocalHiddenConversations(
  userId: string,
  ids: Set<string>
): Promise<void> {
  if (!userId) return;
  await AsyncStorage.setItem(
    `${HIDDEN_CONVERSATIONS_KEY_PREFIX}_${userId}`,
    JSON.stringify(Array.from(ids))
  );
}

async function readLocalClearedConversations(
  userId: string
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!userId) return result;
  try {
    const raw = await AsyncStorage.getItem(
      `${CLEARED_CONVERSATIONS_KEY_PREFIX}_${userId}`
    );
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (k && v) result[String(k)] = String(v);
      }
    }
  } catch {
    // Ignore storage read error
  }
  return result;
}

async function writeLocalClearedConversations(
  userId: string,
  clearedRecord: Record<string, string>
): Promise<void> {
  if (!userId) return;
  await AsyncStorage.setItem(
    `${CLEARED_CONVERSATIONS_KEY_PREFIX}_${userId}`,
    JSON.stringify(clearedRecord)
  );
}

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

const toTitleCase = (value?: string | null) => {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .split(' ')
    .map((word) =>
      word
        .split('-')
        .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
        .join('-')
    )
    .join(' ');
};

const resolveAuthUserId = (profile: any, firebaseUser: any): string => {
  return String(
    profile?.id ||
      profile?.user_id ||
      profile?.uid ||
      firebaseUser?.uid ||
      firebaseUser?.id ||
      ''
  ).trim();
};

const getInitials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const getFirstName = (fullName: string) => {
  const trimmed = fullName.trim();
  if (!trimmed) return 'User';
  return toTitleCase(trimmed.split(/\s+/)[0]);
};

const formatPhotoPreview = (senderLabel: string, caption?: string) => {
  const trimmedCaption = caption?.trim();
  return trimmedCaption
    ? `${senderLabel} sent a photo: ${trimmedCaption}`
    : `${senderLabel} sent a photo`;
};

const extractSearchableMessageText = (rawContent: string): string => {
  const trimmed = rawContent.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.mediaType === 'image') {
        return parsed.text?.trim()
          ? `photo ${parsed.text.trim()}`
          : 'photo';
      }
      if (typeof parsed?.text === 'string' && parsed.text.trim()) {
        return parsed.text.trim();
      }
    } catch {
      // Plain text starting with '{'
    }
  }

  return trimmed.replace(/^📷\s*/, '').trim();
};

const resolvePreviewText = (
  row: any,
  latestMessage: { senderId: string; content: string } | undefined,
  currentUserId: string,
  senderLabel: string,
  hasVisibleMessages: boolean
) => {
  if (!hasVisibleMessages) {
    return 'Start a conversation';
  }

  const raw = (latestMessage?.content ?? '').trim();
  if (!raw) return 'Start a conversation';

  const isMine = Boolean(
    currentUserId &&
      latestMessage?.senderId &&
      latestMessage.senderId === currentUserId
  );
  const whoSent = isMine ? 'You' : senderLabel;

  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.mediaType === 'image') {
        return formatPhotoPreview(whoSent, parsed.text);
      }
      if (typeof parsed?.text === 'string' && parsed.text.trim()) {
        return parsed.text.trim();
      }
    } catch {
      // Plain text starting with '{'
    }
  }

  const withoutCameraIcon = raw.replace(/^📷\s*/, '').trim();
  if (withoutCameraIcon === 'Sent a photo') {
    return formatPhotoPreview(whoSent);
  }
  if (withoutCameraIcon.startsWith('Sent a photo: ')) {
    return formatPhotoPreview(
      whoSent,
      withoutCameraIcon.replace(/^Sent a photo:\s*/, '')
    );
  }

  return withoutCameraIcon || 'Start a conversation';
};

const isMessageDeletedForUser = (msg: any, userId: string): boolean => {
  if (!userId) return false;
  if (Array.isArray(msg?.deleted_for_users)) {
    return msg.deleted_for_users.map(String).includes(userId);
  }
  if (Array.isArray(msg?.deleted_for)) {
    return msg.deleted_for.map(String).includes(userId);
  }
  return false;
};

const getMatchingSnippet = (
  messages: string[] | undefined,
  query: string
): { snippet: string | null; matchCount: number } => {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery || !messages?.length) {
    return { snippet: null, matchCount: 0 };
  }

  let matchCount = 0;
  let firstSnippet: string | null = null;

  for (const msg of messages) {
    const lower = msg.toLowerCase();
    const idx = lower.indexOf(normalizedQuery);
    if (idx === -1) continue;

    matchCount += 1;
    if (!firstSnippet) {
      const start = Math.max(0, idx - 18);
      const end = Math.min(msg.length, idx + normalizedQuery.length + 34);
      const prefix = start > 0 ? '...' : '';
      const suffix = end < msg.length ? '...' : '';
      firstSnippet = `${prefix}${msg.slice(start, end).trim()}${suffix}`;
    }
  }

  return { snippet: firstSnippet, matchCount };
};

const resolveAvatarUri = (raw?: string) => {
  const trimmed = raw?.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('file://') ||
    trimmed.startsWith('data:')
  ) {
    return trimmed;
  }
  const cleanPath = trimmed.replace(/^avatars\//, '');
  const { data } = supabase.storage.from('avatars').getPublicUrl(cleanPath);
  return data?.publicUrl || '';
};

const findPetIdForChat = async (
  activeUserId: string,
  targetUserId: string
): Promise<string | null> => {
  try {
    const { data: targetPets } = await supabase
      .from('pets')
      .select('id')
      .eq('owner_id', targetUserId)
      .limit(1);

    if (targetPets && targetPets[0]?.id) {
      return String(targetPets[0].id);
    }

    const { data: myPets } = await supabase
      .from('pets')
      .select('id')
      .eq('owner_id', activeUserId)
      .limit(1);

    if (myPets && myPets[0]?.id) {
      return String(myPets[0].id);
    }

    const { data: anyPet } = await supabase
      .from('pets')
      .select('id')
      .limit(1);

    if (anyPet && anyPet[0]?.id) {
      return String(anyPet[0].id);
    }

    const { data: createdPet, error: petError } = await supabase
      .from('pets')
      .insert({
        owner_id: targetUserId,
        name: 'Direct Chat',
        species: 'General',
        breed: 'Mixed',
        age: '1 year',
        gender: 'Female',
        location: 'Puerto Princesa',
        image_url: 'https://example.com/placeholder.jpg',
        status: 'Available',
      })
      .select('id')
      .single();

    if (!petError && createdPet?.id) {
      return String(createdPet.id);
    }
  } catch (err) {
    console.error('Error resolving pet_id for conversation:', err);
  }
  return null;
};

function Avatar({
  avatarUrl,
  avatarColor,
  size = 46,
}: {
  avatarUrl?: string;
  avatarColor?: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const uri = resolveAvatarUri(avatarUrl);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: avatarColor || '#DCD9D9',
        },
      ]}
    >
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={styles.avatarImage}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <Ionicons name="person" size={size * 0.55} color="#FFFFFF" />
      )}
    </View>
  );
}

function SwipeableConversationRow({
  conversation,
  searchQuery,
  isOpen,
  onOpenRow,
  onCloseRow,
  onPressItem,
  onDeleteItem,
}: {
  conversation: Conversation;
  searchQuery: string;
  isOpen: boolean;
  onOpenRow: (id: string) => void;
  onCloseRow: () => void;
  onPressItem: (conversation: Conversation) => void;
  onDeleteItem: (conversation: Conversation) => void;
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
        onOpenRow(conversation.id);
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
    onDeleteItem(conversation);
  };

  const handleRowPress = () => {
    if (Date.now() - lastSwipeEndAtRef.current < SWIPE_SETTLE_GUARD_MS) {
      return;
    }
    if (currentOffsetRef.current < -8) {
      animateTo(0, onCloseRow);
      return;
    }
    onPressItem(conversation);
  };

  const { snippet, matchCount } = useMemo(
    () => getMatchingSnippet(conversation.searchableMessages, searchQuery),
    [conversation.searchableMessages, searchQuery]
  );

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const previewMatchesQuery = Boolean(
    trimmedQuery && conversation.preview.toLowerCase().includes(trimmedQuery)
  );
  const secondaryLine =
    snippet && !previewMatchesQuery
      ? `Match: "${snippet}"`
      : conversation.preview;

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
            styles.conversationItem,
            conversation.unread && styles.unreadConversationItem,
          ]}
          onPress={handleRowPress}
          activeOpacity={0.85}
        >
          <Avatar
            avatarUrl={conversation.avatarUrl}
            avatarColor={conversation.avatarColor}
          />

          <View style={styles.conversationText}>
            <View style={styles.nameRow}>
              <Text style={styles.conversationName} numberOfLines={1}>
                {conversation.fullName}
              </Text>
              {Boolean(trimmedQuery) && matchCount > 0 && (
                <View style={styles.matchBadge}>
                  <Text style={styles.matchBadgeText}>
                    {matchCount} {matchCount === 1 ? 'match' : 'matches'}
                  </Text>
                </View>
              )}
            </View>

            <Text
              style={[
                styles.conversationPreview,
                (conversation.unread || Boolean(snippet)) &&
                  styles.unreadConversationPreview,
              ]}
              numberOfLines={1}
            >
              {secondaryLine}
            </Text>
          </View>

          {conversation.unread && (
            <View style={styles.unreadDotContainer}>
              <View style={styles.unreadDot} />
            </View>
          )}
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

export default function MessagesScreen({
  conversations: propConversations,
  onLogout,
  onDeleteConversation,
}: MessagesScreenProps) {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, isAdmin } = useAuth();
  const contextUserId = resolveAuthUserId(profile, firebaseUser);
  const [resolvedUserId, setResolvedUserId] = useState(contextUserId);

  const [fetchedConversations, setFetchedConversations] = useState<
    Conversation[]
  >([]);
  const [searchText, setSearchText] = useState('');
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  // NEW CHAT USER SEARCH MODAL STATE
  const [newChatModalVisible, setNewChatModalVisible] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userCandidates, setUserCandidates] = useState<UserCandidate[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [startingChatUserId, setStartingChatUserId] = useState<string | null>(
    null
  );

  const menuSlide = useRef(new Animated.Value(270)).current;

  const getActiveUserId = useCallback(async (): Promise<string> => {
    if (contextUserId) {
      setResolvedUserId(contextUserId);
      return contextUserId;
    }
    try {
      const { data } = await supabase.auth.getUser();
      const authId = String(data?.user?.id ?? '').trim();
      if (authId) {
        setResolvedUserId(authId);
        return authId;
      }
    } catch {
      // Ignore fallback error
    }
    return resolvedUserId;
  }, [contextUserId, resolvedUserId]);

  const fetchNotificationCount = useCallback(async () => {
    const activeUserId = await getActiveUserId();
    if (!activeUserId) {
      setNotificationCount(0);
      return;
    }

    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', activeUserId)
        .eq('is_read', false);

      if (!error && typeof count === 'number') {
        setNotificationCount(count);
      }
    } catch {
      // Keep existing count if notifications query fails
    }
  }, [getActiveUserId]);

  const fetchUnseenMessageCount = useCallback(async () => {
    const activeUserId = await getActiveUserId();
    if (!activeUserId) {
      setUnseenMessageCount(0);
      return;
    }

    try {
      const count = await queryUnseenMessagesCount(activeUserId);
      setUnseenMessageCount(count);
    } catch {
      // Keep existing count if messages query fails
    }
  }, [getActiveUserId]);

  const fetchUnreviewedAdoptionCount = useCallback(async () => {
    const activeUserId = await getActiveUserId();
    if (!activeUserId) {
      setUnreviewedAdoptionCount(0);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('adoption_requests')
        .select('id, status')
        .eq('owner_id', activeUserId)
        .eq('status', 'Pending');

      if (error || !data) {
        setUnreviewedAdoptionCount(0);
        return;
      }

      const rawSeen = await AsyncStorage.getItem(
        `${SEEN_ADOPTION_REQUESTS_KEY}_${activeUserId}`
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
  }, [getActiveUserId]);

  const loadConversations = useCallback(async () => {
    if (propConversations) {
      const seenPartnerKeys = new Set<string>();
      const uniquePropConversations = propConversations.filter((item) => {
        const key = `${item.fullName.trim().toLowerCase()}::${String(item.avatarUrl ?? '').trim().toLowerCase()}`;
        if (!key || key === '::') return true;
        if (seenPartnerKeys.has(key)) return false;
        seenPartnerKeys.add(key);
        return true;
      });
      setFetchedConversations(uniquePropConversations);
      return;
    }

    const activeUserId = await getActiveUserId();
    if (!activeUserId) {
      return;
    }

    try {
      const { data: rows, error } = await supabase
        .from('conversations')
        .select('*')
        .or(`adopter_id.eq.${activeUserId},owner_id.eq.${activeUserId}`)
        .order('updated_at', { ascending: false });

      if (error || !rows) {
        if (error) {
          console.error('Error loading conversations:', error.message);
        }
        return;
      }

      const hiddenConvoIds = await readLocalHiddenConversations(activeUserId);
      const clearedAtRecord = await readLocalClearedConversations(activeUserId);

      const { data: userStates, error: userStatesError } = await supabase
        .from('conversation_user_states')
        .select('conversation_id, is_hidden, deleted_at, cleared_at')
        .eq('user_id', activeUserId);

      if (!userStatesError && userStates) {
        for (const st of userStates) {
          const cId = String(st.conversation_id ?? '').trim();
          if (!cId) continue;
          if (st.is_hidden || st.deleted_at) {
            hiddenConvoIds.add(cId);
          }
          if (st.cleared_at) {
            clearedAtRecord[cId] = String(st.cleared_at);
          }
        }
      }

      const visibleRows = rows.filter((r: any) => {
        const cId = String(r.id ?? '').trim();
        if (!cId || hiddenConvoIds.has(cId)) return false;

        const deletedForArr = Array.isArray(r.deleted_for_users)
          ? r.deleted_for_users.map(String)
          : Array.isArray(r.deleted_for)
            ? r.deleted_for.map(String)
            : [];
        if (deletedForArr.includes(activeUserId)) return false;

        return true;
      });

      const otherUserIds = Array.from(
        new Set(
          visibleRows
            .map((r: any) =>
              String(r.adopter_id).trim() === activeUserId
                ? String(r.owner_id).trim()
                : String(r.adopter_id).trim()
            )
            .filter(Boolean)
        )
      );

      let profileMap = new Map<
        string,
        { fullName: string; avatarUrl: string }
      >();
      if (otherUserIds.length > 0) {
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('id, full_name, first_name, last_name, avatar_url')
          .in('id', otherUserIds);

        if (profilesData) {
          profileMap = new Map(
            profilesData.map((p: any) => {
              const combined = `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim();
              const rawName = p.full_name?.trim() || combined || 'PawLink Member';
              return [
                String(p.id).trim(),
                {
                  fullName: toTitleCase(rawName) || 'PawLink Member',
                  avatarUrl: p.avatar_url?.trim() || '',
                },
              ];
            })
          );
        }
      }

      const convoIds = visibleRows.map((r: any) => String(r.id)).filter(Boolean);
      const latestMessageMap = new Map<
        string,
        { senderId: string; content: string; isUnread: boolean; createdAt: number }
      >();
      const historyByConvoMap = new Map<string, string[]>();

      if (convoIds.length > 0) {
        const { data: msgRows } = await supabase
          .from('messages')
          .select('*')
          .in('conversation_id', convoIds)
          .order('created_at', { ascending: false });

        const deletedMessageIdsForUser = new Set<string>();
        const { data: msgDeletions, error: msgDeletionsError } = await supabase
          .from('message_deletions')
          .select('message_id')
          .eq('user_id', activeUserId);

        if (!msgDeletionsError && msgDeletions) {
          for (const md of msgDeletions) {
            if (md.message_id) {
              deletedMessageIdsForUser.add(String(md.message_id));
            }
          }
        }

        for (const m of msgRows ?? []) {
          const cId = String(m.conversation_id);
          const msgId = String(m.id ?? '');

          if (msgId && deletedMessageIdsForUser.has(msgId)) {
            continue;
          }
          if (isMessageDeletedForUser(m, activeUserId)) {
            continue;
          }

          const clearedAt = clearedAtRecord[cId];
          const msgTimeMs = m.created_at
            ? new Date(String(m.created_at)).getTime()
            : 0;
          if (
            clearedAt &&
            msgTimeMs &&
            msgTimeMs <= new Date(clearedAt).getTime()
          ) {
            continue;
          }

          const rawContent = String(m.content ?? '');
          const cleanText = extractSearchableMessageText(rawContent);

          if (cleanText) {
            const existingList = historyByConvoMap.get(cId) ?? [];
            existingList.push(cleanText);
            historyByConvoMap.set(cId, existingList);
          }

          if (!latestMessageMap.has(cId)) {
            const senderId = String(m.sender_id ?? '').trim();
            latestMessageMap.set(cId, {
              senderId,
              content: rawContent,
              isUnread: Boolean(
                senderId && senderId !== activeUserId && !m.seen_at
              ),
              createdAt: msgTimeMs,
            });
          }
        }
      }

      const groupedByPartner = new Map<
        string,
        {
          primaryRow: any;
          allRows: any[];
          history: string[];
          latestMessage?: {
            senderId: string;
            content: string;
            isUnread: boolean;
            createdAt: number;
          };
        }
      >();

      for (const row of visibleRows) {
        const cId = String(row.id);
        const otherId =
          String(row.adopter_id).trim() === activeUserId
            ? String(row.owner_id).trim()
            : String(row.adopter_id).trim();
        const partnerKey = otherId || `convo:${cId}`;
        const rowHistory = historyByConvoMap.get(cId) ?? [];
        const rowLatest = latestMessageMap.get(cId);

        const existing = groupedByPartner.get(partnerKey);
        if (!existing) {
          groupedByPartner.set(partnerKey, {
            primaryRow: row,
            allRows: [row],
            history: [...rowHistory],
            latestMessage: rowLatest,
          });
        } else {
          existing.allRows.push(row);
          existing.history.push(...rowHistory);

          const existingTime =
            existing.latestMessage?.createdAt ??
            (existing.primaryRow?.updated_at
              ? new Date(String(existing.primaryRow.updated_at)).getTime()
              : 0);
          const candidateTime =
            rowLatest?.createdAt ??
            (row?.updated_at
              ? new Date(String(row.updated_at)).getTime()
              : 0);

          if (candidateTime > existingTime) {
            existing.primaryRow = row;
            if (rowLatest) {
              existing.latestMessage = rowLatest;
            }
          } else if (!existing.latestMessage && rowLatest) {
            existing.latestMessage = rowLatest;
          }
        }
      }

      const mapped: Conversation[] = Array.from(groupedByPartner.entries()).map(
        ([partnerKey, group], index: number) => {
          const cId = String(group.primaryRow.id);
          const otherId = partnerKey.startsWith('convo:') ? '' : partnerKey;
          const otherProfile = otherId ? profileMap.get(otherId) : undefined;
          const fullName = otherProfile?.fullName || 'PawLink Member';
          const firstName = getFirstName(fullName);
          const hasVisibleMessages =
            group.history.length > 0 || Boolean(group.latestMessage);

          return {
            id: cId,
            firstName,
            fullName,
            preview: resolvePreviewText(
              group.primaryRow,
              group.latestMessage,
              activeUserId,
              firstName,
              hasVisibleMessages
            ),
            initials: getInitials(fullName),
            avatarColor: AVATAR_COLORS[index % AVATAR_COLORS.length],
            avatarUrl: otherProfile?.avatarUrl || '',
            unread: Boolean(group.latestMessage?.isUnread),
            searchableMessages: group.history,
          };
        }
      );

      setFetchedConversations(mapped);
    } catch (err) {
      console.error('Unexpected error loading conversations:', err);
    }
  }, [propConversations, getActiveUserId]);

  const loadOtherUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const activeUserId = await getActiveUserId();
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, first_name, last_name, avatar_url')
        .limit(150);

      if (error) {
        console.error('Error searching users:', error.message);
        setUserCandidates([]);
        return;
      }

      const mapped: UserCandidate[] = (data ?? [])
        .filter((u: any) => {
          const uid = String(u?.id ?? '').trim();
          if (!uid) return false;
          if (activeUserId && uid === activeUserId) return false;
          return true;
        })
        .map((u: any, index: number) => {
          const combined = `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim();
          const rawName = u.full_name?.trim() || combined || 'PawLink Member';
          const fullName = toTitleCase(rawName) || 'PawLink Member';
          return {
            id: String(u.id).trim(),
            fullName,
            firstName: getFirstName(fullName),
            initials: getInitials(fullName),
            avatarColor: AVATAR_COLORS[index % AVATAR_COLORS.length],
            avatarUrl: u.avatar_url?.trim() || '',
          };
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName));

      setUserCandidates(mapped);
    } catch (err) {
      console.error('Unexpected error loading users:', err);
      setUserCandidates([]);
    } finally {
      setLoadingUsers(false);
    }
  }, [getActiveUserId]);

  useEffect(() => {
    let isActive = true;

    const runLoad = async () => {
      if (!isActive) return;
      await loadConversations();
      await fetchNotificationCount();
      await fetchUnseenMessageCount();
      await fetchUnreviewedAdoptionCount();
    };

    void runLoad();

    return () => {
      isActive = false;
    };
  }, [
    loadConversations,
    fetchNotificationCount,
    fetchUnseenMessageCount,
    fetchUnreviewedAdoptionCount,
  ]);

  useFocusEffect(
    useCallback(() => {
      setOpenRowId(null);
      void loadConversations();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      loadConversations,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    const activeUserId = contextUserId || resolvedUserId;
    if (!activeUserId) return;

    const channelName = `messages_list:${activeUserId}:${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversations',
        },
        (payload) => {
          if (propConversations) return;
          const row: any = payload.new || payload.old;
          if (!row) return;
          if (
            String(row.adopter_id).trim() === activeUserId ||
            String(row.owner_id).trim() === activeUserId
          ) {
            void loadConversations();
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
          if (!propConversations) {
            void loadConversations();
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_user_states',
        },
        (payload) => {
          if (propConversations) return;
          const row: any = payload.new || payload.old;
          if (!row || String(row.user_id ?? '').trim() === activeUserId) {
            void loadConversations();
          }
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
          if (!row || String(row.user_id ?? '').trim() === activeUserId) {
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
          if (!row || String(row.owner_id ?? '').trim() === activeUserId) {
            void fetchUnreviewedAdoptionCount();
          }
        }
      );

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    propConversations,
    contextUserId,
    resolvedUserId,
    loadConversations,
    fetchNotificationCount,
    fetchUnseenMessageCount,
    fetchUnreviewedAdoptionCount,
  ]);

  const conversations = propConversations ?? fetchedConversations;

  const filteredConversations = useMemo(() => {
    const terms = searchText
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    if (terms.length === 0) return conversations;

    return conversations.filter((conversation) => {
      const combinedCorpus = [
        conversation.firstName,
        conversation.fullName,
        conversation.preview,
        ...(conversation.searchableMessages ?? []),
      ]
        .join(' ')
        .toLowerCase();

      return terms.every((term) => combinedCorpus.includes(term));
    });
  }, [conversations, searchText]);

  const filteredUsers = useMemo(() => {
    const q = userSearchQuery.trim().toLowerCase();
    if (!q) return userCandidates;
    return userCandidates.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.firstName.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
    );
  }, [userCandidates, userSearchQuery]);

  const openChat = async (conversation: Conversation) => {
    const activeUserId = await getActiveUserId();
    if (activeUserId && conversation.id) {
      const hiddenSet = await readLocalHiddenConversations(activeUserId);
      if (hiddenSet.has(conversation.id)) {
        hiddenSet.delete(conversation.id);
        await writeLocalHiddenConversations(activeUserId, hiddenSet);
      }
    }

    const resolvedAvatar = resolveAvatarUri(conversation.avatarUrl);
    router.push({
      pathname: '/chat',
      params: {
        conversationId: conversation.id,
        firstName: conversation.firstName,
        fullName: conversation.fullName,
        otherUserName: conversation.fullName,
        avatarUrl: resolvedAvatar,
        initials: conversation.initials,
        avatarColor: conversation.avatarColor,
      },
    } as never);
  };

  const openNewChatModal = async () => {
    const activeUserId = await getActiveUserId();
    if (!activeUserId) {
      Alert.alert('Sign In Required', 'Please log in to start a conversation.');
      return;
    }
    setOpenRowId(null);
    setUserSearchQuery('');
    setNewChatModalVisible(true);
    void loadOtherUsers();
  };

  const handleStartChatWithUser = async (targetUser: UserCandidate) => {
    if (startingChatUserId) return;
    const activeUserId = await getActiveUserId();
    if (!activeUserId) {
      Alert.alert('Sign In Required', 'Please log in to start a conversation.');
      return;
    }

    if (activeUserId === targetUser.id) {
      Alert.alert('Cannot Start Chat', 'You cannot start a chat with yourself.');
      return;
    }

    setStartingChatUserId(targetUser.id);

    try {
      const { data: existingRows, error: lookupError } = await supabase
        .from('conversations')
        .select('id, adopter_id, owner_id, updated_at')
        .or(
          `and(adopter_id.eq.${activeUserId},owner_id.eq.${targetUser.id}),and(adopter_id.eq.${targetUser.id},owner_id.eq.${activeUserId})`
        )
        .order('updated_at', { ascending: false })
        .limit(1);

      if (lookupError) {
        console.error('Conversation lookup error:', lookupError);
        throw lookupError;
      }

      let conversationId = existingRows?.[0]?.id
        ? String(existingRows[0].id)
        : '';

      if (!conversationId) {
        const petId = await findPetIdForChat(activeUserId, targetUser.id);
        if (!petId) {
          throw new Error(
            'Could not resolve a pet_id for this conversation.'
          );
        }

        const { data: created, error: insertError } = await supabase
          .from('conversations')
          .insert({
            pet_id: petId,
            adopter_id: activeUserId,
            owner_id: targetUser.id,
            last_message: '',
            updated_at: new Date().toISOString(),
          })
          .select('id')
          .single();

        if (insertError) {
          console.error('Conversation insert error:', insertError);
          throw insertError;
        }
        conversationId = String(created.id);
      } else {
        const hiddenSet = await readLocalHiddenConversations(activeUserId);
        if (hiddenSet.has(conversationId)) {
          hiddenSet.delete(conversationId);
          await writeLocalHiddenConversations(activeUserId, hiddenSet);
        }

        const { error: stateError } = await supabase
          .from('conversation_user_states')
          .upsert(
            {
              conversation_id: conversationId,
              user_id: activeUserId,
              is_hidden: false,
              deleted_at: null,
            },
            { onConflict: 'conversation_id,user_id' }
          );

        if (stateError && !isMissingTableError(stateError)) {
          console.warn('Could not unhide conversation state:', stateError.message);
        }
      }

      setNewChatModalVisible(false);
      setTimeout(() => {
        void openChat({
          id: conversationId,
          firstName: targetUser.firstName,
          fullName: targetUser.fullName,
          preview: 'Start a conversation',
          initials: targetUser.initials,
          avatarColor: targetUser.avatarColor,
          avatarUrl: targetUser.avatarUrl,
        });
      }, 120);
    } catch (err: any) {
      const detail = [err?.message, err?.details, err?.hint]
        .filter(Boolean)
        .join(' - ');
      Alert.alert(
        'Could Not Start Chat',
        detail || 'Unable to open a conversation with this user.'
      );
    } finally {
      setStartingChatUserId(null);
    }
  };

  const handleDeleteConversation = async (target: Conversation) => {
    setOpenRowId(null);
    const previous = fetchedConversations;
    setFetchedConversations((prev) =>
      prev.filter((item) => item.id !== target.id)
    );

    if (onDeleteConversation) {
      try {
        await onDeleteConversation(target);
      } catch (err) {
        console.error('Failed to delete conversation:', err);
        setFetchedConversations(previous);
        Alert.alert(
          'Delete Failed',
          'Could not delete conversation. Please try again.'
        );
      }
      return;
    }

    const activeUserId = await getActiveUserId();
    if (!activeUserId) return;

    const nowIso = new Date().toISOString();

    try {
      const hiddenSet = await readLocalHiddenConversations(activeUserId);
      hiddenSet.add(target.id);
      await writeLocalHiddenConversations(activeUserId, hiddenSet);

      const clearedRecord = await readLocalClearedConversations(activeUserId);
      clearedRecord[target.id] = nowIso;
      await writeLocalClearedConversations(activeUserId, clearedRecord);

      const { error: stateError } = await supabase
        .from('conversation_user_states')
        .upsert(
          {
            conversation_id: target.id,
            user_id: activeUserId,
            is_hidden: true,
            deleted_at: nowIso,
            cleared_at: nowIso,
          },
          { onConflict: 'conversation_id,user_id' }
        );

      if (stateError && !isMissingTableError(stateError)) {
        console.warn(
          'Failed to sync conversation deletion state to Supabase:',
          stateError.message
        );
      }
    } catch (err) {
      console.error('Failed to delete conversation for user:', err);
      setFetchedConversations(previous);
      Alert.alert(
        'Delete Failed',
        'Could not delete conversation for your account. Please try again.'
      );
    }
  };

  const openMenu = () => {
    setOpenRowId(null);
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
                if (onLogout) {
                  await onLogout();
                } else {
                  await logoutUser();
                }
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

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      <ScrollView
        stickyHeaderIndices={[0]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => {
          if (openRowId) setOpenRowId(null);
        }}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 100 + insets.bottom },
        ]}
      >
        {/* STICKY HEADER */}
        <View style={[styles.stickyHeader, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <View style={styles.headerTop}>
              <Text style={styles.headerTitle}>Messages</Text>

              <TouchableOpacity
                style={styles.menuButton}
                onPress={openMenu}
                accessibilityRole="button"
                accessibilityLabel="Open menu"
              >
                <Ionicons name="menu" size={27} color="#271209" />
              </TouchableOpacity>
            </View>

            <View style={styles.searchContainer}>
              <TextInput
                style={styles.searchInput}
                placeholder="Search people or anything in your chats..."
                placeholderTextColor="#999999"
                value={searchText}
                onChangeText={setSearchText}
                returnKeyType="search"
              />

              {searchText.length > 0 ? (
                <TouchableOpacity
                  style={styles.clearSearchButton}
                  onPress={() => setSearchText('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <Ionicons name="close-circle" size={18} color="#999999" />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={styles.searchButton}
                onPress={() => {}}
                accessibilityRole="button"
                accessibilityLabel="Search messages"
              >
                <Ionicons name="search" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* RECENT CONVERSATIONS */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.avatarRow}
        >
          <TouchableOpacity
            style={styles.addAvatarButton}
            onPress={() => void openNewChatModal()}
            accessibilityRole="button"
            accessibilityLabel="New chat"
          >
            <Ionicons name="add" size={20} color="#777777" />
          </TouchableOpacity>

          {conversations.map((conversation) => (
            <TouchableOpacity
              key={conversation.id}
              style={styles.avatarItem}
              onPress={() => void openChat(conversation)}
            >
              <Avatar
                avatarUrl={conversation.avatarUrl}
                avatarColor={conversation.avatarColor}
                size={46}
              />
              <Text style={styles.avatarName} numberOfLines={1}>
                {conversation.firstName}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* CONVERSATION LIST */}
        <View style={styles.conversationList}>
          {filteredConversations.length > 0 ? (
            filteredConversations.map((conversation) => (
              <SwipeableConversationRow
                key={conversation.id}
                conversation={conversation}
                searchQuery={searchText}
                isOpen={openRowId === conversation.id}
                onOpenRow={(id) =>
                  setOpenRowId((prev) => (prev && prev !== id ? id : id))
                }
                onCloseRow={() => setOpenRowId(null)}
                onPressItem={(conv) => void openChat(conv)}
                onDeleteItem={(target) => void handleDeleteConversation(target)}
              />
            ))
          ) : (
            <View style={styles.emptyState}>
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={35}
                color="#FF9F4B"
              />

              <Text style={styles.emptyTitle}>No matching messages</Text>

              <Text style={styles.emptyText}>
                {searchText.trim()
                  ? 'No conversations or messages matched your search.'
                  : 'Tap + above to search users and start a conversation.'}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* SEARCH OTHER USERS TO START NEW CHAT MODAL */}
      <Modal
        visible={newChatModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setNewChatModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setNewChatModalVisible(false)}
          />

          <View style={styles.newChatModalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>New Chat</Text>
              <TouchableOpacity
                onPress={() => setNewChatModalVisible(false)}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={22} color="#555555" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalSearchBox}>
              <Ionicons name="search" size={18} color="#999999" />
              <TextInput
                style={styles.modalSearchInput}
                placeholder="Search user by name..."
                placeholderTextColor="#999999"
                value={userSearchQuery}
                onChangeText={setUserSearchQuery}
                autoFocus
              />
              {userSearchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setUserSearchQuery('')}>
                  <Ionicons name="close-circle" size={17} color="#BBBBBB" />
                </TouchableOpacity>
              )}
            </View>

            {loadingUsers ? (
              <ActivityIndicator
                size="small"
                color="#FF9F4B"
                style={{ marginVertical: 28 }}
              />
            ) : filteredUsers.length > 0 ? (
              <ScrollView
                style={styles.userResultsList}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {filteredUsers.map((candidate) => {
                  const isStarting = startingChatUserId === candidate.id;
                  return (
                    <TouchableOpacity
                      key={candidate.id}
                      style={styles.userResultRow}
                      onPress={() => void handleStartChatWithUser(candidate)}
                      disabled={Boolean(startingChatUserId)}
                      activeOpacity={0.75}
                    >
                      <Avatar
                        avatarUrl={candidate.avatarUrl}
                        avatarColor={candidate.avatarColor}
                        size={40}
                      />
                      <View style={styles.userResultInfo}>
                        <Text style={styles.userResultName} numberOfLines={1}>
                          {candidate.fullName}
                        </Text>
                      </View>
                      {isStarting ? (
                        <ActivityIndicator size="small" color="#FF9F4B" />
                      ) : (
                        <Ionicons
                          name="chatbubble-outline"
                          size={18}
                          color="#FF9F4B"
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.modalEmptyState}>
                <Text style={styles.emptyTitle}>No users found</Text>
                <Text style={styles.emptyText}>
                  {userSearchQuery.trim()
                    ? 'No other users match that name.'
                    : 'No other users available right now.'}
                </Text>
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
                active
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

      {/* BOTTOM NAVIGATION */}
      <View style={[styles.bottomNavigation, { bottom: insets.bottom }]}>
        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/home' as never)}
        >
          <Ionicons name="home-outline" size={24} color="#777777" />
          <Text style={styles.navText}>Home</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/favorites' as never)}
        >
          <Ionicons name="heart-outline" size={24} color="#777777" />
          <Text style={styles.navText}>Favorites</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.addButton}
          onPress={() => router.push('/add-pet' as never)}
        >
          <Ionicons name="add" size={30} color="#FFFFFF" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/messages' as never)}
        >
          <Ionicons
            name="chatbubble-ellipses-outline"
            size={24}
            color="#FF9F4B"
          />
          <Text style={styles.activeNavText}>Messages</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => router.push('/profile' as never)}
        >
          <Ionicons name="person-outline" size={24} color="#777777" />
          <Text style={styles.navText}>Profile</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  scrollContent: {
    paddingHorizontal: 25,
    paddingTop: 0,
  },

  // HEADER
  stickyHeader: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: -25,
    paddingHorizontal: 25,
    paddingBottom: 18,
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
    backgroundColor: '#FFFFFF',
  },

  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 33,
    marginBottom: 12,
  },

  headerTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 21,
    color: '#FF9F4B',
  },

  menuButton: {
    padding: 5,
  },

  searchContainer: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 30,
    paddingLeft: 18,
    paddingRight: 5,
    marginHorizontal: 10,
  },

  searchInput: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
  },

  clearSearchButton: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },

  searchButton: {
    width: 43,
    height: 43,
    borderRadius: 25,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // RECENT CONVERSATIONS
  avatarRow: {
    alignItems: 'flex-start',
    gap: 13,
    paddingTop: 16,
    paddingBottom: 13,
  },

  addAvatarButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#F5F2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarItem: {
    width: 48,
    alignItems: 'center',
    gap: 4,
  },

  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DCD9D9',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    overflow: 'hidden',
  },

  avatarImage: {
    width: '100%',
    height: '100%',
  },

  avatarName: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#555555',
    maxWidth: 50,
  },

  // CONVERSATION LIST
  conversationList: {
    gap: 12,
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

  conversationItem: {
    position: 'relative',
    minHeight: 65,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  unreadConversationItem: {
    backgroundColor: '#FFF8F2',
  },

  conversationText: {
    flex: 1,
    marginRight: 22,
    gap: 2,
  },

  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  conversationName: {
    flexShrink: 1,
    fontFamily: 'Poppins_700Bold',
    fontSize: 14,
    color: '#271209',
  },

  matchBadge: {
    backgroundColor: '#FFF0E3',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },

  matchBadgeText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 9,
    color: '#FF9F4B',
  },

  conversationPreview: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
  },

  unreadConversationPreview: {
    color: '#8A4B19',
    fontFamily: 'Poppins_600SemiBold',
  },

  unreadDotContainer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 12,
    justifyContent: 'center',
  },

  unreadDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FF9F4B',
  },

  emptyState: {
    alignItems: 'center',
    paddingTop: 55,
    paddingHorizontal: 20,
  },

  emptyTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: '#271209',
    marginTop: 10,
  },

  emptyText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
    textAlign: 'center',
    marginTop: 4,
  },

  // NEW CHAT USER SEARCH MODAL
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },

  newChatModalCard: {
    width: '100%',
    maxHeight: '72%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    elevation: 8,
  },

  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },

  modalTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
  },

  modalSearchBox: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 25,
    paddingHorizontal: 14,
    gap: 8,
    marginBottom: 12,
  },

  modalSearchInput: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
  },

  userResultsList: {
    maxHeight: 300,
  },

  userResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F3F3',
  },

  userResultInfo: {
    flex: 1,
    minWidth: 0,
  },

  userResultName: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: '#271209',
  },

  modalEmptyState: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 12,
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

  // BOTTOM NAVIGATION
  bottomNavigation: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 70,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderTopColor: '#EEEEEE',
    elevation: 10,
  },

  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },

  navText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 8,
    color: '#777777',
  },

  activeNavText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 8,
    color: '#FF9F4B',
  },

  addButton: {
    width: 48,
    height: 48,
    borderRadius: 25,
    backgroundColor: '#FF9F4B',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 5,
  },
});