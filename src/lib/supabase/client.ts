import { createClient } from "@supabase/supabase-js";
const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
export const supabase = (() => {
  if (!url || !key) return null;
  try {
    return createClient(url, key);
  } catch {
    return null;
  } // Show setup state rather than crash on malformed development settings.
})();
