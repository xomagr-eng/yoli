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
    const t = (file.type || '');
    return {
      url: data.publicUrl,
      name: file.name,
      size: file.size,
      isImage: t.startsWith('image/'),
      isAudio: t.startsWith('audio/'),
      isVideo: t.startsWith('video/'),
    };
  },

  /** Ανέβασε εικόνα προφίλ (avatar), επέστρεψε public URL */
  async uploadAvatar(blob, ext = 'jpg') {
    const me = await auth.currentUser();
    const path = `avatars/${me.id}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from('attachments')
      .upload(path, blob, { cacheControl: '3600', upsert: true, contentType: blob.type || 'image/jpeg' });
    if (error) throw error;
    const { data } = supabase.storage.from('attachments').getPublicUrl(path);
    return data.publicUrl;
  },
};
