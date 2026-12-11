import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { decode } from 'base64-arraybuffer';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  type ComponentRef,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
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
import { supabase } from '../services/supabase';

const SEEN_ADOPTION_REQUESTS_KEY = '@pawlink_seen_adoption_requests';

type PhotoAttachment = {
  uri: string;
  base64?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
};

type ChatMessage = {
  id: string;
  text: string;
  mediaType?: 'image';
  mediaUrl?: string;
  isMine: boolean;
  isSeen: boolean;
  createdAt?: string;
};

const MEDIA_BUCKET = 'chat-media';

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

const formatMessageTime = (isoString?: string) => {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';

  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const period = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;

  return `${hours}:${minutes} ${period}`;
};

const parseMessageContent = (
  rawContent: unknown
): {
  text: string;
  mediaType?: 'image';
  mediaUrl?: string;
} => {
  const str = String(rawContent ?? '');
  if (!str.startsWith('{')) {
    return { text: str };
  }

  try {
    const parsed = JSON.parse(str);
    if (
      parsed &&
      parsed.mediaType === 'image' &&
      typeof parsed.mediaUrl === 'string'
    ) {
      return {
        text: typeof parsed.text === 'string' ? parsed.text : '',
        mediaType: 'image',
        mediaUrl: parsed.mediaUrl,
      };
    }
  } catch {
    // Plain text message starting with '{'
  }

  return { text: str };
};

const serializeMessageContent = (payload: {
  text: string;
  mediaType?: 'image';
  mediaUrl?: string;
}) => {
  if (payload.mediaType === 'image' && payload.mediaUrl) {
    return JSON.stringify({
      text: payload.text,
      mediaType: 'image',
      mediaUrl: payload.mediaUrl,
    });
  }
  return payload.text;
};

const getPreviewText = (payload: { text: string; mediaType?: 'image' }) => {
  if (payload.mediaType === 'image') {
    return payload.text ? `📷 ${payload.text}` : '📷 Sent a photo';
  }
  return payload.text;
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

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, isAdmin } = useAuth();
  const contextUserId = resolveAuthUserId(profile, firebaseUser);
  const [resolvedUserId, setResolvedUserId] = useState(contextUserId);
  const activeUserId = contextUserId || resolvedUserId;

  const params = useLocalSearchParams<{
    conversationId?: string | string[];
    firstName?: string | string[];
    fullName?: string | string[];
    otherUserName?: string | string[];
    avatarUrl?: string | string[];
    avatar_url?: string | string[];
  }>();

  const getParam = (value?: string | string[]) =>
    Array.isArray(value) ? value[0] : value;

  const conversationId = getParam(params.conversationId)?.trim();
  const fullName = getParam(params.fullName);
  const firstName = getParam(params.firstName);
  const otherUserName = getParam(params.otherUserName);
  const avatarUri = (
    getParam(params.avatarUrl) || getParam(params.avatar_url)
  )?.trim();
  const displayName =
    toTitleCase(otherUserName || fullName || firstName) || 'PawLink Member';

  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const needsInitialBottomScrollRef = useRef(true);
  const contentHeightRef = useRef(0);

  const [messageText, setMessageText] = useState('');
  const [selectedPhoto, setSelectedPhoto] = useState<PhotoAttachment | null>(
    null
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [isListVisible, setIsListVisible] = useState(false);
  const [sending, setSending] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [viewingImageUrl, setViewingImageUrl] = useState<string | null>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  const menuSlide = useRef(new Animated.Value(270)).current;

  const getEffectiveUserId = useCallback(async (): Promise<string> => {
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
    const uid = await getEffectiveUserId();
    if (!uid) {
      setNotificationCount(0);
      return;
    }

    try {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', uid)
        .eq('is_read', false);

      if (!error && typeof count === 'number') {
        setNotificationCount(count);
      }
    } catch {
      // Keep existing count if notifications query fails
    }
  }, [getEffectiveUserId]);

  const fetchUnseenMessageCount = useCallback(async () => {
    const uid = await getEffectiveUserId();
    if (!uid) {
      setUnseenMessageCount(0);
      return;
    }

    try {
      const count = await queryUnseenMessagesCount(uid);
      setUnseenMessageCount(count);
    } catch {
      // Keep existing count if messages query fails
    }
  }, [getEffectiveUserId]);

  const fetchUnreviewedAdoptionCount = useCallback(async () => {
    const uid = await getEffectiveUserId();
    if (!uid) {
      setUnreviewedAdoptionCount(0);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('adoption_requests')
        .select('id, status')
        .eq('owner_id', uid)
        .eq('status', 'Pending');

      if (error || !data) {
        setUnreviewedAdoptionCount(0);
        return;
      }

      const rawSeen = await AsyncStorage.getItem(
        `${SEEN_ADOPTION_REQUESTS_KEY}_${uid}`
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
  }, [getEffectiveUserId]);

  const scrollToBottom = useCallback((animated: boolean) => {
    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollToEnd({ animated });
    });
  }, []);

  const revealAtBottom = useCallback(() => {
    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollToEnd({ animated: false });
      requestAnimationFrame(() => {
        scrollViewRef.current?.scrollToEnd({ animated: false });
        setIsListVisible(true);
      });
    });
  }, []);

  const mapRowToMessage = useCallback(
    (row: any, userIdOverride?: string): ChatMessage => {
      const senderId = String(row.sender_id ?? '').trim();
      const uid = (userIdOverride ?? activeUserId).trim();
      const parsed = parseMessageContent(row.content);
      return {
        id: String(row.id),
        text: parsed.text,
        mediaType: parsed.mediaType,
        mediaUrl: parsed.mediaUrl,
        isMine: Boolean(uid && senderId === uid),
        isSeen: Boolean(row.seen_at),
        createdAt: row.created_at,
      };
    },
    [activeUserId]
  );

  const markIncomingMessagesAsSeen = useCallback(
    async (userIdOverride?: string) => {
      const uid = (userIdOverride ?? activeUserId).trim();
      if (!conversationId || !uid) return;

      const seenAt = new Date().toISOString();

      try {
        const { error } = await supabase
          .from('messages')
          .update({ seen_at: seenAt })
          .eq('conversation_id', conversationId)
          .neq('sender_id', uid)
          .is('seen_at', null);

        if (error) {
          console.error(
            'Error marking incoming messages as seen:',
            error.message
          );
        } else {
          void fetchUnseenMessageCount();
        }
      } catch (err) {
        console.error(
          'Unexpected error marking incoming messages as seen:',
          err
        );
      }
    },
    [conversationId, activeUserId, fetchUnseenMessageCount]
  );

  const fetchMessages = useCallback(async () => {
    if (!conversationId) {
      setMessages([]);
      setLoadingMessages(false);
      setIsListVisible(true);
      return;
    }

    needsInitialBottomScrollRef.current = true;
    setIsListVisible(false);
    setLoadingMessages(true);

    try {
      const uid = await getEffectiveUserId();
      const { data, error } = await supabase
        .from('messages')
        .select(
          'id, conversation_id, sender_id, content, seen_at, created_at'
        )
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });

      if (error) {
        console.error('Error loading messages:', error.message);
        setIsListVisible(true);
        return;
      }

      const mapped = (data ?? []).map((row: any) => mapRowToMessage(row, uid));
      setMessages(mapped);

      if (mapped.length === 0) {
        needsInitialBottomScrollRef.current = false;
        setIsListVisible(true);
      }

      await markIncomingMessagesAsSeen(uid);
    } catch (err) {
      console.error('Unexpected error loading messages:', err);
      setIsListVisible(true);
    } finally {
      setLoadingMessages(false);
    }
  }, [
    conversationId,
    getEffectiveUserId,
    mapRowToMessage,
    markIncomingMessagesAsSeen,
  ]);

  useFocusEffect(
    useCallback(() => {
      void fetchMessages();
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      fetchMessages,
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (
      !loadingMessages &&
      messages.length > 0 &&
      needsInitialBottomScrollRef.current &&
      contentHeightRef.current > 0
    ) {
      needsInitialBottomScrollRef.current = false;
      revealAtBottom();
    }
  }, [loadingMessages, messages.length, revealAtBottom]);

  useEffect(() => {
    if (!conversationId && !activeUserId) return;

    const channelName = `chat:${conversationId || 'global'}:${activeUserId || 'anon'}:${Date.now()}`;
    const channel = supabase.channel(channelName);

    if (conversationId) {
      channel
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
            filter: `conversation_id=eq.${conversationId}`,
          },
          (payload) => {
            const incoming = mapRowToMessage(payload.new);
            setMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) {
                return prev;
              }
              return [...prev, incoming];
            });
            if (!incoming.isMine) {
              void markIncomingMessagesAsSeen();
            }
            void fetchUnseenMessageCount();
            scrollToBottom(true);
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'messages',
            filter: `conversation_id=eq.${conversationId}`,
          },
          (payload) => {
            const updated = mapRowToMessage(payload.new);
            setMessages((prev) =>
              prev.map((m) => (m.id === updated.id ? updated : m))
            );
            void fetchUnseenMessageCount();
          }
        );
    }

    if (activeUserId) {
      channel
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
    }

    channel.subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [
    conversationId,
    activeUserId,
    mapRowToMessage,
    markIncomingMessagesAsSeen,
    scrollToBottom,
    fetchNotificationCount,
    fetchUnseenMessageCount,
    fetchUnreviewedAdoptionCount,
  ]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUri]);

  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSubscription = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
      scrollToBottom(true);
    });

    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, [scrollToBottom]);

  // SIDE MENU ANIMATION
  const openMenu = () => {
    Keyboard.dismiss();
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

      showUnavailable(item);
    });
  };

  const pickPhoto = async (source: 'gallery' | 'camera') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            'Permission Needed',
            'Please allow camera access to take a photo.'
          );
          return;
        }

        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.8,
          base64: true,
        });

        if (!result.canceled && result.assets[0]) {
          const asset = result.assets[0];
          setSelectedPhoto({
            uri: asset.uri,
            base64: asset.base64,
            mimeType: asset.mimeType || 'image/jpeg',
            fileName: asset.fileName,
          });
        }
        return;
      }

      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Permission Needed',
          'Please allow photo library access to attach a photo.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setSelectedPhoto({
          uri: asset.uri,
          base64: asset.base64,
          mimeType: asset.mimeType || 'image/jpeg',
          fileName: asset.fileName,
        });
      }
    } catch (err: any) {
      Alert.alert(
        'Attachment Error',
        err?.message || 'Could not select photo.'
      );
    }
  };

  const handleAttachPress = () => {
    if (sending) return;

    Alert.alert('Send Photo', 'Choose how you want to add a photo', [
      {
        text: 'Photo from Gallery',
        onPress: () => void pickPhoto('gallery'),
      },
      {
        text: 'Take Photo',
        onPress: () => void pickPhoto('camera'),
      },
      {
        text: 'Cancel',
        style: 'cancel',
      },
    ]);
  };

  const uploadPhotoToStorage = async (
    photo: PhotoAttachment,
    uid: string
  ): Promise<string> => {
    if (!conversationId || !uid) {
      throw new Error('Missing conversation or user ID.');
    }

    if (!photo.base64) {
      throw new Error('Could not read selected photo data for upload.');
    }

    const extFromName = photo.fileName?.split('.').pop()?.toLowerCase();
    const extFromMime = photo.mimeType?.split('/').pop()?.toLowerCase();
    const ext = extFromName || extFromMime || 'jpg';

    const fileName = `${Date.now()}.${ext}`;
    const filePath = `${conversationId}/${uid}/${fileName}`;

    const rawMime = photo.mimeType?.toLowerCase() || '';
    const contentType = rawMime.startsWith('image/')
      ? rawMime
      : ext === 'png'
        ? 'image/png'
        : 'image/jpeg';

    const uploadBody = new Uint8Array(decode(photo.base64));

    const { error } = await supabase.storage
      .from(MEDIA_BUCKET)
      .upload(filePath, uploadBody, {
        contentType,
        upsert: false,
      });

    if (error) {
      console.error('Storage upload error:', {
        message: error.message,
        statusCode: (error as any)?.statusCode,
        error,
      });
      throw error;
    }

    const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(filePath);
    if (!data?.publicUrl) {
      throw new Error('Could not get public URL for uploaded photo.');
    }

    return data.publicUrl;
  };

  const sendMessage = async () => {
    const trimmedMessage = messageText.trim();
    const photoToSend = selectedPhoto;

    if ((!trimmedMessage && !photoToSend) || sending) return;

    if (!conversationId) {
      Alert.alert('Chat Error', 'Missing conversation ID.');
      return;
    }

    const uid = await getEffectiveUserId();
    if (!uid) {
      Alert.alert('Sign In Required', 'Please sign in to send messages.');
      return;
    }

    setSending(true);
    setMessageText('');
    setSelectedPhoto(null);

    try {
      let uploadedUrl: string | undefined;
      if (photoToSend) {
        uploadedUrl = await uploadPhotoToStorage(photoToSend, uid);
      }

      const contentToSave = serializeMessageContent({
        text: trimmedMessage,
        mediaType: photoToSend ? 'image' : undefined,
        mediaUrl: uploadedUrl,
      });

      const { data, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: uid,
          content: contentToSave,
          seen_at: null,
        })
        .select(
          'id, conversation_id, sender_id, content, seen_at, created_at'
        )
        .single();

      if (error) {
        console.error('Message insert error:', error);
        throw error;
      }

      const saved = mapRowToMessage(data, uid);
      setMessages((currentMessages) => {
        if (currentMessages.some((m) => m.id === saved.id)) {
          return currentMessages;
        }
        return [...currentMessages, saved];
      });

      const previewText = getPreviewText({
        text: trimmedMessage,
        mediaType: photoToSend ? 'image' : undefined,
      });

      const { error: convoError } = await supabase
        .from('conversations')
        .update({
          last_message: previewText,
          updated_at: new Date().toISOString(),
        })
        .eq('id', conversationId);

      if (convoError) {
        console.error(
          'Error updating conversation preview:',
          convoError.message
        );
      }

      void fetchUnseenMessageCount();
      scrollToBottom(true);
    } catch (err: any) {
      console.error('Send message failed:', err);
      setMessageText(trimmedMessage);
      if (photoToSend) {
        setSelectedPhoto(photoToSend);
      }
      Alert.alert('Send Failed', err?.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const canSend = Boolean((messageText.trim() || selectedPhoto) && !sending);
  const showAvatarImage = Boolean(avatarUri) && !avatarFailed;

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        {/* HEADER */}
        <View style={[styles.headerContainer, { paddingTop: insets.top + 8 }]}>
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => router.back()}
              activeOpacity={0.7}
            >
              <Ionicons name="arrow-back" size={23} color="#271209" />
            </TouchableOpacity>

            <View style={styles.avatar}>
              {showAvatarImage ? (
                <Image
                  source={{ uri: avatarUri }}
                  style={styles.avatarImage}
                  resizeMode="cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <Ionicons name="person" size={26} color="#FFFFFF" />
              )}
            </View>

            <View style={styles.headerInfo}>
              <Text style={styles.headerName} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.headerSubtitle}>Owner</Text>
            </View>

            <TouchableOpacity
              style={styles.menuButton}
              onPress={openMenu}
              activeOpacity={0.7}
            >
              <Ionicons name="menu" size={25} color="#271209" />
            </TouchableOpacity>
          </View>
        </View>

        {/* CHAT MESSAGES */}
        <ScrollView
          ref={scrollViewRef}
          style={[
            styles.chatArea,
            { opacity: loadingMessages || isListVisible ? 1 : 0 },
          ]}
          contentContainerStyle={styles.chatContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onContentSizeChange={(_, h) => {
            contentHeightRef.current = h;
            if (
              !loadingMessages &&
              messages.length > 0 &&
              needsInitialBottomScrollRef.current &&
              h > 0
            ) {
              needsInitialBottomScrollRef.current = false;
              revealAtBottom();
            }
          }}
        >
          {loadingMessages ? (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color="#FF9F4B" />
            </View>
          ) : (
            messages.map((message) => {
              const formattedTime = formatMessageTime(message.createdAt);

              return (
                <View
                  key={message.id}
                  style={[
                    styles.messageRow,
                    message.isMine
                      ? styles.myMessageRow
                      : styles.theirMessageRow,
                  ]}
                >
                  <View
                    style={
                      message.isMine
                        ? styles.myMessageGroup
                        : styles.theirMessageGroup
                    }
                  >
                    <View
                      style={[
                        styles.messageBubble,
                        message.isMine
                          ? styles.myMessageBubble
                          : styles.theirMessageBubble,
                      ]}
                    >
                      {message.mediaType === 'image' && message.mediaUrl ? (
                        <TouchableOpacity
                          onPress={() => setViewingImageUrl(message.mediaUrl!)}
                          activeOpacity={0.85}
                        >
                          <Image
                            source={{ uri: message.mediaUrl }}
                            style={styles.attachmentImage}
                            resizeMode="cover"
                          />
                        </TouchableOpacity>
                      ) : null}

                      {message.text ? (
                        <Text
                          style={[
                            styles.messageText,
                            message.mediaUrl && styles.mediaCaptionSpacing,
                          ]}
                        >
                          {message.text}
                        </Text>
                      ) : null}

                      {message.isMine && (
                        <Ionicons
                          name={message.isSeen ? 'checkmark-done' : 'checkmark'}
                          size={13}
                          color={
                            message.isSeen
                              ? '#FFF3E8'
                              : 'rgba(255, 243, 232, 0.78)'
                          }
                          style={styles.messageCheck}
                        />
                      )}
                    </View>

                    {formattedTime ? (
                      <Text
                        style={[
                          styles.messageTimestamp,
                          message.isMine
                            ? styles.myMessageTimestamp
                            : styles.theirMessageTimestamp,
                        ]}
                      >
                        {formattedTime}
                      </Text>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        {/* SELECTED PHOTO PREVIEW */}
        {selectedPhoto && (
          <View style={styles.previewBar}>
            <Image
              source={{ uri: selectedPhoto.uri }}
              style={styles.previewThumbnail}
              resizeMode="cover"
            />

            <Text style={styles.previewLabel} numberOfLines={1}>
              {selectedPhoto.fileName || 'Photo attached'}
            </Text>

            <TouchableOpacity
              style={styles.removePreviewButton}
              onPress={() => setSelectedPhoto(null)}
              activeOpacity={0.7}
            >
              <Ionicons name="close-circle" size={22} color="#777777" />
            </TouchableOpacity>
          </View>
        )}

        {/* MESSAGE INPUT */}
        <View
          style={[
            styles.inputArea,
            {
              paddingBottom: keyboardVisible
                ? 8
                : Math.max(insets.bottom, 12),
            },
          ]}
        >
          <View style={styles.inputBox}>
            <TextInput
              style={styles.messageInput}
              value={messageText}
              onChangeText={setMessageText}
              placeholder="Type message..."
              placeholderTextColor="#8E8A8A"
              multiline
              maxLength={2000}
              textAlignVertical="center"
            />

            <TouchableOpacity
              style={styles.attachmentButton}
              activeOpacity={0.7}
              onPress={handleAttachPress}
              disabled={sending}
            >
              <Ionicons name="attach" size={23} color="#383838" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
            onPress={() => void sendMessage()}
            disabled={!canSend}
            activeOpacity={0.8}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="send" size={22} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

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

      {/* IN-APP PHOTO VIEWER MODAL */}
      <Modal
        visible={Boolean(viewingImageUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setViewingImageUrl(null)}
      >
        <View style={styles.viewerBackdrop}>
          <TouchableOpacity
            style={[styles.viewerCloseButton, { top: insets.top + 14 }]}
            onPress={() => setViewingImageUrl(null)}
            activeOpacity={0.8}
          >
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </TouchableOpacity>

          {viewingImageUrl ? (
            <Image
              source={{ uri: viewingImageUrl }}
              style={styles.fullScreenImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  keyboardContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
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
    height: 62,
    flexDirection: 'row',
    alignItems: 'center',
  },

  backButton: {
    width: 35,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },

  menuButton: {
    width: 35,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },

  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DCD9D9',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    marginRight: 9,
    overflow: 'hidden',
  },

  avatarImage: {
    width: '100%',
    height: '100%',
  },

  headerInfo: {
    flex: 1,
    justifyContent: 'center',
  },

  headerName: {
    color: '#271209',
    fontSize: 18,
    fontFamily: 'Poppins_700Bold',
  },

  headerSubtitle: {
    color: '#777777',
    fontSize: 10,
    fontFamily: 'Poppins_400Regular',
    marginTop: -5,
  },

  // CHAT
  chatArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },

  chatContent: {
    flexGrow: 1,
    paddingHorizontal: 19,
    paddingTop: 24,
    paddingBottom: 18,
  },

  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },

  messageRow: {
    width: '100%',
    flexDirection: 'row',
    marginBottom: 14,
  },

  myMessageRow: {
    justifyContent: 'flex-end',
  },

  theirMessageRow: {
    justifyContent: 'flex-start',
  },

  myMessageGroup: {
    maxWidth: '83%',
    alignItems: 'flex-end',
  },

  theirMessageGroup: {
    maxWidth: '83%',
    alignItems: 'flex-start',
  },

  messageBubble: {
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },

  myMessageBubble: {
    backgroundColor: '#F3A04F',
    borderBottomRightRadius: 5,
  },

  theirMessageBubble: {
    backgroundColor: '#F8D477',
    borderBottomLeftRadius: 5,
  },

  attachmentImage: {
    width: 210,
    height: 165,
    borderRadius: 10,
  },

  mediaCaptionSpacing: {
    marginTop: 6,
  },

  messageText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'Poppins_500Medium',
    lineHeight: 18,
  },

  messageCheck: {
    alignSelf: 'flex-end',
    marginTop: 2,
    marginBottom: -2,
    marginRight: -2,
  },

  messageTimestamp: {
    color: '#8E8A8A',
    fontSize: 10,
    fontFamily: 'Poppins_400Regular',
    marginTop: 4,
  },

  myMessageTimestamp: {
    textAlign: 'right',
    marginRight: 2,
  },

  theirMessageTimestamp: {
    textAlign: 'left',
    marginLeft: 2,
  },

  // ATTACHMENT PREVIEW
  previewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F5F7',
    marginHorizontal: 14,
    marginBottom: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    gap: 10,
  },

  previewThumbnail: {
    width: 42,
    height: 42,
    borderRadius: 8,
  },

  previewLabel: {
    flex: 1,
    color: '#271209',
    fontSize: 12,
    fontFamily: 'Poppins_500Medium',
  },

  removePreviewButton: {
    padding: 2,
  },

  // MESSAGE INPUT
  inputArea: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 14,
    paddingTop: 9,
    backgroundColor: '#FFFFFF',
    zIndex: 5,
  },

  inputBox: {
    flex: 1,
    minHeight: 48,
    maxHeight: 110,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F4F2F2',
    borderRadius: 24,
    paddingLeft: 17,
    paddingRight: 8,
    marginRight: 8,
  },

  messageInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 104,
    paddingTop: 10,
    paddingBottom: 10,
    color: '#292929',
    opacity: 1,
    fontSize: 14,
    fontFamily: 'Poppins_400Regular',
  },

  attachmentButton: {
    width: 30,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },

  sendButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#56A5FB',
    alignItems: 'center',
    justifyContent: 'center',
  },

  sendButtonDisabled: {
    backgroundColor: '#56A5FB',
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

  // IN-APP PHOTO VIEWER
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },

  viewerCloseButton: {
    position: 'absolute',
    right: 18,
    zIndex: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  fullScreenImage: {
    width: '100%',
    height: '80%',
  },
});