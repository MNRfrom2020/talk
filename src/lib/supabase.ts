import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Exported so non-Supabase-SDK calls (Edge Function URLs, direct REST) can be
// built without duplicating the env lookups.
export { supabaseUrl, supabaseAnonKey };

// createClient() throws when these are missing, and this module is imported
// at the top of the app graph — so a misconfigured deploy used to die during
// module evaluation, before React could render anything at all. Check first
// and let the error surface in the UI instead.
if (!supabaseUrl || !supabaseAnonKey) {
  console.error(
    "Missing Supabase environment variables. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local",
  );
}

/**
 * Placeholder client used only when the environment is incomplete. Any real
 * query fails with a clear message, and `isSupabaseConfigured` lets the UI
 * show a setup notice instead of a blank page.
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(
  supabaseUrl || "https://placeholder.supabase.co",
  supabaseAnonKey || "placeholder-anon-key",
);
