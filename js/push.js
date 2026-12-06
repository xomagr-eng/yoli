// Push notifications με κλειστό app (Web Push + VAPID). Χρειάζεται Edge Function για την αποστολή.
import { supabase } from './supabaseClient.js';
import { CONFIG } from './config.js';
import { auth } from './auth.js';

function urlB64ToUint8(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const b = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export const push = {
  supported() { return 'serviceWorker' in navigator && 'PushManager' in window && !!CONFIG.VAPID_PUBLIC_KEY; },
  granted() { return 'Notification' in window && Notification.permission === 'granted'; },

  async enable() {
    if (!this.supported()) return { ok: false, reason: 'unsupported' };
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return { ok: false, reason: 'denied' };
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(CONFIG.VAPID_PUBLIC_KEY) });
    const me = await auth.currentUser();
    if (me) { try { await supabase.from('push_subscriptions').upsert({ user_id: me.id, subscription: sub.toJSON() }, { onConflict: 'user_id,subscription' }); } catch {} }
    return { ok: true };
  },

  /** Ενεργοποίηση σιωπηλά αν έχει ήδη δοθεί άδεια */
  async autoEnable() { if (this.supported() && this.granted()) { try { await this.enable(); } catch {} } },
};
