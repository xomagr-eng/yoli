// Γειτονιά/Πλατεία — κοινός πίνακας αγγελιών της γειτονιάς (όλοι οι συνδεδεμένοι).
import { supabase } from './supabaseClient.js';
import { auth } from './auth.js';

// Είδη αγγελίας (εικονίδιο + ετικέτα)
export const HOOD_KINDS = [
  { id: 'help',   label: 'Ζητώ βοήθεια', icon: '🙋', color: '#ff7a59' },
  { id: 'offer',  label: 'Προσφέρω',     icon: '🤝', color: '#2dd4bf' },
  { id: 'event',  label: 'Εκδήλωση',     icon: '🎉', color: '#8b5cf6' },
  { id: 'notice', label: 'Ανακοίνωση',   icon: '📢', color: '#3b82f6' },
  { id: 'lost',   label: 'Χάθηκε/Βρέθηκε', icon: '🔎', color: '#f59e0b' },
  { id: 'care',   label: 'Φροντίδα',     icon: '💗', color: '#ec4899' },
];
export const kindOf = (id) => HOOD_KINDS.find((k) => k.id === id) || HOOD_KINDS[0];

export const hood = {
  /** Λίστα αγγελιών (όλες ή ανά είδος), με στοιχεία συγγραφέα. */
  async list({ kind = null, upcoming = false } = {}) {
    let q = supabase
      .from('neighborhood_posts')
      .select('*, profiles:author_id ( display_name, avatar_url )')
      .order('created_at', { ascending: false })
      .limit(200);
    if (kind) q = q.eq('kind', kind);
    if (upcoming) q = q.eq('kind', 'event').gte('event_at', new Date(Date.now() - 36e5).toISOString()).order('event_at', { ascending: true });
    const { data, error } = await q;
    if (error) throw error;
    return data ?? [];
  },

  /** Νέα αγγελία. */
  async create({ kind, title, body, area, lat, lng, event_at }) {
    const user = await auth.currentUser();
    if (!user) throw new Error('Δεν είσαι συνδεδεμένος');
    const row = {
      author_id: user.id,
      kind: kind || 'help',
      title: (title || '').trim(),
      body: (body || '').trim() || null,
      area: (area || '').trim() || null,
      lat: lat ?? null,
      lng: lng ?? null,
      event_at: event_at || null,
    };
    if (!row.title) throw new Error('Δώσε τίτλο');
    const { data, error } = await supabase.from('neighborhood_posts').insert(row).select().single();
    if (error) throw error;
    return data;
  },

  /** Διαγραφή δικής μου αγγελίας. */
  async remove(id) {
    const { error } = await supabase.from('neighborhood_posts').delete().eq('id', id);
    if (error) throw error;
  },

  /** Realtime: ειδοποίηση σε κάθε αλλαγή του πίνακα. */
  subscribe(onChange) {
    const ch = supabase
      .channel('hood-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'neighborhood_posts' }, onChange)
      .subscribe();
    return ch;
  },
};
