// Ανέβασμα συνημμένων στο Supabase Storage (bucket: attachments)
import { supabase } from './supabaseClient.js';
import { auth } from './auth.js';

export const storage = {
  /** Ανέβασε αρχείο, επέστρεψε public URL + metadata */
  async upload(file, convId) {
    const me = await auth.currentUser();
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
    const path = `${me.id}/${convId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const { error } = await supabase.storage
      .from('attachments')
      .upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type || undefined });
    if (error) throw error;

    const { data } = supabase.storage.from('attachments').getPublicUrl(path);
    return {
      url: data.publicUrl,
      name: file.name,
      size: file.size,
      isImage: (file.type || '').startsWith('image/'),
      isAudio: (file.type || '').startsWith('audio/'),
    };
  },
};
