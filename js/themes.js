// Προεγκατεστημένα θέματα εμφάνισης (χρώματα + φόντο) για όλη την εφαρμογή.
// Ο χρήστης επιλέγει· η επιλογή αποθηκεύεται τοπικά (localStorage).

const DARK = {
  bg: '#0e0f14', bg2: '#171922', bg3: '#1f2230', panel: '#14161d',
  text: '#eceef4', textDim: '#9aa0b0', border: '#262a38',
  bubbleThem: '#232634', bubbleThemText: '#eceef4',
  shadow: '0 8px 30px rgba(0,0,0,.4)',
};
const LIGHT = {
  bg: '#eef0f6', bg2: '#ffffff', bg3: '#f2f3f9', panel: '#ffffff',
  text: '#1a1d29', textDim: '#6b7185', border: '#e3e5ee',
  bubbleThem: '#ffffff', bubbleThemText: '#1a1d29',
  shadow: '0 8px 30px rgba(60,60,120,.12)',
};

// helper: base (dark/light) + accent/brand + προαιρετικά overrides βασικών χρωμάτων
function make(base, accent, accent2, brand, extra = {}) {
  const b = { ...(base === 'light' ? LIGHT : DARK), ...extra };
  return {
    dark: base !== 'light',
    vars: {
      '--bg': b.bg, '--bg-2': b.bg2, '--bg-3': b.bg3, '--panel': b.panel,
      '--text': b.text, '--text-dim': b.textDim, '--border': b.border,
      '--bubble-them': b.bubbleThem, '--bubble-them-text': b.bubbleThemText,
      '--shadow': b.shadow,
      '--accent': accent, '--accent-2': accent2,
      '--accent-soft': hexA(accent, 0.15),
      '--brand': brand,
      '--brand-2': `linear-gradient(135deg, ${accent}, ${accent2})`,
      '--bubble-me': accent2, '--bubble-me-text': '#ffffff',
    },
  };
}
function hexA(hex, a) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export const THEMES = [
  { id: 'yoli',    name: 'Yoli',        ...make('dark',  '#e5187a', '#7b2ff7', 'linear-gradient(135deg,#ff8a00 0%,#ec1e79 40%,#7b2ff7 75%,#23b5d3 100%)') },
  { id: 'ocean',   name: 'Ωκεανός',     ...make('dark',  '#22b8d6', '#2b6ef0', 'linear-gradient(135deg,#22c1d6 0%,#2b6ef0 60%,#5a35e0 100%)', { bg:'#08111e', bg2:'#0f1a2b', bg3:'#152338', panel:'#0d1622', border:'#1e3049' }) },
  { id: 'sunset',  name: 'Ηλιοβασίλεμα', ...make('dark',  '#ff5a5f', '#ff2d7e', 'linear-gradient(135deg,#ffb03a 0%,#ff6a3d 45%,#ff2d7e 100%)', { bg:'#150c12', bg2:'#20121b', bg3:'#2b1824', panel:'#1a0f17', border:'#3a2130' }) },
  { id: 'grape',   name: 'Σταφύλι',     ...make('dark',  '#8b5cf6', '#6c4cf1', 'linear-gradient(135deg,#a855f7 0%,#6c4cf1 100%)', { bg:'#0d0b16', bg2:'#151327', bg3:'#1e1b33', panel:'#131024', border:'#2a2748' }) },
  { id: 'midnight',name: 'Μεσάνυχτα',   ...make('dark',  '#00d4ff', '#3b82f6', 'linear-gradient(135deg,#00d4ff 0%,#3b82f6 100%)', { bg:'#05070d', bg2:'#0b0f18', bg3:'#111726', panel:'#080b12', border:'#1a2233' }) },
  { id: 'forest',  name: 'Σμαράγδι',    ...make('dark',  '#14b8a6', '#0ea5e9', 'linear-gradient(135deg,#2dd4bf 0%,#14b8a6 50%,#0ea5e9 100%)', { bg:'#08120f', bg2:'#0f1c18', bg3:'#152720', panel:'#0c1713', border:'#1e3329' }) },
  { id: 'light',   name: 'Ημέρα',       ...make('light', '#e5187a', '#7b2ff7', 'linear-gradient(135deg,#ff8a00 0%,#ec1e79 40%,#7b2ff7 75%,#23b5d3 100%)') },
  { id: 'rose',    name: 'Ροζ',         ...make('light', '#e5187a', '#c026d3', 'linear-gradient(135deg,#fb7185 0%,#e5187a 50%,#c026d3 100%)', { bg:'#fdeef4', bg2:'#ffffff', bg3:'#fbe6ef', panel:'#ffffff', border:'#f3d3e2' }) },
  { id: 'sky',     name: 'Ουρανός',     ...make('light', '#0284c7', '#2563eb', 'linear-gradient(135deg,#38bdf8 0%,#0284c7 50%,#2563eb 100%)', { bg:'#eaf3fb', bg2:'#ffffff', bg3:'#e2eef8', panel:'#ffffff', border:'#d3e3f0' }) },
];

const KEY = 'yoli-theme-id';
const CKEY = 'yoli-custom';

export function getCustom() {
  try { return JSON.parse(localStorage.getItem(CKEY)) || null; } catch { return null; }
}
export function setCustom(cfg) { try { localStorage.setItem(CKEY, JSON.stringify(cfg)); } catch {} }

export function buildCustom(cfg) {
  const c = cfg || { base: 'dark', accent: '#e5187a', accent2: '#7b2ff7' };
  const brand = `linear-gradient(135deg, ${c.accent}, ${c.accent2})`;
  return { id: 'custom', name: 'Δικό μου', ...make(c.base, c.accent, c.accent2, brand) };
}

export function applyTheme(id) {
  const theme = id === 'custom' ? buildCustom(getCustom()) : (THEMES.find((t) => t.id === id) || THEMES[0]);
  document.body.dataset.theme = theme.dark ? 'dark' : 'light';
  // Τα inline μεταβλητές μπαίνουν στο body ώστε να υπερισχύουν των body[data-theme] κανόνων.
  for (const [k, v] of Object.entries(theme.vars)) document.body.style.setProperty(k, v);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.vars['--accent']);
  try { localStorage.setItem(KEY, id); } catch {}
  return theme;
}

export function currentThemeId() {
  try { return localStorage.getItem(KEY) || 'yoli'; } catch { return 'yoli'; }
}

export function initTheme() {
  return applyTheme(currentThemeId());
}
