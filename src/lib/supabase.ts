import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { createClient } from '@supabase/supabase-js';

import type { Database } from '@/lib/database.types';
import { createAuthStorage, createBrowserAuthStorage } from '@/lib/auth-storage';
import { isPublishableSupabaseKey, isSupabaseUrl } from '@/lib/supabase-config';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
const authStorage = Platform.OS === 'web'
  ? createBrowserAuthStorage()
  : createAuthStorage(SecureStore, AsyncStorage, 'native');

export const isSupabaseConfigured = isSupabaseUrl(supabaseUrl) && isPublishableSupabaseKey(supabaseAnonKey);

export const supabase =
  isSupabaseConfigured && supabaseUrl && supabaseAnonKey
    ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
        auth: {
          storage: authStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, then restart Expo.',
    );
  }
  return supabase;
}
