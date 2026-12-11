import { createClient } from '@supabase/supabase-js';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import 'expo-sqlite/localStorage/install';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export interface UserProfile {
  id: string;
  first_name?: string;
  last_name?: string;
  full_name: string;
  email: string;
  gender: string;
  location: string;
  avatar_url: string;
  role: 'user' | 'admin';
  is_suspended: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface PetListing {
  id: string;
  owner_id: string;
  name: string;
  species: 'Dog' | 'Cat' | 'Other';
  breed: string;
  age: string;
  gender: 'Male' | 'Female';
  weight: string;
  location: string;
  description: string;
  image_url: string;
  shelter_type: string;
  good_with: string;
  house_trained: boolean;
  personality: string;
  status: 'Available' | 'Pending' | 'Adopted';
  created_at?: string;
  owner?: UserProfile;
}

export interface AdoptionRequest {
  id: string;
  pet_id: string;
  adopter_id: string;
  owner_id: string;
  first_name: string;
  last_name: string;
  contact_number: string;
  street_address: string;
  street_address_2?: string;
  city: string;
  province: string;
  postal_code: string;
  pet_experience: string;
  reason: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  created_at?: string;
  pet?: PetListing;
  adopter?: UserProfile;
}

export interface PetReport {
  id: string;
  pet_id: string;
  reporter_id: string;
  reason: string;
  additional_details: string;
  willing_to_contact: boolean;
  status: 'Open' | 'Reviewed' | 'Resolved' | 'Dismissed';
  created_at?: string;
  pet?: PetListing;
  reporter?: UserProfile;
}

export type NotificationType =
  | 'adoption_request'
  | 'adoption_approved'
  | 'adoption_declined'
  | 'message'
  | 'listing'
  | 'system';

export interface NotificationRecord {
  id: string;
  user_id: string;
  title: string;
  body: string;
  type: NotificationType;
  is_read: boolean;
  route?: string | null;
  pet_id?: string | null;
  created_at?: string;
}

function normalizeLocalUri(uri: string): string {
  const trimmed = uri.trim();
  if (/^(https?:|file:\/\/|content:\/\/|ph:\/\/|assets-library:\/\/)/i.test(trimmed)) {
    return trimmed;
  }
  return `file://${trimmed}`;
}

export async function uploadImageToSupabase(
  uri: string,
  folder: 'avatars' | 'pets' | 'chat'
): Promise<string> {
  if (!uri || !uri.trim()) {
    throw new Error('No image URI provided.');
  }

  const trimmedUri = uri.trim();
  if (/^https?:\/\//i.test(trimmedUri)) {
    return trimmedUri;
  }

  const normalizedUri = normalizeLocalUri(trimmedUri);
  const base64 = await FileSystem.readAsStringAsync(normalizedUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  if (!base64 || base64.length < 100) {
    throw new Error('Could not read valid image file data.');
  }

  const arrayBuffer = decode(base64);
  if (!arrayBuffer || arrayBuffer.byteLength < 100) {
    throw new Error('Decoded image buffer is empty or invalid.');
  }

  const cleanUri = normalizedUri.split('?')[0];
  const rawExt = cleanUri.split('.').pop()?.toLowerCase() || 'jpg';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const contentType =
    ext === 'png'
      ? 'image/png'
      : ext === 'webp'
        ? 'image/webp'
        : 'image/jpeg';

  const fileName = `${folder}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2)}.${ext}`;

  const { error } = await supabase.storage
    .from('pawlink-media')
    .upload(fileName, arrayBuffer, {
      contentType,
      upsert: true,
    });

  if (error) throw error;

  const { data } = supabase.storage.from('pawlink-media').getPublicUrl(fileName);
  if (!data?.publicUrl) {
    throw new Error('Could not resolve public URL for uploaded image.');
  }

  return data.publicUrl;
}