import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Settings pasted from chat or email can carry invisible characters (zero-width spaces, a BOM,
 * smart quotes, line breaks). The browser then refuses to send the key in a header. A Supabase URL and key
 * only ever use these characters, so anything else is dropped.
 */
export const cleanSetting = (v: string | undefined): string | undefined => {
  const s = v?.replace(/[^A-Za-z0-9._\-:/]/g, '');
  return s ? s : undefined;
};

const url = cleanSetting(import.meta.env.VITE_SUPABASE_URL as string | undefined);
const anonKey = cleanSetting(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

/** Null when the app is built without Supabase settings: it then runs as a local preview. */
export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;
