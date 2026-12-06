// Gamification μελέτης: XP, επίπεδα, σερί ημερών, επιτεύγματα (τοπικά ανά χρήστη).
const KEY = 'yoli-gamify';

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }
function today() { return new Date().toISOString().slice(0, 10); }

const ACHV = [
  { id: 'first', name: '🎓 Πρώτη μελέτη', test: (s) => s.sessions >= 1 },
  { id: 'min25', name: '⏱️ 25 λεπτά', test: (s) => s.minutes >= 25 },
  { id: 'min120', name: '📚 2 ώρες', test: (s) => s.minutes >= 120 },
  { id: 'min600', name: '🔥 10 ώρες', test: (s) => s.minutes >= 600 },
  { id: 'streak3', name: '⚡ Σερί 3 ημερών', test: (s) => s.streak >= 3 },
  { id: 'streak7', name: '🏆 Σερί 7 ημερών', test: (s) => s.streak >= 7 },
  { id: 'lvl5', name: '🌟 Επίπεδο 5', test: (s) => level(s.xp) >= 5 },
];

function level(xp) { return Math.floor(Math.sqrt((xp || 0) / 60)) + 1; }

export const gamify = {
  stats() {
    const s = load();
    return {
      xp: s.xp || 0, minutes: s.minutes || 0, streak: s.streak || 0,
      sessions: s.sessions || 0, level: level(s.xp || 0),
      achievements: s.achievements || [],
      nextLevelXp: Math.pow(level(s.xp || 0), 2) * 60,
    };
  },

  /** Ολοκλήρωση συνεδρίας εστίασης: επιστρέφει { xpGained, newAchievements } */
  finishFocus(minutes) {
    const s = load();
    s.minutes = (s.minutes || 0) + minutes;
    s.sessions = (s.sessions || 0) + 1;
    const gained = minutes * 4;
    s.xp = (s.xp || 0) + gained;
    // σερί ημερών
    const t = today();
    if (s.lastDay !== t) {
      const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      s.streak = (s.lastDay === y) ? (s.streak || 0) + 1 : 1;
      s.lastDay = t;
    }
    // επιτεύγματα
    s.achievements = s.achievements || [];
    const newly = [];
    for (const a of ACHV) {
      if (!s.achievements.includes(a.id) && a.test({ ...s, xp: s.xp })) { s.achievements.push(a.id); newly.push(a.name); }
    }
    save(s);
    return { xpGained: gained, newAchievements: newly };
  },

  achName(id) { return (ACHV.find((a) => a.id === id) || {}).name || id; },
};
