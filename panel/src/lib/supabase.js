// The panel's single Supabase client (publishable key; every query runs under RLS).
// A build without the two VITE_ variables (e.g. the public site build in CI) gets `null`,
// and the app shows "Panel yapılandırılmamış." instead of crashing.
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const isConfigured = Boolean(url && key);

export const supabase = isConfigured
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  : null;
