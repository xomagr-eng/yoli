// Data layer: συνομιλίες, μηνύματα, realtime, επαφές
import { supabase } from './supabaseClient.js';
import { auth } from './auth.js';

export const chat = {
  /** Όλα τα προφίλ εκτός του δικού μου (για να ξεκινήσεις συνομιλία) */
  async listPeople() {
    const me = await auth.currentUser();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name, avatar_url, about')
      .neq('id', me.id)
      .order('display_name');
    if (error) throw error;
    return data ?? [];
  },

  /** Οι συνομιλίες μου, ταξινομημένες κατά πρόσφατη δραστηριότητα,
   *  εμπλουτισμένες με μέλη + τελευταίο μήνυμα. */
  async listConversations() {
    const me = await auth.currentUser();

    const { data: memberships, error } = await supabase
      .from('conversation_members')
      .select('conversation_id, last_read_at, conversations(*)')
      .eq('user_id', me.id);
    if (error) throw error;

    const convs = (memberships ?? [])
      .map((m) => ({ ...m.conversations, last_read_at: m.last_read_at }))
      .filter(Boolean);
    if (convs.length === 0) return [];

    const ids = convs.map((c) => c.id);

    // Όλα τα μέλη αυτών των συνομιλιών + τα προφίλ τους
    const { data: members } = await supabase
      .from('conversation_members')
      .select('conversation_id, user_id, profiles(id, display_name, avatar_url, last_seen, show_last_seen, read_receipts)')
      .in('conversation_id', ids);

    // Τελευταίο μήνυμα ανά συνομιλία (τραβάμε πρόσφατα, κρατάμε το νεότερο)
    const { data: recent } = await supabase
      .from('messages')
      .select('conversation_id, content, type, created_at, sender_id')
      .in('conversation_id', ids)
      .order('created_at', { ascending: false })
      .limit(400);

    const lastByConv = {};
    for (const msg of recent ?? []) {
      if (!lastByConv[msg.conversation_id]) lastByConv[msg.conversation_id] = msg;
    }

    const membersByConv = {};
    for (const mem of members ?? []) {
      (membersByConv[mem.conversation_id] ??= []).push(mem.profiles);
    }

    return convs
      .map((c) => {
        const others = (membersByConv[c.id] ?? []).filter((p) => p && p.id !== me.id);
        const readTs = c.last_read_at ? new Date(c.last_read_at) : null;
        const unread = (recent ?? []).filter((m) =>
          m.conversation_id === c.id && m.sender_id !== me.id &&
          (!readTs || new Date(m.created_at) > readTs)).length;
        return {
          ...c,
          members: membersByConv[c.id] ?? [],
          others,
          title: c.type === 'group' ? (c.name || 'Ομάδα') : (others[0]?.display_name ?? 'Άγνωστος'),
          avatar_url: c.type === 'group' ? c.avatar_url : others[0]?.avatar_url,
          lastMessage: lastByConv[c.id] ?? null,
          unread,
        };
      })
      .sort((a, b) => {
        const ta = a.lastMessage?.created_at ?? a.updated_at;
        const tb = b.lastMessage?.created_at ?? b.updated_at;
        return new Date(tb) - new Date(ta);
      });
  },

  /** Βρες ή δημιούργησε 1-προς-1 συνομιλία με άλλον χρήστη */
  async getOrCreateDirect(otherUserId) {
    const me = await auth.currentUser();

    // Ψάξε υπάρχουσα direct που έχει και τους δύο
    const { data: myConvs } = await supabase
      .from('conversation_members')
      .select('conversation_id, conversations!inner(id, type)')
      .eq('user_id', me.id);

    const directIds = (myConvs ?? [])
      .filter((m) => m.conversations?.type === 'direct')
      .map((m) => m.conversation_id);

    if (directIds.length) {
      const { data: shared } = await supabase
        .from('conversation_members')
        .select('conversation_id')
        .eq('user_id', otherUserId)
        .in('conversation_id', directIds);
      if (shared && shared.length) return shared[0].conversation_id;
    }

    // Δεν υπάρχει — φτιάξε νέα
    const { data: conv, error } = await supabase
      .from('conversations')
      .insert({ type: 'direct', created_by: me.id })
      .select()
      .single();
    if (error) throw error;

    const { error: memErr } = await supabase.from('conversation_members').insert([
      { conversation_id: conv.id, user_id: me.id, role: 'admin' },
      { conversation_id: conv.id, user_id: otherUserId },
    ]);
    if (memErr) throw memErr;

    return conv.id;
  },

  /** Δημιουργία ομαδικής συνομιλίας */
  async createGroup(name, memberIds) {
    const me = await auth.currentUser();
    const { data: conv, error } = await supabase
      .from('conversations')
      .insert({ type: 'group', name, created_by: me.id })
      .select()
      .single();
    if (error) throw error;

    const rows = [{ conversation_id: conv.id, user_id: me.id, role: 'admin' }];
    for (const uid of memberIds) rows.push({ conversation_id: conv.id, user_id: uid });
    const { error: memErr } = await supabase.from('conversation_members').insert(rows);
    if (memErr) throw memErr;

    return conv.id;
  },

  /** Ιστορικό μηνυμάτων συνομιλίας (με reactions + reply preview) */
  async listMessages(convId, limit = 200) {
    const { data, error } = await supabase
      .from('messages')
      .select('*, profiles:sender_id(display_name, avatar_url), message_reactions(emoji, user_id), reply:reply_to(id, content, type, deleted, profiles:sender_id(display_name))')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true })
      .limit(limit);
    if (error) throw error;
    return data ?? [];
  },

  /** Ένα μήνυμα με όλα τα σχετικά (μετά από realtime insert/update) */
  async getMessage(id) {
    const { data } = await supabase
      .from('messages')
      .select('*, profiles:sender_id(display_name, avatar_url), message_reactions(emoji, user_id), reply:reply_to(id, content, type, deleted, profiles:sender_id(display_name))')
      .eq('id', id).single();
    return data;
  },

  /** Αποστολή μηνύματος (με προαιρετική απάντηση) */
  async sendMessage(convId, { content = null, type = 'text', attachment_url = null, attachment_name = null, attachment_size = null, reply_to = null } = {}) {
    const me = await auth.currentUser();
    const { data, error } = await supabase
      .from('messages')
      .insert({ conversation_id: convId, sender_id: me.id, content, type, attachment_url, attachment_name, attachment_size, reply_to })
      .select('*, profiles:sender_id(display_name, avatar_url), reply:reply_to(id, content, type, deleted, profiles:sender_id(display_name))')
      .single();
    if (error) throw error;
    return data;
  },

  async editMessage(id, content) {
    const { error } = await supabase.from('messages').update({ content, edited_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
  },
  async deleteMessage(id) {
    const { error } = await supabase.from('messages').update({ deleted: true, content: null, attachment_url: null }).eq('id', id);
    if (error) throw error;
  },

  /** Εναλλαγή αντίδρασης (emoji) σε μήνυμα */
  async toggleReaction(messageId, emoji) {
    const me = await auth.currentUser();
    const { data: existing } = await supabase.from('message_reactions')
      .select('emoji').eq('message_id', messageId).eq('user_id', me.id).eq('emoji', emoji).maybeSingle();
    if (existing) {
      await supabase.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', me.id).eq('emoji', emoji);
    } else {
      await supabase.from('message_reactions').insert({ message_id: messageId, user_id: me.id, emoji });
    }
  },

  /** Realtime: νέα/επεξεργασμένα μηνύματα + αντιδράσεις */
  subscribeToConversation(convId, onInsert, onUpdate) {
    const channel = supabase
      .channel(`conv:${convId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` }, (p) => onInsert(p.new))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` }, (p) => onUpdate && onUpdate(p.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions' }, (p) => onUpdate && onUpdate({ __reaction: p.new.message_id }))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, (p) => onUpdate && onUpdate({ __reaction: p.old.message_id }))
      .subscribe();
    return channel;
  },

  /** Typing indicator (ephemeral broadcast) */
  typingChannel(convId, onTyping) {
    const ch = supabase.channel(`typing:${convId}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'typing' }, ({ payload }) => onTyping(payload)).subscribe();
    return ch;
  },
  sendTyping(ch, name, isTyping) {
    ch?.send({ type: 'broadcast', event: 'typing', payload: { name, typing: isTyping } });
  },

  /** Realtime μηνυμάτων συνομιλίας με προσαρμοσμένο όνομα καναλιού (π.χ. για το δωμάτιο) */
  subscribeConversationAs(convId, tag, onInsert) {
    return supabase
      .channel(`${tag}:${convId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` },
        (payload) => onInsert(payload.new))
      .subscribe();
  },

  /** Realtime: οποιοδήποτε νέο μήνυμα (για ανανέωση λίστας συνομιλιών) */
  subscribeToAllMessages(onInsert) {
    const channel = supabase
      .channel('all-messages')
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => onInsert(payload.new))
      .subscribe();
    return channel;
  },

  unsubscribe(channel) {
    if (channel) supabase.removeChannel(channel);
  },

  // ---------- Συναντήσεις ----------
  async listMeetings() {
    const { data, error } = await supabase
      .from('meetings')
      .select('*, conversations(name, type)')
      .gte('starts_at', new Date(Date.now() - 3600e3).toISOString())
      .order('starts_at', { ascending: true });
    if (error) throw error;
    return data ?? [];
  },
  async createMeeting(convId, title, startsAt) {
    const me = await auth.currentUser();
    const { data, error } = await supabase
      .from('meetings')
      .insert({ conversation_id: convId, title, starts_at: startsAt, created_by: me.id })
      .select().single();
    if (error) throw error;
    return data;
  },
  async deleteMeeting(id) {
    const { error } = await supabase.from('meetings').delete().eq('id', id);
    if (error) throw error;
  },

  async markRead(convId) {
    const me = await auth.currentUser();
    await supabase
      .from('conversation_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', convId)
      .eq('user_id', me.id);
  },

  /** Πότε (το νωρίτερο) διάβασαν οι ΑΛΛΟΙ μια συνομιλία — για ✓✓ */
  async othersReadAt(convId) {
    const me = await auth.currentUser();
    const { data } = await supabase
      .from('conversation_members')
      .select('user_id, last_read_at')
      .eq('conversation_id', convId)
      .neq('user_id', me.id);
    if (!data || !data.length) return null;
    let min = null;
    for (const m of data) {
      if (!m.last_read_at) return null; // κάποιος δεν το έχει ανοίξει ποτέ
      const t = new Date(m.last_read_at);
      if (!min || t < min) min = t;
    }
    return min;
  },

  /** Ποια μέλη (εκτός εμού) έχουν last_read_at — για «διαβάστηκε από» ανά μήνυμα */
  async readInfo(convId) {
    const me = await auth.currentUser();
    const { data } = await supabase
      .from('conversation_members')
      .select('user_id, last_read_at, profiles(display_name, avatar_url, read_receipts)')
      .eq('conversation_id', convId)
      .neq('user_id', me.id);
    return data ?? [];
  },

  /** Καταγραφή προβολής προφίλ άλλου χρήστη */
  async logProfileView(userId) {
    const me = await auth.currentUser();
    if (!me || me.id === userId) return;
    try { await supabase.from('profile_views').insert({ viewer_id: me.id, viewed_id: userId }); } catch {}
  },

  /** Ποιοι είδαν ΤΟ ΔΙΚΟ μου προφίλ (& πότε) */
  async listProfileViewers(limit = 50) {
    const { data } = await supabase
      .from('profile_views')
      .select('viewer_id, viewed_at, profiles:viewer_id(display_name, avatar_url)')
      .order('viewed_at', { ascending: false })
      .limit(limit);
    return data ?? [];
  },

  /** Πλήρες προφίλ χρήστη */
  async getProfile(userId) {
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).single();
    return data;
  },

  /** Realtime: όταν κάποιος διαβάζει (ενημέρωση last_read_at) στη συνομιλία */
  subscribeToReads(convId, onUpdate) {
    return supabase
      .channel(`reads:${convId}`)
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${convId}` },
        (payload) => onUpdate(payload.new))
      .subscribe();
  },
};
