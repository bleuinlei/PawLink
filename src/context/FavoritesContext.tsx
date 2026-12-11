import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../services/supabase';
import { useAuth } from './AuthContext';

interface FavoritesContextType {
  favoriteIds: string[];
  toggleFavorite: (petId: string) => Promise<void>;
  isFavorite: (petId: string) => boolean;
  refreshFavorites: () => Promise<void>;
}

const FavoritesContext = createContext<FavoritesContextType>({
  favoriteIds: [],
  toggleFavorite: async () => {},
  isFavorite: () => false,
  refreshFavorites: async () => {},
});

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  const refreshFavorites = async () => {
    if (!profile?.id) {
      setFavoriteIds([]);
      return;
    }
    const { data, error } = await supabase
      .from('favorites')
      .select('pet_id')
      .eq('user_id', profile.id);

    if (!error && data) {
      setFavoriteIds(data.map((row) => String(row.pet_id)));
    }
  };

  useEffect(() => {
    refreshFavorites();
  }, [profile?.id]);

  const isFavorite = (petId: string) => favoriteIds.includes(String(petId));

  const toggleFavorite = async (petId: string) => {
    const cleanId = String(petId);
    if (!profile?.id) return;

    const exists = favoriteIds.includes(cleanId);
    setFavoriteIds((prev) =>
      exists ? prev.filter((id) => id !== cleanId) : [...prev, cleanId]
    );

    if (exists) {
      const { error } = await supabase
        .from('favorites')
        .delete()
        .eq('user_id', profile.id)
        .eq('pet_id', cleanId);
      if (error) await refreshFavorites();
    } else {
      const { error } = await supabase
        .from('favorites')
        .insert({ user_id: profile.id, pet_id: cleanId });
      if (error) await refreshFavorites();
    }
  };

  return (
    <FavoritesContext.Provider
      value={{ favoriteIds, toggleFavorite, isFavorite, refreshFavorites }}
    >
      {children}
    </FavoritesContext.Provider>
  );
}

export const useFavorites = () => useContext(FavoritesContext);
