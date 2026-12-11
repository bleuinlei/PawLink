
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  RefreshControl,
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
import { auth } from '../../services/firebaseConfig';
import {
  supabase,
  type PetListing,
  type PetReport,
} from '../../services/supabase';

type ReportKind = 'pet' | 'support';
type FilterTab = 'All' | 'Pet Reports' | 'Support';
type ReportStatus = 'Open' | 'Reviewed' | 'Resolved' | 'Dismissed';

interface ReportRow extends Omit<PetReport, 'pet_id'> {
  pet_id?: string | null;
  report_kind?: ReportKind | string | null;
  subject?: string | null;
  reporter_name?: string | null;
}

interface EnrichedReport extends ReportRow {
  pet?: PetListing;
  reporterName?: string;
  reportKind: ReportKind;
  displayTitle: string;
  displayReason: string;
}

const ADMIN_MENU_ROUTES: Record<string, string> = {
  'Admin Panel': '/admin',
  'Manage Users': '/admin/manage-users',
  'Manage Pet Listings': '/admin/manage-pets',
  Reports: '/admin/reports',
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

function hasValidPetId(petId?: string | null): boolean {
  if (!petId) return false;
  const normalized = String(petId).trim().toLowerCase();
  return !PLACEHOLDER_PET_IDS.has(normalized);
}

function isResolvedStatus(status?: string | null): boolean {
  return String(status ?? '').trim().toLowerCase() === 'resolved';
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

export default function ReportedListingsScreen() {
  const insets = useSafeAreaInsets();
  const { profile, firebaseUser, setAdminBrowseAsUser } = useAuth();

  const userId =
    profile?.id || firebaseUser?.uid || auth.currentUser?.uid || null;

  const [reports, setReports] = useState<EnrichedReport[]>([]);
  const [searchText, setSearchText] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<FilterTab>('All');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);

  const isAnimatingMenuRef = useRef(false);
  const menuSlide = useRef(new Animated.Value(270)).current;

  const loadReports = useCallback(
    async ({ showSpinner = false }: { showSpinner?: boolean } = {}) => {
      if (showSpinner) {
        setLoading(true);
      }

      try {
        const { data: repData, error } = await supabase
          .from('reports')
          .select('*')
          .neq('status', 'Resolved')
          .order('created_at', { ascending: false });

        if (error) {
          console.error('Error fetching reports:', error.message);
          setReports([]);
          return;
        }

        const rows = ((repData as ReportRow[]) ?? []).filter(
          (r) => !isResolvedStatus(r.status)
        );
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

        const reporterIds = Array.from(
          new Set(rows.map((r) => r.reporter_id).filter(Boolean))
        );

        let petMap: Record<string, PetListing> = {};
        let profileMap: Record<string, string> = {};

        const [petsRes, profilesRes] = await Promise.all([
          petIds.length > 0
            ? supabase.from('pets').select('*').in('id', petIds)
            : Promise.resolve({ data: [] as PetListing[] }),
          reporterIds.length > 0
            ? supabase
                .from('profiles')
                .select('id, full_name, first_name, last_name')
                .in('id', reporterIds)
            : Promise.resolve({ data: [] as any[] }),
        ]);

        if (petsRes.data) {
          petMap = Object.fromEntries(
            (petsRes.data as PetListing[]).map((p) => [String(p.id), p])
          );
        }

        if (profilesRes.data) {
          profileMap = Object.fromEntries(
            (profilesRes.data as any[]).map((prof) => {
              const name =
                prof.full_name?.trim() ||
                `${prof.first_name ?? ''} ${prof.last_name ?? ''}`.trim() ||
                'User';
              return [String(prof.id), name];
            })
          );
        }

        setReports(
          rows.map((r) => {
            const support = isSupportRow(r);
            const pet =
              !support && hasValidPetId(r.pet_id)
                ? petMap[String(r.pet_id)]
                : undefined;
            const reportKind = resolveReportKind(r, pet);
            const reporterName =
              r.reporter_name || profileMap[String(r.reporter_id)] || 'User';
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
              reporterName,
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
        setRefreshing(false);
      }
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      void loadReports({ showSpinner: reports.length === 0 });
    }, [loadReports, reports.length])
  );

  useEffect(() => {
    let isMounted = true;
    const topic = `admin_reports_realtime:${userId ?? 'anon'}:${Date.now()}`;

    const channel = supabase
      .channel(topic)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'reports',
        },
        () => {
          if (isMounted) {
            void loadReports({ showSpinner: false });
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'pets',
        },
        () => {
          if (isMounted) {
            void loadReports({ showSpinner: false });
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      void supabase.removeChannel(channel);
    };
  }, [loadReports, userId]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    void loadReports({ showSpinner: false });
  }, [loadReports]);

  const sendReporterStatusNotification = async (
    target: EnrichedReport,
    nextStatus: 'Resolved' | 'Dismissed'
  ) => {
    if (!target.reporter_id) return;

    const isResolved = nextStatus === 'Resolved';
    const title = isResolved ? 'Report Resolved' : 'Report Dismissed';
    const body =
      target.reportKind === 'pet'
        ? isResolved
          ? `Your report on "${target.displayTitle}" has been reviewed and resolved.`
          : `Your report on "${target.displayTitle}" was reviewed and dismissed.`
        : isResolved
          ? `Your support request (${target.displayReason}) has been resolved.`
          : `Your support request (${target.displayReason}) was reviewed and dismissed.`;

    const { error } = await supabase.from('notifications').insert({
      user_id: target.reporter_id,
      title,
      body,
      type: 'system',
      route: '/my-reports',
      pet_id: hasValidPetId(target.pet_id) ? target.pet_id : null,
    });

    if (error) {
      console.error('Failed to insert reporter notification:', error.message);
    }
  };

  const updateReportStatus = async (
    target: EnrichedReport,
    nextStatus: ReportStatus
  ) => {
    setBusyReportId(target.id);
    try {
      const { error } = await supabase
        .from('reports')
        .update({ status: nextStatus })
        .eq('id', target.id);

      if (error) {
        Alert.alert('Update Failed', error.message || 'Could not update report.');
        return;
      }

      if (nextStatus === 'Resolved' || nextStatus === 'Dismissed') {
        await sendReporterStatusNotification(target, nextStatus);
      }

      if (isResolvedStatus(nextStatus)) {
        setReports((prev) => prev.filter((item) => item.id !== target.id));
      } else {
        setReports((prev) =>
          prev.map((item) =>
            item.id === target.id ? { ...item, status: nextStatus } : item
          )
        );
      }
      await loadReports({ showSpinner: false });
    } catch (err: any) {
      Alert.alert(
        'Update Failed',
        err?.message || 'Could not update report status.'
      );
    } finally {
      setBusyReportId(null);
    }
  };

  const handleRemovePetListing = (target: EnrichedReport) => {
    if (!hasValidPetId(target.pet_id)) return;

    Alert.alert(
      'Remove Pet Listing',
      `Remove "${target.displayTitle}" from listings and notify the pet lister?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove Listing',
          style: 'destructive',
          onPress: async () => {
            setBusyReportId(target.id);
            try {
              const petId = String(target.pet_id);
              const { data: petRow } = await supabase
                .from('pets')
                .select('id, owner_id, name')
                .eq('id', petId)
                .maybeSingle();

              const ownerId =
                (petRow as any)?.owner_id ||
                (target.pet as any)?.owner_id ||
                null;
              const petName =
                (petRow as any)?.name || target.displayTitle || 'your pet';

              if (ownerId) {
                const { error: notifError } = await supabase
                  .from('notifications')
                  .insert({
                    user_id: ownerId,
                    title: 'Pet Listing Removed',
                    body: `Your listing for "${petName}" was removed by an admin due to a report (${target.reason || 'Policy violation'}).`,
                    type: 'listing',
                    route: '/my-pet-listings',
                    pet_id: petId,
                  });

                if (notifError) {
                  console.error(
                    'Failed to notify pet lister:',
                    notifError.message
                  );
                }
              }

              const { error: deleteError } = await supabase
                .from('pets')
                .delete()
                .eq('id', petId);

              if (deleteError) {
                Alert.alert(
                  'Remove Failed',
                  deleteError.message || 'Could not remove pet listing.'
                );
                return;
              }

              await supabase
                .from('reports')
                .update({ status: 'Resolved' })
                .eq('id', target.id);

              await sendReporterStatusNotification(
                { ...target, displayTitle: petName },
                'Resolved'
              );

              setReports((prev) => prev.filter((item) => item.id !== target.id));
              await loadReports({ showSpinner: false });
            } catch (err: any) {
              Alert.alert(
                'Remove Failed',
                err?.message || 'Could not remove pet listing.'
              );
            } finally {
              setBusyReportId(null);
            }
          },
        },
      ]
    );
  };

  const filteredReports = useMemo(() => {
    const query = searchText.trim().toLowerCase();

    return reports.filter((item) => {
      if (isResolvedStatus(item.status)) {
        return false;
      }

      const matchesKind =
        selectedFilter === 'All' ||
        (selectedFilter === 'Pet Reports' && item.reportKind === 'pet') ||
        (selectedFilter === 'Support' && item.reportKind === 'support');

      const matchesQuery =
        !query ||
        item.displayTitle.toLowerCase().includes(query) ||
        item.displayReason.toLowerCase().includes(query) ||
        (item.reporterName || '').toLowerCase().includes(query) ||
        (item.reason || '').toLowerCase().includes(query) ||
        (item.additional_details || '').toLowerCase().includes(query);

      return matchesKind && matchesQuery;
    });
  }, [reports, searchText, selectedFilter]);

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
      if (item === 'Reports') {
        return;
      }

      if (item === 'Browse App as a User') {
        handleBrowseAsUser();
        return;
      }

      if (item === 'Log Out') {
        Alert.alert('Log Out', 'Are you sure you want to log out?', [
          { text: 'Cancel', style: 'cancel' },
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
                  err?.message || 'Could not log out. Please try again.'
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

  const renderReportCard = ({ item }: { item: EnrichedReport }) => {
    const isPetReport = item.reportKind === 'pet';
    const badge = STATUS_BADGE_THEME[item.status] ?? STATUS_BADGE_THEME.Open;
    const dateLabel = formatDate(item.created_at);
    const isBusy = busyReportId === item.id;
    const showViewPet = isPetReport && Boolean(item.pet);
    const showPetModerationRow = isPetReport && hasValidPetId(item.pet_id);

    return (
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
                <Text style={styles.kindPillText} numberOfLines={1}>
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
                <Text style={styles.statusBadgeText} numberOfLines={1}>
                  {item.status}
                </Text>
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

            <Text style={styles.reportDate}>
              Reported by {item.reporterName || 'User'}
              {dateLabel ? ` • ${dateLabel}` : ''}
            </Text>
          </View>
        </View>

        {!!item.additional_details && (
          <Text style={styles.reportDetails}>{item.additional_details}</Text>
        )}

        <View style={styles.actionStack}>
          {showViewPet && item.pet && (
            <TouchableOpacity
              style={styles.primaryPillButton}
              onPress={() =>
                router.push({
                  pathname: '/pet-profile' as never,
                  params: { petId: String(item.pet!.id) },
                })
              }
              disabled={isBusy}
              activeOpacity={0.75}
            >
              <Text style={styles.primaryPillButtonText} numberOfLines={1}>
                View Pet
              </Text>
            </TouchableOpacity>
          )}

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.actionRowButton, styles.resolvePillButton]}
              onPress={() => void updateReportStatus(item, 'Resolved')}
              disabled={isBusy}
              activeOpacity={0.75}
            >
              <Text style={styles.actionRowButtonText} numberOfLines={1}>
                Resolve
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionRowButton, styles.dismissPillButton]}
              onPress={() => void updateReportStatus(item, 'Dismissed')}
              disabled={isBusy}
              activeOpacity={0.75}
            >
              <Text style={styles.dismissPillButtonText} numberOfLines={1}>
                Dismiss
              </Text>
            </TouchableOpacity>

            {showPetModerationRow && (
              <TouchableOpacity
                style={[styles.actionRowButton, styles.removeListingButton]}
                onPress={() => handleRemovePetListing(item)}
                disabled={isBusy}
                activeOpacity={0.75}
              >
                <Text style={styles.actionRowButtonText} numberOfLines={1}>
                  Remove Listing
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    );
  };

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
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={23} color="#271209" />
          </TouchableOpacity>

          <Text style={styles.headerTitle} numberOfLines={1}>
            Reports &amp; Support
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

        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search reported listings or support..."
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
            Loading reports and support requests...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredReports}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={['#FF9F4B']}
              tintColor="#FF9F4B"
            />
          }
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: 32 + insets.bottom },
          ]}
          ListHeaderComponent={
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>All Reports</Text>
              <Text style={styles.reportCount}>
                {filteredReports.length}{' '}
                {filteredReports.length === 1 ? 'item' : 'items'}
              </Text>
            </View>
          }
          renderItem={renderReportCard}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="flag-outline" size={42} color="#FF9F4B" />
              <Text style={styles.emptyTitle}>No reports found</Text>
              <Text style={styles.emptyDescription}>
                {searchText.trim()
                  ? 'Try searching with another keyword.'
                  : 'Reported pet listings and support requests will appear here.'}
              </Text>
            </View>
          }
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
              <Text style={styles.menuSectionTitle}>
                Admin Controls
              </Text>

              <MenuItem
                icon="shield-checkmark-outline"
                label="Admin Panel"
                onPress={() =>
                  handleMenuNavigation('Admin Panel')
                }
              />

              <MenuItem
                icon="people-outline"
                label="Manage Users"
                onPress={() =>
                  handleMenuNavigation('Manage Users')
                }
              />

              <MenuItem
                icon="paw-outline"
                label="Manage Pet Listings"
                onPress={() =>
                  handleMenuNavigation('Manage Pet Listings')
                }
              />

              <MenuItem
                icon="flag-outline"
                label="Reports"
                active
                onPress={() =>
                  handleMenuNavigation('Reports')
                }
              />

              <View style={styles.menuDivider} />

              <Text style={styles.menuSectionTitle}>
                Member Mode
              </Text>

              <MenuItem
                icon="home-outline"
                label="Browse App as a User"
                onPress={() =>
                  handleMenuNavigation('Browse App as a User')
                }
              />

              <View style={styles.menuDivider} />

              <MenuItem
                icon="log-out-outline"
                label="Log Out"
                color="#E65B50"
                onPress={() =>
                  handleMenuNavigation('Log Out')
                }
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
  actionStack: {
    gap: 8,
    marginTop: 10,
  },
  primaryPillButton: {
    backgroundColor: '#FF9F4B',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPillButtonText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
    color: '#FFFFFF',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionRowButton: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resolvePillButton: {
    backgroundColor: '#93CC65',
  },
  dismissPillButton: {
    backgroundColor: '#E5E7EB',
  },
  dismissPillButtonText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10.5,
    color: '#4B5563',
  },
  removeListingButton: {
    backgroundColor: '#E65B50',
  },
  actionRowButtonText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10.5,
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
