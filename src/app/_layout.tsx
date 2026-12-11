import {
  GochiHand_400Regular,
  useFonts as useGochiHand,
} from '@expo-google-fonts/gochi-hand';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  useFonts as usePoppins,
} from '@expo-google-fonts/poppins';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { NotificationToastProvider } from '../components/NotificationToastProvider';
import { AuthProvider } from '../context/AuthContext';
import { FavoritesProvider } from '../context/FavoritesContext';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [gochiLoaded, gochiError] = useGochiHand({
    GochiHand_400Regular,
  });

  const [poppinsLoaded, poppinsError] = usePoppins({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  const fontsLoaded =
    (gochiLoaded || !!gochiError) && (poppinsLoaded || !!poppinsError);

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded]);

  if (!fontsLoaded) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <FavoritesProvider>
          <NotificationToastProvider>
            <StatusBar style="dark" />
            <Stack
              screenOptions={{
                headerShown: false,
                animation: 'none',
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="login" />
              <Stack.Screen name="signup" />
              <Stack.Screen name="home" />
              <Stack.Screen name="explore" />
              <Stack.Screen name="favorites" />
              <Stack.Screen name="add-pet" />
              <Stack.Screen name="pet-profile" />
              <Stack.Screen name="update-pet-status" />
              <Stack.Screen name="report-listing" />
              <Stack.Screen name="adoption-request" />
              <Stack.Screen name="my-adoption-requests" />
              <Stack.Screen name="my-pet-listings" />
              <Stack.Screen name="adoption-management" />
              <Stack.Screen name="messages" />
              <Stack.Screen name="chat" />
              <Stack.Screen name="notification" />
              <Stack.Screen name="profile" />
              <Stack.Screen name="edit-profile" />
              <Stack.Screen name="settings" />
              <Stack.Screen name="help-support" />
              <Stack.Screen name="admin/index" />
              <Stack.Screen name="admin/manage-users" />
              <Stack.Screen name="admin/manage-pets" />
              <Stack.Screen name="admin/reports" />
            </Stack>
          </NotificationToastProvider>
        </FavoritesProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}