// SOS / Έκτακτη ανάγκη: επαφές, υπηρεσίες, τοποθεσία, ειδοποίηση σε site (webhook).
const KEY = 'yoli-sos';

// Επίσημοι αριθμοί έκτακτης ανάγκης Ελλάδας
export const EMERGENCY = [
  { name: 'Ευρωπαϊκός Αριθμός Έκτακτης Ανάγκης', num: '112', icon: '🚨' },
  { name: 'Άμεση Δράση (Αστυνομία)', num: '100', icon: '🚔' },
  { name: 'ΕΚΑΒ (Ασθενοφόρο)', num: '166', icon: '🚑' },
  { name: 'Πυροσβεστική', num: '199', icon: '🚒' },
  { name: 'Χαμόγελο του Παιδιού', num: '1056', icon: '🧒' },
];

export const sos = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } },
  set(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {} },
  contacts() { return this.get().contacts || []; },
  alertConv() { return this.get().alertConv || ''; },
  webhook() { return this.get().webhook || ''; },
  countdown() { const n = this.get().countdown; return (n === undefined || n === null || n === '') ? 10 : Math.max(0, Math.min(30, Number(n) || 0)); },

  /** Τρέχουσα τοποθεσία (ή null αν αρνηθεί/αποτύχει) */
  async location() {
    return new Promise((res) => {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(
        (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
        () => res(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });
  },

  mapsLink(loc) { return loc ? `https://maps.google.com/?q=${loc.lat},${loc.lng}` : ''; },

  /** SMS composer link προς τις επαφές (ανοίγει την εφαρμογή μηνυμάτων προ-συμπληρωμένη) */
  smsLink(text) {
    const nums = this.contacts().map((c) => String(c.phone).replace(/\s+/g, '')).filter(Boolean);
    if (!nums.length) return '';
    return `sms:${nums.join(',')}?body=${encodeURIComponent(text)}`;
  },

  /** Ανέβασμα ειδοποίησης σε εξωτερικό site (webhook POST) */
  async postWebhook(url, payload) {
    if (!url) return false;
    try {
      await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      return true;
    } catch {
      try { await fetch(url, { method: 'POST', mode: 'no-cors', body: JSON.stringify(payload) }); return true; } catch { return false; }
    }
  },
};
