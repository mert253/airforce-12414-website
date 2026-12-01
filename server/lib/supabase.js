// Supabase clients for the panel API. A new client per request: no session is stored or
// refreshed on the server, and nothing leaks between requests.
import { createClient } from '@supabase/supabase-js';
import { serverEnv } from './env.js';

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

// Secret key (service_role): bypasses RLS. Only for checked, server-side writes and lookups.
export function adminClient(env) {
  const { supabaseUrl, secretKey } = serverEnv(env);
  return createClient(supabaseUrl, secretKey, { auth });
}

// Publishable key plus the member's JWT: every query runs under RLS as that member.
export function userClient(env, jwt) {
  const { supabaseUrl, publishableKey } = serverEnv(env);
  return createClient(supabaseUrl, publishableKey, {
    auth,
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
}
