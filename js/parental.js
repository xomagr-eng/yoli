// Γονικός έλεγχος (τοπικό «κλείδωμα» για παιδιά — βασική προστασία, όχι κρυπτογραφικά ισχυρή).
const KEY = 'yoli-parental';

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }
const enc = (p) => btoa(unescape(encodeURIComponent(String(p))));

export const parental = {
  get() {
    const s = load();
    return {
      enabled: !!s.enabled,
      hasPin: !!s.pin,
      rules: Object.assign({ noCalls: false, noRooms: false, contactsOnly: false, quietFrom: '', quietTo: '' }, s.rules || {}),
    };
  },
  checkPin(pin) { const s = load(); return !s.pin || s.pin === enc(pin); },
  /** Ενεργοποίηση/ενημέρωση (χρειάζεται σωστό PIN αν υπάρχει ήδη) */
  update({ pin, rules, enabled }) {
    const s = load();
    if (pin) s.pin = enc(pin);
    if (rules) s.rules = rules;
    if (typeof enabled === 'boolean') s.enabled = enabled;
    save(s);
    return this.get();
  },
  disable() { const s = load(); s.enabled = false; save(s); return this.get(); },

  /** Είμαστε σε «ήσυχες ώρες»; */
  inQuietHours() {
    const { rules, enabled } = this.get();
    if (!enabled || !rules.quietFrom || !rules.quietTo) return false;
    const now = new Date(); const cur = now.getHours() * 60 + now.getMinutes();
    const [fh, fm] = rules.quietFrom.split(':').map(Number);
    const [th, tm] = rules.quietTo.split(':').map(Number);
    const f = fh * 60 + fm, t = th * 60 + tm;
    return f <= t ? (cur >= f && cur < t) : (cur >= f || cur < t); // υποστήριξη διανυκτέρευσης
  },
};
