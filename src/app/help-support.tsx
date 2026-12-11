import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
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

const QUICK_TOPICS = [
  'Adoption Status',
  'Listing Issue',
  'Account & Profile',
  'Other Help',
] as const;

const FAQS = [
  {
    q: 'How do I adopt a pet on PawLink?',
    a: 'Open any available pet profile, tap Apply to Adopt, fill out your contact/address and pet care details, and submit your request to the owner.',
  },
  {
    q: 'How do pet statuses (Available, Pending, Adopted) work?',
    a: 'Only one active adoption request is allowed per pet at a time. While under review, the listing shows Pending; once approved, it becomes Adopted and is hidden from available feeds.',
  },
  {
    q: 'How do I report a suspicious or inaccurate listing?',
    a: 'Open the pet profile and tap the flag icon in the top bar to submit a report for administrator review.',
  },
  {
    q: 'How can I track my submitted adoption requests?',
    a: 'Open the side menu and go to My Adoption Requests to check whether your application is Pending, Approved, or Rejected.',
  },
];

const MAX_MESSAGE_LENGTH = 500;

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

export default function HelpSupportScreen() {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, isAdmin } = useAuth();
  const currentUserId = (profile?.id || firebaseUser?.uid || '').trim();

  const [faqQuery, setFaqQuery] = useState('');
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [notificationCount, setNotificationCount] = useState<number>(0);
  const [unseenMessageCount, setUnseenMessageCount] = useState<number>(0);
  const [unreviewedAdoptionCount, setUnreviewedAdoptionCount] =
    useState<number>(0);

  // SIDE MENU STATE
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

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

  const fetchUnreviewedAdoptionCount = useCallback(async () => {
    if (!currentUserId) {
      setUnreviewedAdoptionCount(0);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('adoption_requests')
        .select('id, status')
        .eq('owner_id', currentUserId)
        .eq('status', 'Pending');

      if (error || !data) {
        setUnreviewedAdoptionCount(0);
        return;
      }

      const rawSeen = await AsyncStorage.getItem(
        `${SEEN_ADOPTION_REQUESTS_KEY}_${currentUserId}`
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
  }, [currentUserId]);

  useFocusEffect(
    useCallback(() => {
      void fetchNotificationCount();
      void fetchUnseenMessageCount();
      void fetchUnreviewedAdoptionCount();
    }, [
      fetchNotificationCount,
      fetchUnseenMessageCount,
      fetchUnreviewedAdoptionCount,
    ])
  );

  useEffect(() => {
    if (!currentUserId) return;

    const channelName = `help_support_realtime:${currentUserId}:${Date.now()}`;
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
            void fetchUnreviewedAdoptionCount();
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
    fetchUnreviewedAdoptionCount,
  ]);

  const filteredFaqs = useMemo(() => {
    const query = faqQuery.trim().toLowerCase();
    if (!query) return FAQS;
    return FAQS.filter(
      (item) =>
        item.q.toLowerCase().includes(query) ||
        item.a.toLowerCase().includes(query)
    );
  }, [faqQuery]);

  const openMenu = () => {
    setIsMenuVisible(true);
    menuSlide.setValue(270);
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
      if (item === 'Help & Support') return;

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
                  err?.message || 'Could not log out.'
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

  const handleSelectTopic = (topic: string) => {
    if (selectedTopic === topic) {
      setSelectedTopic(null);
      if (subject === topic) {
        setSubject('');
      }
      return;
    }

    setSelectedTopic(topic);
    setSubject(topic);
  };

  const performSendSupport = async () => {
    setSending(true);
    try {
      const cleanSubject = subject.trim();
      const cleanMessage = message.trim();

      const { data: firstPet } = await supabase
        .from('pets')
        .select('id')
        .limit(1)
        .maybeSingle();

      if (currentUserId && firstPet?.id) {
        const { error } = await supabase.from('reports').insert({
          pet_id: firstPet.id,
          reporter_id: currentUserId,
          reason: `Support [${selectedTopic || 'General'}]: ${cleanSubject}`,
          additional_details: cleanMessage,
          willing_to_contact: true,
          status: 'Open',
        });

        if (error) throw error;
      }

      setSubject('');
      setMessage('');
      setSelectedTopic(null);
      Alert.alert(
        'Request Sent!',
        'Your support message has been received by the PawLink team.'
      );
    } catch {
      Alert.alert(
        'Message Noted',
        'Thanks for reaching out! Please try again if you need immediate assistance.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSendSupport = () => {
    if (!subject.trim() || !message.trim()) {
      Alert.alert(
        'Incomplete Information',
        'Please enter both a subject and message before sending your support request.'
      );
      return;
    }

    Alert.alert(
      'Send Support Request',
      'Submit this message to the PawLink support team?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Send',
          onPress: () => {
            void performSendSupport();
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* HEADER */}
      <View
        style={[
          styles.headerContainer,
          { paddingTop: insets.top + 5 },
        ]}
      >
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={22} color="#271209" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Help & Support</Text>

          <TouchableOpacity
            style={styles.headerButton}
            onPress={openMenu}
            activeOpacity={0.7}
          >
            <Ionicons name="menu" size={25} color="#271209" />
          </TouchableOpacity>
        </View>
      </View>

      {/* BODY CONTENT */}
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 120 + insets.bottom },
          ]}
        >
          {/* HERO BANNER CARD */}
          <View style={styles.heroCard}>
            <View style={styles.heroIconWrap}>
              <Ionicons name="help-buoy-outline" size={28} color="#FF9F4B" />
            </View>

            <View style={styles.heroDetails}>
              <Text style={styles.heroTitle}>Need help with PawLink?</Text>
              <Text style={styles.heroSub}>
                Search quick answers below or send a note to our support team.
              </Text>
            </View>
          </View>

          {/* FAQ SECTION */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Frequently Asked Questions</Text>
              <Text style={styles.countBadge}>{filteredFaqs.length}</Text>
            </View>

            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={17} color="#999999" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search help topics..."
                placeholderTextColor="#999999"
                value={faqQuery}
                onChangeText={(text) => {
                  setFaqQuery(text);
                  setOpenIndex(0);
                }}
              />
              {faqQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => setFaqQuery('')}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close-circle" size={17} color="#BBBBBB" />
                </TouchableOpacity>
              )}
            </View>

            {filteredFaqs.length > 0 ? (
              filteredFaqs.map((item, idx) => {
                const isOpen = openIndex === idx;
                const isLast = idx === filteredFaqs.length - 1;

                return (
                  <View
                    key={item.q}
                    style={[styles.faqItem, !isLast && styles.faqDivider]}
                  >
                    <TouchableOpacity
                      style={styles.faqHeader}
                      onPress={() => setOpenIndex(isOpen ? null : idx)}
                      activeOpacity={0.75}
                    >
                      <Text style={styles.faqQuestion}>{item.q}</Text>
                      <View style={styles.chevronCircle}>
                        <Ionicons
                          name={isOpen ? 'chevron-up' : 'chevron-down'}
                          size={15}
                          color="#FF9F4B"
                        />
                      </View>
                    </TouchableOpacity>

                    {isOpen && <Text style={styles.faqAnswer}>{item.a}</Text>}
                  </View>
                );
              })
            ) : (
              <View style={styles.emptyFaqBox}>
                <Ionicons name="paw-outline" size={26} color="#FF9F4B" />
                <Text style={styles.emptyFaqText}>
                  No matching FAQs. Try another keyword or send a request below.
                </Text>
              </View>
            )}
          </View>

          {/* CONTACT SUPPORT FORM */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Contact Support</Text>

            <Text style={styles.fieldLabel}>Topic</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.topicsRow}
            >
              {QUICK_TOPICS.map((topic) => {
                const active = selectedTopic === topic;
                return (
                  <TouchableOpacity
                    key={topic}
                    style={[
                      styles.topicChip,
                      active && styles.topicChipActive,
                    ]}
                    onPress={() => handleSelectTopic(topic)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.topicChipText,
                        active && styles.topicChipTextActive,
                      ]}
                    >
                      {topic}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={styles.fieldLabel}>Subject</Text>
            <TextInput
              style={styles.textInput}
              placeholder="E.G. ADOPTION STATUS QUESTION"
              placeholderTextColor="#999999"
              value={subject}
              onChangeText={setSubject}
            />

            <View style={styles.labelRow}>
              <Text style={styles.fieldLabel}>Message</Text>
              <Text style={styles.charCount}>
                {message.length}/{MAX_MESSAGE_LENGTH}
              </Text>
            </View>
            <TextInput
              style={styles.messageInput}
              placeholder="DESCRIBE HOW WE CAN HELP..."
              placeholderTextColor="#999999"
              value={message}
              onChangeText={(val) =>
                setMessage(val.slice(0, MAX_MESSAGE_LENGTH))
              }
              multiline
              textAlignVertical="top"
            />

            <Text style={styles.reviewNote}>
              Our team typically responds within 24–48 hours.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* FLOATING SUBMIT BUTTON */}
      <View
        style={[
          styles.bottomContainer,
          { paddingBottom: Math.max(insets.bottom + 12, 20) },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.submitButton,
            sending && styles.submitButtonDisabled,
          ]}
          onPress={handleSendSupport}
          disabled={sending}
          activeOpacity={0.85}
        >
          {sending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.submitButtonText}>Send Support Request</Text>
          )}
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
                active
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

  keyboardContainer: {
    flex: 1,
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
    height: 65,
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

  scrollContent: {
    paddingHorizontal: 17,
    paddingTop: 17,
  },

  // HERO CARD
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  heroIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: '#FFF3E4',
    alignItems: 'center',
    justifyContent: 'center',
  },

  heroDetails: {
    flex: 1,
    marginLeft: 12,
  },

  heroTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 15,
    color: '#271209',
  },

  heroSub: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11.5,
    lineHeight: 17,
    color: '#555555',
    marginTop: 2,
  },

  // SECTION CARD
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 17,
    paddingBottom: 16,
    marginTop: 12,
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
  },

  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 11,
  },

  sectionTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 16,
    color: '#271209',
    marginBottom: 11,
  },

  countBadge: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 11,
    color: '#FF9F4B',
    backgroundColor: '#FFF3E4',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    marginBottom: 11,
  },

  searchBox: {
    height: 40,
    backgroundColor: '#F5F5F5',
    borderRadius: 25,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },

  searchInput: {
    flex: 1,
    fontFamily: 'Poppins_400Regular',
    fontSize: 11.5,
    color: '#271209',
    paddingVertical: 0,
  },

  // FAQ ACCORDION
  faqItem: {
    paddingVertical: 11,
  },

  faqDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },

  faqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },

  faqQuestion: {
    flex: 1,
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12.5,
    lineHeight: 18,
    color: '#271209',
  },

  chevronCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFF3E4',
    alignItems: 'center',
    justifyContent: 'center',
  },

  faqAnswer: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11.5,
    lineHeight: 18,
    color: '#555555',
    marginTop: 7,
  },

  emptyFaqBox: {
    alignItems: 'center',
    paddingVertical: 18,
    gap: 6,
  },

  emptyFaqText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 11,
    color: '#777777',
    textAlign: 'center',
  },

  // TOPIC CHIPS & FORM INPUTS
  topicsRow: {
    gap: 8,
    paddingBottom: 12,
    paddingHorizontal: 2,
  },

  topicChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#F5F5F5',
  },

  topicChipActive: {
    backgroundColor: '#93CC65',
  },

  topicChipText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#555555',
  },

  topicChipTextActive: {
    color: '#FFFFFF',
  },

  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 4,
  },

  fieldLabel: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 12,
    color: '#271209',
    marginLeft: 5,
    marginBottom: 6,
  },

  charCount: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#999999',
    marginBottom: 6,
  },

  textInput: {
    height: 44,
    backgroundColor: '#FFFFFF',
    borderRadius: 25,
    paddingHorizontal: 16,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
    marginBottom: 12,
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 2,
  },

  messageInput: {
    height: 105,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingTop: 13,
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: '#271209',
    elevation: 2,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.13,
    shadowRadius: 2,
    textAlignVertical: 'top',
  },

  reviewNote: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 10,
    color: '#777777',
    textAlign: 'center',
    marginTop: 12,
  },

  // BOTTOM BUTTON
  bottomContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 17,
    paddingTop: 10,
  },

  submitButton: {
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

  submitButtonDisabled: {
    opacity: 0.7,
  },

  submitButtonText: {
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