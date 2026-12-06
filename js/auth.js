// Διαχείριση σύνδεσης / εγγραφής / προφίλ
import { supabase } from './supabaseClient.js';

export const auth = {
  /** Τρέχων χρήστης (ή null) */
  async currentUser() {
    const { data } = await supabase.auth.getUser();
    return data?.user ?? null;
  },

  /** Εγγραφή με email + κωδικό + όνομα + (προαιρετικά) κινητό */
  async signUp(email, password, displayName, phone = null) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: displayName, phone } },
    });
    if (error) throw error;
    // αν υπάρχει ήδη session (χωρίς επιβεβαίωση email), γράψε το τηλέφωνο στο προφίλ
    if (data?.session && phone) {
      try { await supabase.from('profiles').update({ phone }).eq('id', data.user.id); } catch {}
    }
    return data;
  },

  /** Σύνδεση */
  async signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  /** Αποσύνδεση */
  async signOut() {
    await supabase.auth.signOut();
  },

  /** Άκου αλλαγές κατάστασης (login/logout) */
  onChange(callback) {
    return supabase.auth.onAuthStateChange((_event, session) => callback(session?.user ?? null));
  },

  /** Το profile του τρέχοντος χρήστη */
  async myProfile() {
    const user = await this.currentUser();
    if (!user) return null;
    const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single();
    return data;
  },

  /** Heartbeat: ενημέρωση «τελευταία φορά online» */
  async touch() {
    const user = await this.currentUser();
    if (!user) return;
    try { await supabase.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', user.id); } catch {}
  },

  /** Ενημέρωση προφίλ */
  async updateProfile(fields) {
    const user = await this.currentUser();
    const { data, error } = await supabase
      .from('profiles')
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq('id', user.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
