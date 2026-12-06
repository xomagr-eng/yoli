// Αρχικοποίηση του Supabase client (φορτώνεται από CDN ως ES module)
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { CONFIG, IS_CONFIGURED } from './config.js';

export let supabase = null;

if (IS_CONFIGURED) {
  supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,       // κράτα σύνδεση μετά από κλείσιμο
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: { params: { eventsPerSecond: 10 } },
  });
}

export { IS_CONFIGURED };
