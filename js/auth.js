// Διαχείριση σύνδεσης / εγγραφής / προφίλ
import { supabase } from './supabaseClient.js';

export const auth = {
  /** Τρέχων χρήστης (ή null) */
  async currentUser() {
    const { data } = await supabase.auth.getUser();
    return data?.user ?? null;
  },

  /** Η διεύθυνση της ίδιας της εφαρμογής (φάκελος), για redirect επιβεβαίωσης email.
   *  π.χ. https://xomagr-eng.github.io/yoli/  ή  http://localhost:5250/  */
  appUrl() {
    return location.origin + location.pathname.replace(/[^/]*$/, '');
  },

  /** Εγγραφή με email + κωδικό + όνομα + (προαιρετικά) κινητό */
  async signUp(email, password, displayName, phone = null) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName, phone },
        emailRedirectTo: this.appUrl(),   // ο σύνδεσμος επιβεβαίωσης γυρνάει ΣΤΟ Yoli, όχι στη ρίζα
      },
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
