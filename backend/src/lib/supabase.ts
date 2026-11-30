import { createClient } from '@supabase/supabase-js';
import { env } from '../env';

/** Service role: bypasses RLS. Server-side only — never ship this key to a browser. */
export const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** A fresh client per auth operation avoids sharing mutable Supabase Auth state across requests. */
export function createSupabaseAuthClient() {
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
