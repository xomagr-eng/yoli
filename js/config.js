// ============================================================
//  ⚙️  ΡΥΘΜΙΣΕΙΣ PAREA
//  Βάλε εδώ τα στοιχεία του δικού σου Supabase project.
//  Οδηγίες: δες το αρχείο SETUP.md (5 λεπτά, δωρεάν).
// ============================================================

export const CONFIG = {
  // --- Supabase (από Project Settings → API) ---
  SUPABASE_URL:      'ΒΑΛΕ_ΕΔΩ_ΤΟ_PROJECT_URL',        // π.χ. https://abcd1234.supabase.co
  SUPABASE_ANON_KEY: 'ΒΑΛΕ_ΕΔΩ_ΤΟ_ANON_PUBLIC_KEY',    // το "anon public" key (ασφαλές για client)

  // --- Push με κλειστό app (προαιρετικό — δες SETUP.md «Push») ---
  VAPID_PUBLIC_KEY: '',   // το δημόσιο VAPID key· άφησέ το κενό αν δεν έχεις στήσει push

  // --- Στοιχεία εφαρμογής ---
  APP_NAME: 'Yoli',
  APP_TAGLINE: 'Δωρεάν μηνύματα για την οικογένεια',
};

// Έλεγχος αν έχει ρυθμιστεί το Supabase
export const IS_CONFIGURED =
  CONFIG.SUPABASE_URL.startsWith('http') &&
  CONFIG.SUPABASE_ANON_KEY.length > 20;
