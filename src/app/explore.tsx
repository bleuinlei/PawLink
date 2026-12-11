import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavBar, TopBar } from '../components/AppChrome';
import { useFavorites } from '../context/FavoritesContext';
import { supabase, type PetListing } from '../services/supabase';

const SPECIES_OPTIONS = ['All', 'Dog', 'Cat', 'Other'] as const;
const GENDER_OPTIONS = ['All', 'Male', 'Female'] as const;

export default function ExploreScreen() {
  const router = useRouter();
  const { isFavorite, toggleFavorite } = useFavorites();

  const [pets, setPets] = useState<PetListing[]>([]);
  const [loading, setLoading] = useState(true);

  const [keyword, setKeyword] = useState('');
  const [speciesFilter, setSpeciesFilter] =
    useState<(typeof SPECIES_OPTIONS)[number]>('All');
  const [genderFilter, setGenderFilter] =
    useState<(typeof GENDER_OPTIONS)[number]>('All');
  const [breedFilter, setBreedFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [showFilters, setShowFilters] = useState(true);

  const loadPets = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('pets')
        .select('*')
        .neq('status', 'Adopted')
        .order('created_at', { ascending: false });

      if (!error && data) {
        setPets(data as PetListing[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadPets();
    }, [loadPets])
  );

  const resetFilters = () => {
    setKeyword('');
    setSpeciesFilter('All');
    setGenderFilter('All');
    setBreedFilter('');
    setLocationFilter('');
  };

  const filteredPets = pets.filter((pet) => {
    const matchesSpecies =
      speciesFilter === 'All' ||
      pet.species.toLowerCase() === speciesFilter.toLowerCase();

    const matchesGender =
      genderFilter === 'All' ||
      pet.gender.toLowerCase() === genderFilter.toLowerCase();

    const q = keyword.trim().toLowerCase();
    const matchesKeyword =
      !q ||
      pet.name.toLowerCase().includes(q) ||
      pet.breed.toLowerCase().includes(q) ||
      pet.description?.toLowerCase().includes(q) ||
      pet.personality?.toLowerCase().includes(q);

    const b = breedFilter.trim().toLowerCase();
    const matchesBreed = !b || pet.breed.toLowerCase().includes(b);

    const loc = locationFilter.trim().toLowerCase();
    const matchesLocation = !loc || pet.location.toLowerCase().includes(loc);

    return (
      matchesSpecies &&
      matchesGender &&
      matchesKeyword &&
      matchesBreed &&
      matchesLocation
    );
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <TopBar
        title="Explore Pets"
        showBack
        rightElement={
          <TouchableOpacity
            onPress={() => setShowFilters((prev) => !prev)}
            style={styles.filterToggleBtn}
          >
            <Ionicons name="options-outline" size={20} color="#F59E42" />
          </TouchableOpacity>
        }
      />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Keyword Search */}
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color="#9CA3AF" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search name, breed, personality..."
            placeholderTextColor="#9CA3AF"
            value={keyword}
            onChangeText={setKeyword}
          />
          {keyword.length > 0 && (
            <TouchableOpacity onPress={() => setKeyword('')}>
              <Ionicons name="close-circle" size={18} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>

        {/* Collapsible Filter Panel */}
        {showFilters && (
          <View style={styles.filterCard}>
            <View style={styles.filterHeader}>
              <Text style={styles.filterCardTitle}>Filter Options</Text>
              <TouchableOpacity onPress={resetFilters}>
                <Text style={styles.resetText}>Reset All</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Pet Type</Text>
            <View style={styles.chipRow}>
              {SPECIES_OPTIONS.map((sp) => {
                const active = speciesFilter === sp;
                return (
                  <TouchableOpacity
                    key={sp}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setSpeciesFilter(sp)}
                  >
                    <Text
                      style={[styles.chipText, active && styles.chipTextActive]}
                    >
                      {sp}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Gender</Text>
            <View style={styles.chipRow}>
              {GENDER_OPTIONS.map((gen) => {
                const active = genderFilter === gen;
                return (
                  <TouchableOpacity
                    key={gen}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setGenderFilter(gen)}
                  >
                    <Text
                      style={[styles.chipText, active && styles.chipTextActive]}
                    >
                      {gen}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.twoInputsRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Breed</Text>
                <TextInput
                  style={styles.smallInput}
                  placeholder="e.g. Aspin, Shih Tzu"
                  placeholderTextColor="#9CA3AF"
                  value={breedFilter}
                  onChangeText={setBreedFilter}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Location</Text>
                <TextInput
                  style={styles.smallInput}
                  placeholder="e.g. Lucena City"
                  placeholderTextColor="#9CA3AF"
                  value={locationFilter}
                  onChangeText={setLocationFilter}
                />
              </View>
            </View>
          </View>
        )}

        <Text style={styles.resultsCount}>
          {filteredPets.length} {filteredPets.length === 1 ? 'pet' : 'pets'} available
        </Text>

        {loading ? (
          <ActivityIndicator
            size="large"
            color="#F59E42"
            style={{ marginTop: 30 }}
          />
        ) : (
          <FlatList
            data={filteredPets}
            keyExtractor={(item) => item.id}
            scrollEnabled={false}
            numColumns={2}
            columnWrapperStyle={styles.gridRow}
            renderItem={({ item }) => {
              const fav = isFavorite(item.id);
              return (
                <View style={styles.card}>
                  <View>
                    <Image
                      source={{ uri: item.image_url }}
                      style={styles.cardImage}
                    />
                    <TouchableOpacity
                      style={styles.heartBtn}
                      onPress={() => toggleFavorite(item.id)}
                    >
                      <Ionicons
                        name={fav ? 'heart' : 'heart-outline'}
                        size={17}
                        color={fav ? '#EF4444' : '#F59E42'}
                      />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.cardBody}>
                    <Text style={styles.petName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.petBreed} numberOfLines={1}>
                      {item.breed} • {item.location}
                    </Text>
                    <View style={styles.tagRow}>
                      <View style={[styles.tag, { backgroundColor: '#DCFCE7' }]}>
                        <Text style={[styles.tagText, { color: '#15803D' }]}>
                          {item.gender}
                        </Text>
                      </View>
                      <View style={[styles.tag, { backgroundColor: '#E0F2FE' }]}>
                        <Text style={[styles.tagText, { color: '#0369A1' }]}>
                          {item.age}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      style={styles.viewBtn}
                      onPress={() =>
                        router.push({
                          pathname: '/pet-profile' as never,
                          params: { petId: item.id },
                        })
                      }
                    >
                      <Text style={styles.viewBtnText}>View Profile</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Ionicons name="search-outline" size={40} color="#D1D5DB" />
                <Text style={styles.emptyTitle}>No pets match these filters</Text>
                <TouchableOpacity onPress={resetFilters}>
                  <Text style={styles.resetText}>Clear filters</Text>
                </TouchableOpacity>
              </View>
            }
          />
        )}
      </ScrollView>

      <BottomNavBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#FFFBF5' },
  filterToggleBtn: {
    padding: 6,
    borderRadius: 12,
    backgroundColor: '#FFF3E4',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 6,
    marginBottom: 12,
    elevation: 2,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#111827',
  },
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
    elevation: 2,
  },
  filterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  filterCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
  },
  resetText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F59E42',
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: '#6B7280',
    marginTop: 6,
    marginBottom: 6,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#F3F4F6',
  },
  chipActive: {
    backgroundColor: '#7CC653',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  twoInputsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  smallInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    color: '#111827',
  },
  resultsCount: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4B5563',
    marginBottom: 10,
  },
  gridRow: {
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  card: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    overflow: 'hidden',
    elevation: 2,
  },
  cardImage: {
    width: '100%',
    height: 118,
  },
  heartBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: {
    padding: 10,
  },
  petName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111827',
  },
  petBreed: {
    fontSize: 11,
    color: '#6B7280',
    marginBottom: 6,
  },
  tagRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 8,
  },
  tag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  viewBtn: {
    backgroundColor: '#FFF3E4',
    borderRadius: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  viewBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EA7A24',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 40,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#4B5563',
  },
});