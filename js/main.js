// ============================================================
//  PAREA — κύρια λογική & διεπαφή
// ============================================================
import { IS_CONFIGURED } from './supabaseClient.js';
import { CONFIG } from './config.js';
import { auth } from './auth.js';
import { chat } from './chat.js';
import { storage } from './storage.js';
import { calls } from './calls.js';
import { room } from './room.js';
import { gamify } from './gamify.js';
import { parental } from './parental.js';
import { sos, EMERGENCY } from './sos.js';
import { hood, HOOD_KINDS, kindOf } from './neighborhood.js';
import { push } from './push.js';
import { AVATARS, avatarUri } from './avatars.js';
import { THEMES, applyTheme, currentThemeId, initTheme, getCustom, setCustom, buildCustom } from './themes.js';

// pdf.js (φορτώνεται όταν χρειαστεί)
let pdfjs = null;
async function ensurePdf() {
  if (!pdfjs) {
    pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.worker.min.mjs';
  }
  return pdfjs;
}

// Μοτίβα φόντου συνομιλίας
const CHAT_BGS = [
  { id: 'dots', name: 'Κουκκίδες' },
  { id: 'none', name: 'Απλό' },
  { id: 'grid', name: 'Πλέγμα' },
  { id: 'diagonal', name: 'Λοξές' },
  { id: 'cross', name: 'Σταυρωτό' },
  { id: 'hearts', name: 'Καρδιές' },
  { id: 'bubbles', name: 'Φούσκες' },
];
function currentChatBg() { try { return localStorage.getItem('yoli-chat-bg') || 'dots'; } catch { return 'dots'; } }
function chatBgImg() { try { return localStorage.getItem('yoli-chat-bg-img') || ''; } catch { return ''; } }
function applyChatBg(id) {
  const m = document.getElementById('messages');
  if (id === 'custom' && !chatBgImg()) id = 'dots';
  if (id === 'custom') document.body.style.setProperty('--chat-bg-img', `url("${chatBgImg()}")`);
  if (m) m.dataset.bg = id;
  try { localStorage.setItem('yoli-chat-bg', id); } catch {}
}

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => (s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('');
const avatarInner = (url, name) => (url ? `<img src="${esc(url)}" alt="">` : esc(initials(name)));
const linkify = (escaped) => escaped.replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener" class="msg-link">${u}</a>`);
const atBottom = () => { const b = $('messages'); return b.scrollHeight - b.scrollTop - b.clientHeight < 80; };
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 3000);
}
function fmtTime(iso) { return new Date(iso).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); }
function fmtDay(iso) {
  const d = new Date(iso), today = new Date(); today.setHours(0, 0, 0, 0);
  const y = new Date(today); y.setDate(y.getDate() - 1);
  const dd = new Date(d); dd.setHours(0, 0, 0, 0);
  if (+dd === +today) return 'Σήμερα';
  if (+dd === +y) return 'Χθες';
  return d.toLocaleDateString('el-GR', { day: 'numeric', month: 'long', year: 'numeric' });
}
function fileIcon(name = '') {
  const e = name.split('.').pop().toLowerCase();
  if (['pdf'].includes(e)) return '📕';
  if (['doc', 'docx'].includes(e)) return '📘';
  if (['xls', 'xlsx', 'csv'].includes(e)) return '📗';
  if (['zip', 'rar', '7z'].includes(e)) return '🗜️';
  if (['mp3', 'wav', 'ogg', 'm4a'].includes(e)) return '🎵';
  if (['mp4', 'mov', 'webm'].includes(e)) return '🎬';
  return '📄';
}
function humanSize(b) { if (!b) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`; }

// ---------- state ----------
const S = {
  me: null,
  conversations: [],
  activeConv: null,
  channel: null,       // realtime κανάλι ενεργής συνομιλίας
  readChannel: null,   // realtime read receipts ενεργής συνομιλίας
  listChannel: null,   // realtime για λίστα
  peopleMode: 'chat',  // 'chat' | 'group'
  selected: new Set(),
  otherReadAt: null,   // πότε διάβασε ο άλλος (ενεργή direct συνομιλία)
  rec: null,           // { recorder, chunks, timer, start }
};

// ============================================================
//  BOOT
// ============================================================
async function boot() {
  initTheme();
  applyChatBg(currentChatBg());
  registerSW();
  setupInstallPrompt();
  setupOnline();
  wireAuthUI();
  wireAppUI();
  wireTheme();
  maybeOnboard();
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.openConv) openConversation(e.data.openConv); });

  if (!IS_CONFIGURED) {
    $('auth-config-warning').classList.remove('hidden');
    $('au-submit').disabled = true;
    showAuth();
    return;
  }

  auth.onChange(async (user) => {
    if (user) await enterApp();
    else showAuth();
  });

  const user = await auth.currentUser();
  if (user) await enterApp(); else showAuth();
}

function registerSW() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// ---- PWA install prompt ----
let deferredPrompt = null;
function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferredPrompt = e;
    $('menu-install')?.classList.remove('hidden');
    $('auth-install')?.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    $('menu-install')?.classList.add('hidden');
    $('auth-install')?.classList.add('hidden');
    toast('Εγκαταστάθηκε! 🎉');
  });
  $('auth-install')?.addEventListener('click', installApp);
}
async function installApp() {
  if (!deferredPrompt) {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    return toast(ios ? 'Safari → Μοιρασμός → «Προσθήκη στην Αρχική οθόνη»' : 'Μενού browser → «Εγκατάσταση» / «Προσθήκη στην αρχική οθόνη»');
  }
  deferredPrompt.prompt(); await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('menu-install')?.classList.add('hidden');
  $('auth-install')?.classList.add('hidden');
}

// ---- Κατάσταση σύνδεσης ----
function setupOnline() {
  const upd = () => $('offline-banner').classList.toggle('hidden', navigator.onLine);
  window.addEventListener('online', upd); window.addEventListener('offline', upd); upd();
}

// ============================================================
//  AUTH UI
// ============================================================
function wireAuthUI() {
  let mode = 'login';
  document.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      mode = tab.dataset.tab;
      document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('active', t === tab));
      $('au-submit').textContent = mode === 'login' ? 'Σύνδεση' : 'Εγγραφή';
      $('au-pass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
      document.querySelector('.field-name').classList.toggle('hidden', mode !== 'signup');
      document.querySelector('.field-phone').classList.toggle('hidden', mode !== 'signup');
    });
  });

  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('au-email').value.trim();
    const pass = $('au-pass').value;
    const name = $('au-name').value.trim();
    const phone = $('au-phone').value.trim();
    const err = $('auth-error'); err.classList.add('hidden');
    $('au-submit').disabled = true; $('au-submit').textContent = '…';
    try {
      if (mode === 'signup') {
        if (!name) throw new Error('Γράψε το όνομά σου');
        if (!phone) throw new Error('Γράψε το κινητό σου τηλέφωνο');
        const res = await auth.signUp(email, pass, name, phone);
        if (!res.session) { toast('Έλεγξε το email σου για επιβεβαίωση (αν είναι ενεργή).'); }
      } else {
        await auth.signIn(email, pass);
      }
    } catch (ex) {
      err.textContent = translateError(ex.message); err.classList.remove('hidden');
    } finally {
      $('au-submit').disabled = false; $('au-submit').textContent = mode === 'login' ? 'Σύνδεση' : 'Εγγραφή';
    }
  });
}

function translateError(m = '') {
  if (/invalid login/i.test(m)) return 'Λάθος email ή κωδικός.';
  if (/already registered|already exists/i.test(m)) return 'Το email χρησιμοποιείται ήδη.';
  if (/password/i.test(m) && /6/.test(m)) return 'Ο κωδικός θέλει τουλάχιστον 6 χαρακτήρες.';
  if (/email/i.test(m) && /confirm/i.test(m)) return 'Επιβεβαίωσε πρώτα το email σου.';
  return m;
}

function showAuth() {
  $('app-screen').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
}

// ============================================================
//  ENTER APP
// ============================================================
async function enterApp() {
  $('auth-screen').classList.add('hidden');
  $('app-screen').classList.remove('hidden');

  S.me = await auth.myProfile();
  if (!S.me) { // profile δεν έχει φτιαχτεί ακόμα
    const u = await auth.currentUser();
    S.me = { id: u.id, display_name: u.email?.split('@')[0] || 'Εγώ' };
  }
  $('me-name').textContent = S.me.display_name;
  $('me-avatar').innerHTML = avatarInner(S.me.avatar_url, S.me.display_name);

  calls.init(S.me.id, {
    myName: () => S.me.display_name,
    onIncoming: onIncomingCall,
    onOutgoing: (c) => openCallScreen(c, 'Κλήση…'),
    onLocalStream: (s) => { $('local-video').srcObject = s; },
    onRemoteStream: (s) => { $('remote-video').srcObject = s; },
    onConnected: () => { $('call-status').textContent = 'Συνδέθηκε'; },
    onEnded: closeCallScreen,
  });

  applyParental();
  await loadConversations();
  try { scheduleReminders(await chat.listMeetings()); } catch {}
  push.autoEnable();
  handleInviteParam();
  handleShortcutParam();

  // realtime: ανανέωσε λίστα + ειδοποίηση σε κάθε νέο μήνυμα
  chat.unsubscribe(S.listChannel);
  S.listChannel = chat.subscribeToAllMessages(async (m) => {
    await loadConversations();
    if (m.sender_id === S.me.id) return;
    const isActiveOpen = S.activeConv?.id === m.conversation_id && !document.hidden;
    if (isActiveOpen) return; // το βλέπει ήδη
    const conv = S.conversations.find((c) => c.id === m.conversation_id);
    notify(conv?.title || 'Νέο μήνυμα', previewText(m), m.conversation_id);
    playPing();
    try { navigator.vibrate?.(80); } catch {}
  });

  document.addEventListener('visibilitychange', () => { if (!document.hidden) { auth.touch(); if (S.activeConv) chat.markRead(S.activeConv.id); } });

  // Heartbeat «τελευταία φορά online»
  auth.touch();
  clearInterval(S.heartbeat);
  S.heartbeat = setInterval(() => auth.touch(), 45000);
}

// Κείμενο κατάστασης (σε σύνδεση / τελευταία φορά)
function presenceText(p) {
  if (S.me && S.me.show_last_seen === false) return ''; // αμοιβαίο
  if (!p || p.show_last_seen === false || !p.last_seen) return '';
  const diff = Date.now() - new Date(p.last_seen).getTime();
  if (diff < 75000) return '🟢 σε σύνδεση';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `τελευταία φορά πριν ${mins}′`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `τελευταία φορά πριν ${hrs}ω`;
  return 'τελευταία φορά ' + new Date(p.last_seen).toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit' });
}

// ============================================================
//  CONVERSATION LIST
// ============================================================
async function loadConversations() {
  try {
    S.conversations = await chat.listConversations();
  } catch (e) { toast('Σφάλμα φόρτωσης: ' + e.message); return; }
  renderConversations();
}

function renderConversations() {
  const q = $('conv-search').value.trim().toLowerCase();
  const list = $('conv-list');
  const items = S.conversations.filter((c) => !q || c.title.toLowerCase().includes(q));
  if (!items.length) {
    list.innerHTML = `<div class="conv-empty-state">Καμία συνομιλία ακόμη.<br>Πάτα ✏️ για να ξεκινήσεις!</div>`;
    return;
  }
  list.innerHTML = items.map((c) => {
    const last = c.lastMessage;
    const preview = last ? previewText(last) : 'Νέα συνομιλία';
    const time = last ? fmtTime(last.created_at) : '';
    const av = c.avatar_url ? `<img src="${esc(c.avatar_url)}">` : esc(initials(c.title));
    const isActive = c.id === S.activeConv?.id;
    const badge = c.unread && !isActive ? `<span class="conv-unread">${c.unread > 99 ? '99+' : c.unread}</span>` : '';
    return `<div class="conv-item ${isActive ? 'active' : ''}" data-id="${c.id}">
      <div class="avatar">${av}</div>
      <div class="conv-main">
        <div class="conv-top"><span class="conv-name">${c.type === 'group' ? '👥 ' : ''}${esc(c.title)}</span><span class="conv-time">${time}</span></div>
        <div class="conv-bottom"><span class="conv-last">${esc(preview)}</span>${badge}</div>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('.conv-item').forEach((el) => el.addEventListener('click', () => openConversation(el.dataset.id)));
  updateTitleBadge();
}

function updateTitleBadge() {
  const total = S.conversations.reduce((n, c) => n + (c.id === S.activeConv?.id ? 0 : (c.unread || 0)), 0);
  document.title = (total > 0 ? `(${total}) ` : '') + 'Yoli — Δωρεάν μηνύματα για όλους';
}

function previewText(m) {
  if (m.type === 'video' || /\.(mp4|webm|mov|m4v|ogv)$/i.test(m.attachment_name || '')) return '🎬 Βίντεο';
  if (m.type === 'image') return (m.attachment_name || '').toLowerCase().endsWith('.gif') ? '🎞️ GIF' : '📷 Φωτογραφία';
  if (m.type === 'file') return '📎 Αρχείο';
  if (m.type === 'audio') return '🎵 Ηχητικό';
  if (m.type === 'call') return '📞 Κλήση';
  return m.content || '';
}

// ============================================================
//  OPEN CONVERSATION
// ============================================================
async function openConversation(convId) {
  const conv = S.conversations.find((c) => c.id === convId);
  if (!conv) return;
  S.activeConv = conv;
  renderConversations();

  $('empty-chat').classList.add('hidden');
  $('conversation').classList.remove('hidden');
  $('app-screen').classList.add('show-chat'); // κινητό
  // reset composer state από προηγούμενη συνομιλία
  editTarget = null; $('msg-input').value = ''; clearReplyBar(); stopTyping(); $('typing-ind').classList.add('hidden'); hideEmoji();

  $('chat-name').textContent = (conv.type === 'group' ? '👥 ' : '') + conv.title;
  $('chat-avatar').innerHTML = avatarInner(conv.avatar_url, conv.title);
  $('chat-subtitle').textContent = conv.type === 'group'
    ? `${conv.members.length} μέλη`
    : (presenceText(conv.others[0]) || conv.about || '');
  // Επιβεβαιώσεις ανάγνωσης ενεργές; (αμοιβαίο)
  S.receiptsOn = (S.me.read_receipts !== false) && (conv.type !== 'direct' || conv.others[0]?.read_receipts !== false);
  // βίντεο/φωνή μόνο σε 1-προς-1
  $('btn-voice-call').classList.toggle('hidden', conv.type === 'group');
  $('btn-video-call').classList.toggle('hidden', conv.type === 'group');

  $('messages').innerHTML = '<div class="conv-empty-state">Φόρτωση…</div>';

  requestNotifPermission(); // gesture: το άνοιγμα συνομιλίας

  // πότε διάβασε ο άλλος (για ✓✓) — μόνο σε 1-προς-1
  S.otherReadAt = conv.type === 'direct' ? await chat.othersReadAt(convId).catch(() => null) : null;

  let msgs = [];
  try { msgs = await chat.listMessages(convId); } catch (e) { toast(e.message); }
  renderMessages(msgs);
  chat.markRead(convId);
  await loadConversations(); // καθάρισε το badge μη-αναγνωσμένων

  // realtime νέα μηνύματα
  chat.unsubscribe(S.channel);
  S.channel = chat.subscribeToConversation(convId,
    async (mIns) => {
      if (S.activeConv?.id !== convId) return;
      if ($('messages').querySelector(`[data-mid="${mIns.id}"]`)) return; // απόφυγε διπλά
      const full = (await chat.getMessage(mIns.id)) || mIns;
      const wasBottom = atBottom();
      appendMessage(full, wasBottom);
      if (full.sender_id !== S.me.id) playIncoming();
      if (!wasBottom && full.sender_id !== S.me.id) { unseenNew++; showScrollBtn(true); }
      chat.markRead(convId);
    },
    async (u) => {
      if (S.activeConv?.id !== convId) return;
      const id = u.__reaction || u.id;
      const full = await chat.getMessage(id);
      if (full) replaceBubble(full);
    });

  // typing indicator
  chat.unsubscribe(S.typingCh);
  S.typingCh = chat.typingChannel(convId, (p) => showTyping(p));

  // realtime read receipts: όταν ο άλλος διαβάζει
  chat.unsubscribe(S.readChannel);
  S.readChannel = chat.subscribeToReads(convId, (member) => {
    if (S.activeConv?.id !== convId || member.user_id === S.me.id) return;
    const t = member.last_read_at ? new Date(member.last_read_at) : null;
    if (t && (!S.otherReadAt || t > S.otherReadAt)) { S.otherReadAt = t; updateReadReceipts(); }
  });
}

/** Ενημέρωση ✓/✓✓ στα δικά μου μηνύματα χωρίς πλήρες re-render */
function updateReadReceipts() {
  if (S.activeConv?.type !== 'direct' || !S.receiptsOn) return;
  document.querySelectorAll('#messages .msg-row.me').forEach((row) => {
    const chk = row.querySelector('.msg-check'); if (!chk) return;
    const ts = Number(row.dataset.ts || 0);
    const read = S.otherReadAt && ts <= +S.otherReadAt;
    chk.classList.toggle('read', !!read);
    chk.textContent = read ? '✓✓' : '✓';
  });
}

function renderMessages(msgs) {
  const box = $('messages');
  box.innerHTML = '';
  msgCache = {};
  let lastDay = '';
  for (const m of msgs) {
    msgCache[m.id] = m;
    const day = fmtDay(m.created_at);
    if (day !== lastDay) { box.insertAdjacentHTML('beforeend', `<div class="day-sep">${day}</div>`); lastDay = day; }
    box.insertAdjacentHTML('beforeend', bubbleHtml(m));
  }
  box.querySelectorAll('.msg-row').forEach(wireBubble);
  box.scrollTop = box.scrollHeight;
  unseenNew = 0; showScrollBtn(false);
}

let unseenNew = 0;
function showScrollBtn(show) {
  $('scroll-bottom').classList.toggle('hidden', !show);
  const badge = $('sb-badge');
  badge.textContent = unseenNew || '';
  badge.classList.toggle('hidden', !unseenNew);
}
function scrollToBottom() {
  const b = $('messages'); b.scrollTop = b.scrollHeight;
  unseenNew = 0; showScrollBtn(false);
}

let msgCache = {};
function reactionsHtml(m) {
  const rs = m.message_reactions || [];
  if (!rs.length) return '';
  const by = {};
  for (const r of rs) (by[r.emoji] ??= []).push(r.user_id);
  const chips = Object.entries(by).map(([em, users]) =>
    `<span class="react-chip ${users.includes(S.me.id) ? 'mine' : ''}" data-emoji="${em}">${em} ${users.length}</span>`).join('');
  return `<div class="react-row">${chips}</div>`;
}
function bubbleHtml(m) {
  const mine = m.sender_id === S.me.id;
  const senderName = m.profiles?.display_name || '';
  const showSender = S.activeConv?.type === 'group' && !mine;
  if (m.deleted) {
    return `<div class="msg-row ${mine ? 'me' : 'them'}" data-mid="${m.id}" data-ts="${+new Date(m.created_at)}"><div class="bubble deleted">🚫 Το μήνυμα διαγράφηκε</div></div>`;
  }
  let body = '';
  if (m.type === 'image' && m.attachment_url) {
    body = `<img class="attach-img" src="${esc(m.attachment_url)}" loading="lazy">`;
    if (m.content) body += `<div>${esc(m.content)}</div>`;
  } else if (m.type === 'audio' && m.attachment_url) {
    body = `<audio controls preload="metadata" src="${esc(m.attachment_url)}"></audio>`;
  } else if (m.attachment_url && (m.type === 'video' || /\.(mp4|webm|mov|m4v|ogv)$/i.test(m.attachment_name || ''))) {
    body = `<video class="attach-video" controls preload="metadata" src="${esc(m.attachment_url)}"></video>`;
    if (m.content) body += `<div>${esc(m.content)}</div>`;
  } else if (m.type === 'file' && m.attachment_url) {
    body = `<a class="attach-file" href="${esc(m.attachment_url)}" target="_blank" download>
      <span class="fi">${fileIcon(m.attachment_name)}</span>
      <span><div>${esc(m.attachment_name || 'Αρχείο')}</div><small>${humanSize(m.attachment_size)}</small></span></a>`;
  } else {
    body = linkify(esc(m.content));
  }
  // απάντηση σε (reply preview)
  let reply = '';
  if (m.reply) {
    const rn = m.reply.profiles?.display_name || 'Μήνυμα';
    const rt = m.reply.deleted ? 'διαγραμμένο μήνυμα' : previewText(m.reply);
    reply = `<div class="reply-quote"><span class="rq-name">${esc(rn)}</span><span class="rq-text">${esc(rt)}</span></div>`;
  }
  const edited = m.edited_at ? '<span class="edited">επεξ. </span>' : '';
  let check = '';
  if (mine && S.activeConv?.type === 'direct') {
    const read = S.receiptsOn && S.otherReadAt && new Date(m.created_at) <= S.otherReadAt;
    check = `<span class="msg-check ${read ? 'read' : ''}">${read ? '✓✓' : '✓'}</span>`;
  }
  return `<div class="msg-row ${mine ? 'me' : 'them'}" data-mid="${m.id}" data-ts="${+new Date(m.created_at)}">
    <div class="bubble">
      ${showSender ? `<div class="sender">${esc(senderName)}</div>` : ''}
      ${reply}
      ${body}
      <span class="time">${edited}${fmtTime(m.created_at)}${check}</span>
    </div>${reactionsHtml(m)}</div>`;
}

function wireBubble(row) {
  if (!row) return;
  const img = row.querySelector('img.attach-img');
  if (img) img.addEventListener('click', () => window.open(img.src, '_blank'));
  row.querySelectorAll('.react-chip').forEach((c) => c.addEventListener('click', (e) => {
    e.stopPropagation(); chat.toggleReaction(row.dataset.mid, c.dataset.emoji);
  }));
}

function appendMessage(m, scroll) {
  const box = $('messages');
  const empty = box.querySelector('.conv-empty-state'); if (empty) box.innerHTML = '';
  msgCache[m.id] = m;
  box.insertAdjacentHTML('beforeend', bubbleHtml(m));
  wireBubble(box.querySelector(`[data-mid="${m.id}"]`));
  if (scroll) box.scrollTop = box.scrollHeight;
}

/** Αντικατάσταση ενός bubble μετά από edit/delete/reaction */
function replaceBubble(m) {
  msgCache[m.id] = m;
  const row = $('messages').querySelector(`[data-mid="${m.id}"]`);
  if (!row) return;
  row.outerHTML = bubbleHtml(m);
  wireBubble($('messages').querySelector(`[data-mid="${m.id}"]`));
}

// ============================================================
//  SEND
// ============================================================
let replyTarget = null;
let editTarget = null;
async function sendText() {
  const input = $('msg-input');
  const text = input.value.trim();
  if (!text || !S.activeConv) return;
  input.value = '';
  stopTyping();
  // Λειτουργία επεξεργασίας
  if (editTarget) {
    const id = editTarget; editTarget = null; clearReplyBar();
    try { await chat.editMessage(id, text); const full = await chat.getMessage(id); if (full) replaceBubble(full); }
    catch (e) { toast('Δεν επεξεργάστηκε: ' + e.message); }
    return;
  }
  const rt = replyTarget; clearReplyBar();
  try {
    const m = await chat.sendMessage(S.activeConv.id, { content: text, type: 'text', reply_to: rt });
    appendMessage(m, true); playSent();
  } catch (e) { toast('Δεν στάλθηκε: ' + e.message); input.value = text; }
}

function clearReplyBar() { replyTarget = null; $('reply-bar').classList.add('hidden'); if (!editTarget) $('msg-input').placeholder = 'Γράψε μήνυμα…'; }

// ---- Ενέργειες μηνύματος (reactions, reply, edit, delete) ----
const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
function openMsgActions(mid) {
  const m = msgCache[mid]; if (!m) return;
  const mine = m.sender_id === S.me.id;
  $('ma-emojis').innerHTML = QUICK_EMOJIS.map((e) => `<button data-e="${e}">${e}</button>`).join('');
  $('ma-emojis').querySelectorAll('button').forEach((b) => b.onclick = () => { chat.toggleReaction(mid, b.dataset.e); closeMsgActions(); });
  const btns = ['<button data-a="reply">↩️ Απάντηση</button>'];
  if (m.type === 'text' && m.content) btns.push('<button data-a="copy">📋 Αντιγραφή</button>');
  if (mine && m.type === 'text') btns.push('<button data-a="edit">✏️ Επεξεργασία</button>');
  if (mine) btns.push('<button data-a="info">ℹ️ Στοιχεία (ποιος είδε)</button>');
  if (mine) btns.push('<button data-a="delete" class="danger">🗑️ Διαγραφή</button>');
  $('ma-buttons').innerHTML = btns.join('');
  $('ma-buttons').querySelectorAll('button').forEach((b) => b.onclick = () => doMsgAction(b.dataset.a, m));
  $('msg-actions').classList.remove('hidden');
}
function closeMsgActions() { $('msg-actions').classList.add('hidden'); }
async function doMsgAction(a, m) {
  closeMsgActions();
  if (a === 'reply') startReply(m);
  else if (a === 'copy') { try { await navigator.clipboard.writeText(m.content || ''); toast('Αντιγράφηκε'); } catch {} }
  else if (a === 'edit') startEdit(m);
  else if (a === 'info') openMsgInfo(String(+new Date(m.created_at)));
  else if (a === 'delete') { if (confirm('Διαγραφή μηνύματος;')) { try { await chat.deleteMessage(m.id); const f = await chat.getMessage(m.id); if (f) replaceBubble(f); } catch (e) { toast(e.message); } } }
}
function startReply(m) {
  replyTarget = m.id; editTarget = null; $('msg-input').value = '';
  $('rb-name').textContent = m.sender_id === S.me.id ? 'Εσύ' : (m.profiles?.display_name || 'Μήνυμα');
  $('rb-text').textContent = m.deleted ? 'διαγραμμένο' : previewText(m);
  $('reply-bar').classList.remove('hidden'); $('msg-input').focus();
}
function startEdit(m) {
  editTarget = m.id; replyTarget = null;
  $('rb-name').textContent = '✏️ Επεξεργασία μηνύματος';
  $('rb-text').textContent = m.content || '';
  $('reply-bar').classList.remove('hidden');
  $('msg-input').value = m.content || ''; $('msg-input').focus();
}

// ---- Typing indicator ----
let typingTimer = null, typingActive = false, typingHideTimer = null;
function onTypingInput() {
  if (!S.typingCh) return;
  if (!typingActive) { typingActive = true; chat.sendTyping(S.typingCh, S.me.display_name, true); }
  clearTimeout(typingTimer); typingTimer = setTimeout(stopTyping, 2500);
}
function stopTyping() {
  if (typingActive) { typingActive = false; clearTimeout(typingTimer); chat.sendTyping(S.typingCh, S.me.display_name, false); }
}
function showTyping(p) {
  const el = $('typing-ind');
  if (p && p.typing) {
    el.textContent = `${p.name || 'Κάποιος'} γράφει…`;
    el.classList.remove('hidden');
    clearTimeout(typingHideTimer); typingHideTimer = setTimeout(() => el.classList.add('hidden'), 4500);
  } else { el.classList.add('hidden'); }
}

async function sendAttachment(file) {
  if (!S.activeConv) return;
  if (file.size > 50 * 1024 * 1024) return toast('Πολύ μεγάλο αρχείο (όριο ~50MB). Στείλε μικρότερο βίντεο.');
  toast('Ανέβασμα…');
  try {
    const up = await storage.upload(file, S.activeConv.id);
    const type = up.isImage ? 'image' : (up.isAudio ? 'audio' : 'file');
    const m = await chat.sendMessage(S.activeConv.id, {
      type, attachment_url: up.url, attachment_name: up.name, attachment_size: up.size,
    });
    appendMessage(m, true);
  } catch (e) { toast('Αποτυχία ανεβάσματος: ' + e.message); }
}

// ============================================================
//  ΗΧΟΓΡΑΦΗΣΗ ΦΩΝΗΤΙΚΩΝ
// ============================================================
async function toggleRecording() {
  if (S.rec) return stopRecording(true);
  if (!S.activeConv) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch { return toast('Δεν έχω πρόσβαση στο μικρόφωνο'); }
  const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    const send = S.rec?.send;
    clearInterval(S.rec?.timer);
    const usedMime = recorder.mimeType || mime || 'audio/webm';
    S.rec = null;
    $('composer').classList.remove('recording');
    $('rec-bar').classList.add('hidden');
    if (!send || !chunks.length) return;
    const ext = usedMime.includes('mp4') ? 'm4a' : usedMime.includes('ogg') ? 'ogg' : 'webm';
    const blob = new Blob(chunks, { type: usedMime });
    const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: usedMime });
    await sendAttachment(file);
  };
  S.rec = { recorder, chunks, send: false, start: Date.now(), timer: null };
  S.rec.timer = setInterval(() => {
    const s = Math.floor((Date.now() - S.rec.start) / 1000);
    $('rec-timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (s >= 300) stopRecording(true); // όριο 5 λεπτά
  }, 250);
  $('rec-timer').textContent = '0:00';
  $('rec-bar').classList.remove('hidden');
  $('composer').classList.add('recording');
  $('btn-mic').textContent = '⏹️';
  recorder.start();
}

function stopRecording(send) {
  if (!S.rec) return;
  S.rec.send = send;
  $('btn-mic').textContent = '🎤';
  try { S.rec.recorder.stop(); } catch {}
}

// ============================================================
//  ΕΙΔΟΠΟΙΗΣΕΙΣ (foreground/background όσο το app είναι ανοιχτό)
// ============================================================
function requestNotifPermission() {
  try {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  } catch {}
}

function notify(title, body, convId) {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(title, { body, icon: 'icons/icon-192.png', tag: convId, renotify: true });
      n.onclick = () => { window.focus(); if (convId) openConversation(convId); n.close(); };
    }
  } catch {}
}

let audioCtx = null;
function soundOn() { try { return localStorage.getItem('yoli-sound') !== 'off'; } catch { return true; } }
function toggleSound() {
  const next = soundOn() ? 'off' : 'on';
  try { localStorage.setItem('yoli-sound', next); } catch {}
  $('sidebar-menu').classList.add('hidden');
  if (next === 'on') playIncoming();
  toast(next === 'on' ? '🔊 Ήχος μηνυμάτων: Ναι' : '🔇 Ήχος μηνυμάτων: Όχι');
}
function _tones(seq) {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    seq.forEach(([f, start, dur, vol]) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      o.connect(g); g.connect(audioCtx.destination);
      const s = t + start;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(vol, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
      o.start(s); o.stop(s + dur + 0.03);
    });
  } catch {}
}
// ---- Μελωδίες ειδοποίησης (ο χρήστης διαλέγει) ----
// [συχνότητα Hz, έναρξη s, διάρκεια s, ένταση]
const MELODIES = [
  { id: 'dingdong', name: '🔔 Ντιν-ντον', seq: [[880, 0, 0.18, 0.16], [1320, 0.12, 0.22, 0.16]] },
  { id: 'chime',    name: '🎐 Κουδουνάκι', seq: [[1047, 0, 0.14, 0.13], [1319, 0.1, 0.14, 0.13], [1568, 0.2, 0.26, 0.14]] },
  { id: 'pop',      name: '🫧 Ποπ',        seq: [[520, 0, 0.07, 0.14], [990, 0.05, 0.1, 0.14]] },
  { id: 'bells',    name: '✨ Καμπανάκια',  seq: [[1319, 0, 0.1, 0.12], [1760, 0.12, 0.1, 0.12], [1319, 0.24, 0.1, 0.1], [2093, 0.34, 0.3, 0.13]] },
  { id: 'marimba',  name: '🎵 Μαρίμπα',    seq: [[784, 0, 0.12, 0.14], [1047, 0.12, 0.12, 0.14], [1319, 0.24, 0.28, 0.15]] },
  { id: 'happy',    name: '😊 Χαρούμενο',  seq: [[659, 0, 0.1, 0.14], [784, 0.1, 0.1, 0.14], [988, 0.2, 0.1, 0.14], [1319, 0.3, 0.3, 0.15]] },
  { id: 'soft',     name: '🌙 Απαλό',      seq: [[587, 0, 0.3, 0.1], [880, 0.15, 0.4, 0.1]] },
];
function currentMelody() { try { return localStorage.getItem('yoli-melody') || 'dingdong'; } catch { return 'dingdong'; } }
function melodySeq(id) { return (MELODIES.find((m) => m.id === id) || MELODIES[0]).seq; }
// Ειδοποίηση (εκτός συζήτησης) — επιλεγμένη μελωδία
function playPing() { _tones(melodySeq(currentMelody())); }
// Εισερχόμενο μέσα στη συζήτηση — διακριτικό «τικ»
function playIncoming() { _tones([[1660, 0, 0.12, 0.09]]); }
// Αποστολή — πολύ απαλό
function playSent() { _tones([[1200, 0, 0.08, 0.05]]); }

// Προεπισκόπηση μελωδίας (αγνοεί το mute για το preview)
function previewMelody(seq) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    seq.forEach(([f, start, dur, vol]) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
      const s = t + start;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(vol, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
      o.start(s); o.stop(s + dur + 0.03);
    });
  } catch {}
}
function openMelodyModal() {
  $('sidebar-menu').classList.add('hidden');
  renderMelodyList();
  $('melody-modal').classList.remove('hidden');
}
function renderMelodyList() {
  const cur = currentMelody();
  const box = $('melody-list');
  box.innerHTML = MELODIES.map((m) =>
    `<button type="button" class="melody-row ${m.id === cur ? 'selected' : ''}" data-id="${m.id}">
      <span class="melody-name">${m.name}</span>
      <span class="melody-play">▶</span>
    </button>`).join('');
  box.querySelectorAll('.melody-row').forEach((el) => el.addEventListener('click', () => {
    const id = el.dataset.id;
    try { localStorage.setItem('yoli-melody', id); } catch {}
    previewMelody(melodySeq(id));
    renderMelodyList();
  }));
}

// ============================================================
//  APP UI WIRING
// ============================================================
function wireAppUI() {
  $('composer').addEventListener('submit', (e) => { e.preventDefault(); sendText(); });
  $('btn-emoji').addEventListener('click', toggleEmoji);
  $('btn-attach').addEventListener('click', () => { hideEmoji(); $('file-input').click(); });
  $('file-input').addEventListener('change', (e) => { if (e.target.files[0]) sendAttachment(e.target.files[0]); e.target.value = ''; });
  $('btn-mic').addEventListener('click', toggleRecording);
  $('btn-rec-cancel').addEventListener('click', () => stopRecording(false));
  $('conv-search').addEventListener('input', renderConversations);
  $('btn-back').addEventListener('click', () => $('app-screen').classList.remove('show-chat'));

  // Μενού sidebar
  $('btn-menu').addEventListener('click', () => $('sidebar-menu').classList.toggle('hidden'));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#btn-menu') && !e.target.closest('#sidebar-menu')) $('sidebar-menu').classList.add('hidden');
  });
  $('sidebar-menu').addEventListener('click', (e) => {
    const act = e.target.dataset.action; if (!act) return;
    $('sidebar-menu').classList.add('hidden');
    if (act === 'logout') auth.signOut();
    if (act === 'theme') openThemeModal();
    if (act === 'profile') openProfile();
    if (act === 'meetings') openMeetings();
    if (act === 'hood') openHood();
    if (act === 'parental') openParental();
    if (act === 'install') installApp();
    if (act === 'invite') openInvite();
    if (act === 'push') enablePush();
    if (act === 'sound') toggleSound();
    if (act === 'melody') openMelodyModal();
  });
  $('btn-close-melody').addEventListener('click', () => $('melody-modal').classList.add('hidden'));

  // SOS / Έκτακτη ανάγκη
  $('btn-sos').addEventListener('click', openSos);
  $('sos-close').addEventListener('click', closeSos);
  $('sos-send').addEventListener('click', sendSos);
  $('sos-safe').addEventListener('click', cancelSos);
  $('sos-count-cancel').addEventListener('click', cancelSosCountdown);
  $('me-avatar').addEventListener('click', silentSosTap);
  $('sos-setup-open').addEventListener('click', openSosSetup);
  $('btn-close-sossetup').addEventListener('click', () => $('sos-setup').classList.add('hidden'));
  $('sos-addcontact').addEventListener('click', () => addSosContactRow());
  $('sos-save').addEventListener('click', saveSos);

  // Γειτονιά / Πλατεία
  $('btn-hood-back').addEventListener('click', closeHood);
  $('btn-hood-map').addEventListener('click', () => switchHoodTab('map'));
  $('hood-tabs').addEventListener('click', (e) => { const t = e.target.closest('.hood-tab'); if (t) switchHoodTab(t.dataset.tab); });
  $('hood-fab').addEventListener('click', openHoodCompose);
  $('btn-close-hood').addEventListener('click', () => $('hood-compose').classList.add('hidden'));
  $('hc-save').addEventListener('click', saveHoodPost);

  // Νέα συνομιλία / ομάδα
  $('btn-new-chat').addEventListener('click', () => openPeople('chat'));
  $('btn-new-group').addEventListener('click', () => openPeople('group'));
  $('btn-close-people').addEventListener('click', () => $('people-modal').classList.add('hidden'));
  $('people-search').addEventListener('input', renderPeople);
  $('btn-create-group').addEventListener('click', createGroup);

  // Προφίλ
  $('btn-close-profile').addEventListener('click', () => $('profile-modal').classList.add('hidden'));
  $('btn-save-profile').addEventListener('click', saveProfile);
  $('pf-showabout').addEventListener('click', (e) => { pfShowAbout = !pfShowAbout; e.currentTarget.classList.toggle('on', pfShowAbout); });
  $('pf-upload-btn').addEventListener('click', () => $('pf-upload-input').click());
  $('pf-upload-input').addEventListener('change', (e) => { if (e.target.files[0]) uploadProfilePhoto(e.target.files[0]); e.target.value = ''; });
  $('pf-receipts').addEventListener('click', (e) => { pfReceipts = !pfReceipts; e.currentTarget.classList.toggle('on', pfReceipts); });
  $('pf-lastseen').addEventListener('click', (e) => { pfLastSeen = !pfLastSeen; e.currentTarget.classList.toggle('on', pfLastSeen); });
  // Στοιχεία μηνύματος (ποιος/πότε είδε)
  $('messages').addEventListener('click', (e) => {
    if (e.target.closest('a,img,audio,button,.react-chip')) return;
    const row = e.target.closest('.msg-row');
    if (row && !row.querySelector('.bubble.deleted')) openMsgActions(row.dataset.mid);
  });
  $('btn-close-msginfo').addEventListener('click', () => $('msginfo-modal').classList.add('hidden'));
  $('scroll-bottom').addEventListener('click', scrollToBottom);
  $('messages').addEventListener('scroll', () => { if (atBottom()) showScrollBtn(false); });
  // Ενέργειες μηνύματος / reply / typing
  $('msg-actions').addEventListener('click', (e) => { if (e.target.id === 'msg-actions') closeMsgActions(); });
  $('rb-cancel').addEventListener('click', () => { if (editTarget) { editTarget = null; $('msg-input').value = ''; } clearReplyBar(); });
  $('msg-input').addEventListener('input', onTypingInput);
  // Προφίλ επαφής (κλικ στην κεφαλίδα 1-1)
  $('chat-avatar').addEventListener('click', openActiveContact);
  $('chat-name').addEventListener('click', openActiveContact);
  $('btn-close-contact').addEventListener('click', () => $('contact-modal').classList.add('hidden'));
  // Συναντήσεις & γονικός έλεγχος
  $('btn-close-meetings').addEventListener('click', () => $('meetings-modal').classList.add('hidden'));
  $('mt-create').addEventListener('click', createMeetingUI);
  $('btn-close-parental').addEventListener('click', () => $('parental-modal').classList.add('hidden'));
  // Πρόσκληση
  $('btn-close-invite').addEventListener('click', () => $('invite-modal').classList.add('hidden'));
  $('invite-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(inviteLink); toast('Αντιγράφηκε'); } catch {} });
  $('invite-share').addEventListener('click', async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Yoli', text: 'Έλα στο Yoli!', url: inviteLink }); } catch {} }
    else { try { await navigator.clipboard.writeText(inviteLink); toast('Αντιγράφηκε (η κοινοποίηση δεν υποστηρίζεται)'); } catch {} }
  });
  // Onboarding
  $('ob-next').addEventListener('click', obNext);
  $('ob-skip').addEventListener('click', obFinish);

  // Κλήσεις
  $('btn-voice-call').addEventListener('click', () => startCall(false));
  $('btn-video-call').addEventListener('click', () => startCall(true));

  // Δωμάτιο μελέτης/συνάντησης
  $('btn-room').addEventListener('click', () => openRoom());
  $('btn-room-leave').addEventListener('click', leaveRoom);
  $('room-leave2').addEventListener('click', leaveRoom);
  $('btn-room-share').addEventListener('click', () => $('room-file').click());
  $('room-file').addEventListener('change', (e) => { if (e.target.files[0]) shareDoc(e.target.files[0]); e.target.value = ''; });
  $('pdf-prev').addEventListener('click', () => navDoc(-1));
  $('pdf-next').addEventListener('click', () => navDoc(1));
  $('pdf-follow').addEventListener('change', (e) => room.setFollowing(e.target.checked));
  $('doc-view').addEventListener('scroll', onDocScroll);
  $('btn-room-qa').addEventListener('click', () => $('room-qa').classList.toggle('hidden'));
  $('btn-qa-close').addEventListener('click', () => $('room-qa').classList.add('hidden'));
  $('room-mic').addEventListener('click', (e) => { const m = room.toggleMic(); e.currentTarget.classList.toggle('active', m); });
  $('room-cam').addEventListener('click', (e) => { const off = room.toggleCam(); e.currentTarget.classList.toggle('active', off); });
  $('qa-composer').addEventListener('submit', (e) => { e.preventDefault(); sendQA(); });

  // Δείκτης/μαρκαδόρος/πίνακας
  $('btn-room-annotate').addEventListener('click', toggleAnnotate);
  document.querySelectorAll('.ink-t[data-tool]').forEach((b) => b.addEventListener('click', () => selectTool(b.dataset.tool)));
  $('ink-clear').addEventListener('click', () => clearOverlay(true));
  const ov = $('doc-overlay');
  ov.addEventListener('mousedown', onOverlayDown); ov.addEventListener('mousemove', onOverlayMove); window.addEventListener('mouseup', onOverlayUp);
  ov.addEventListener('touchstart', onOverlayDown, { passive: false }); ov.addEventListener('touchmove', onOverlayMove, { passive: false }); ov.addEventListener('touchend', onOverlayUp);
  window.addEventListener('resize', () => { if (!$('doc-overlay').classList.contains('hidden')) resizeOverlay(); });
  // Χρονόμετρο
  $('btn-room-timer').addEventListener('click', toggleTimer);
  $('timer-focus').addEventListener('click', () => startTimer('focus'));
  $('timer-break').addEventListener('click', () => startTimer('break'));
  $('timer-stop').addEventListener('click', stopTimer);
  // Κουίζ
  $('btn-room-quiz').addEventListener('click', openQuiz);
  $('btn-quiz-close').addEventListener('click', () => $('room-quiz').classList.add('hidden'));
  $('quiz-addopt').addEventListener('click', addQuizOpt);
  $('quiz-send').addEventListener('click', sendQuizForm);
  // Σύνοψη
  $('btn-room-recap').addEventListener('click', openRecap);
  $('btn-close-recap').addEventListener('click', () => $('recap-modal').classList.add('hidden'));
  $('btn-recap-copy').addEventListener('click', () => { navigator.clipboard?.writeText($('recap-body').textContent); toast('Αντιγράφηκε'); });
  // Ανάγνωση & λεξικό
  $('doc-read').addEventListener('click', readAloud);
  $('doc-html').addEventListener('dblclick', onDocDblClick);
  // Reactions & χέρι
  $('room-react-1').addEventListener('click', () => sendReaction('👍'));
  $('room-react-2').addEventListener('click', () => sendReaction('❤️'));
  $('room-react-3').addEventListener('click', () => sendReaction('😂'));
  $('room-hand').addEventListener('click', toggleHand);
  $('btn-hangup').addEventListener('click', () => calls.hangup());
  $('btn-reject').addEventListener('click', () => calls.hangup());
  $('btn-answer').addEventListener('click', () => { $('call-incoming').classList.add('hidden'); $('call-controls').classList.remove('hidden'); $('call-status').textContent = 'Σύνδεση…'; calls.accept(); });
  $('btn-mute').addEventListener('click', (e) => { const muted = calls.toggleMute(); e.currentTarget.classList.toggle('active', muted); });
  $('btn-cam').addEventListener('click', (e) => { const off = calls.toggleVideo(); e.currentTarget.classList.toggle('active', off); });

}

// ============================================================
//  ΘΕΜΑΤΑ / ΧΡΩΜΑΤΑ
// ============================================================
function wireTheme() {
  $('btn-theme-auth').addEventListener('click', openThemeModal);
  $('btn-close-theme').addEventListener('click', () => $('theme-modal').classList.add('hidden'));
  $('cu-apply').addEventListener('click', () => {
    const cfg = { base: $('cu-base').value, accent: $('cu-accent').value, accent2: $('cu-accent2').value };
    setCustom(cfg);
    applyTheme('custom');
    renderThemeGrid();
    toast('Το δικό σου θέμα εφαρμόστηκε');
  });
  $('bg-upload-input').addEventListener('change', (e) => { onBgUpload(e.target.files[0]); e.target.value = ''; });
}

function openThemeModal() {
  $('sidebar-menu').classList.add('hidden');
  renderThemeGrid();
  renderBgGrid();
  // prefill custom inputs από αποθηκευμένο (ή τρέχον)
  const cu = getCustom() || { base: document.body.dataset.theme, accent: '#e5187a', accent2: '#7b2ff7' };
  $('cu-base').value = cu.base || 'dark';
  $('cu-accent').value = cu.accent || '#e5187a';
  $('cu-accent2').value = cu.accent2 || '#7b2ff7';
  $('theme-modal').classList.remove('hidden');
}

function renderBgGrid() {
  const cur = currentChatBg();
  const grid = $('bg-grid');
  const img = chatBgImg();
  let html = CHAT_BGS.map((b) =>
    `<div class="bg-card ${b.id === cur ? 'selected' : ''}" data-id="${b.id}">
      <div class="bg-sw bgp" data-bg="${b.id}"></div>
      <div class="bg-name">${b.name}</div>
    </div>`).join('');
  if (img) {
    html += `<div class="bg-card ${cur === 'custom' ? 'selected' : ''}" data-id="custom">
      <div class="bg-sw" style="background:url('${esc(img)}') center/cover;"></div>
      <div class="bg-name">Δική μου</div>
    </div>`;
  }
  html += `<div class="bg-card bg-upload" data-upload="1">
      <div class="bg-sw bg-upload-sw">＋</div>
      <div class="bg-name">Ανέβασε εικόνα</div>
    </div>`;
  grid.innerHTML = html;
  grid.querySelectorAll('.bg-card').forEach((el) => el.addEventListener('click', () => {
    if (el.dataset.upload) { $('bg-upload-input').click(); return; }
    applyChatBg(el.dataset.id);
    renderBgGrid();
  }));
}

async function onBgUpload(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) return toast('Διάλεξε εικόνα');
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
    const maxW = 1280, scale = Math.min(1, maxW / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    const dataUrl = c.toDataURL('image/jpeg', 0.82);
    localStorage.setItem('yoli-chat-bg-img', dataUrl);
    applyChatBg('custom');
    renderBgGrid();
    toast('🖼️ Το φόντο ορίστηκε');
  } catch (e) { toast('Σφάλμα: ' + (e.message || 'δεν αποθηκεύτηκε')); }
}

function renderThemeGrid() {
  const cur = currentThemeId();
  const grid = $('theme-grid');
  grid.innerHTML = THEMES.map((t) => {
    const v = t.vars;
    return `<div class="theme-card ${t.id === cur ? 'selected' : ''}" data-id="${t.id}">
      <div class="theme-swatch" style="background:${v['--bg']}">
        <span class="dot" style="background:${v['--brand']}"></span>
        <span class="bar" style="background:${v['--brand']}"></span>
      </div>
      <div class="theme-name">${t.name}</div>
    </div>`;
  }).join('');
  grid.querySelectorAll('.theme-card').forEach((el) => el.addEventListener('click', () => {
    applyTheme(el.dataset.id);
    renderThemeGrid();
  }));
}

// ============================================================
//  PEOPLE MODAL (νέα συνομιλία / ομάδα)
// ============================================================
let allPeople = [];
async function openPeople(mode) {
  S.peopleMode = mode; S.selected.clear();
  $('people-title').textContent = mode === 'group' ? 'Νέα ομάδα' : 'Νέα συνομιλία';
  $('people-search').value = '';
  document.querySelector('.field-group-name').classList.toggle('hidden', mode !== 'group');
  $('btn-create-group').classList.toggle('hidden', mode !== 'group');
  if (mode === 'group') { $('group-name').value = ''; wireGroupPresets(); }
  $('people-modal').classList.remove('hidden');
  $('people-list').innerHTML = '<div class="conv-empty-state">Φόρτωση…</div>';
  try { allPeople = await chat.listPeople(); } catch (e) { toast(e.message); }
  renderPeople();
}

function renderPeople() {
  const q = $('people-search').value.trim().toLowerCase();
  const list = allPeople.filter((p) => !q || p.display_name.toLowerCase().includes(q));
  const box = $('people-list');
  if (!list.length) { box.innerHTML = `<div class="conv-empty-state">Κανείς ${q ? 'δεν βρέθηκε' : 'ακόμη — μόλις εγγραφεί κι άλλος θα εμφανιστεί εδώ'}.</div>`; return; }
  box.innerHTML = list.map((p) => `
    <div class="person ${S.selected.has(p.id) ? 'selected' : ''}" data-id="${p.id}">
      <div class="avatar">${p.avatar_url ? `<img src="${esc(p.avatar_url)}">` : esc(initials(p.display_name))}</div>
      <div><div class="pname">${esc(p.display_name)}</div><div class="pabout">${esc(p.about || '')}</div></div>
      ${S.peopleMode === 'group' ? '<div class="pcheck">✓</div>' : ''}
    </div>`).join('');
  box.querySelectorAll('.person').forEach((el) => el.addEventListener('click', () => onPersonClick(el.dataset.id)));
}

async function onPersonClick(userId) {
  if (S.peopleMode === 'group') {
    if (S.selected.has(userId)) S.selected.delete(userId); else S.selected.add(userId);
    renderPeople();
    return;
  }
  // 1-προς-1: άνοιξε/φτιάξε συνομιλία
  $('people-modal').classList.add('hidden');
  try {
    const convId = await chat.getOrCreateDirect(userId);
    await loadConversations();
    await openConversation(convId);
  } catch (e) { toast('Σφάλμα: ' + e.message); }
}

let _presetsWired = false;
function wireGroupPresets() {
  const box = $('group-presets');
  if (!box || _presetsWired) return;
  _presetsWired = true;
  box.querySelectorAll('.chip').forEach((el) => el.addEventListener('click', () => {
    $('group-name').value = el.dataset.name;
    box.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
    el.classList.add('active');
    $('group-name').focus();
  }));
}

async function createGroup() {
  const name = $('group-name').value.trim();
  if (!name) return toast('Δώσε όνομα ομάδας');
  if (S.selected.size === 0) return toast('Διάλεξε τουλάχιστον ένα μέλος');
  try {
    const convId = await chat.createGroup(name, [...S.selected]);
    $('people-modal').classList.add('hidden');
    $('group-name').value = '';
    await loadConversations();
    await openConversation(convId);
  } catch (e) { toast('Σφάλμα: ' + e.message); }
}

// ============================================================
//  PROFILE
// ============================================================
let pickedAvatar = null;
let pfShowAbout = true, pfReceipts = true, pfLastSeen = true;
function openProfile() {
  $('pf-name').value = S.me.display_name || '';
  $('pf-phone').value = S.me.phone || '';
  $('pf-about').value = S.me.about || '';
  pickedAvatar = S.me.avatar_url || null;
  pfShowAbout = S.me.show_about !== false;
  pfReceipts = S.me.read_receipts !== false;
  pfLastSeen = S.me.show_last_seen !== false;
  $('pf-showabout').classList.toggle('on', pfShowAbout);
  $('pf-receipts').classList.toggle('on', pfReceipts);
  $('pf-lastseen').classList.toggle('on', pfLastSeen);
  $('pf-avatar-current').innerHTML = avatarInner(pickedAvatar, S.me.display_name);
  renderAvatarGrid();
  renderProfileViewers();
  $('profile-modal').classList.remove('hidden');
}
async function renderProfileViewers() {
  const box = $('pf-viewers'); box.innerHTML = '<div class="pf-empty">Φόρτωση…</div>';
  let list = [];
  try { list = await chat.listProfileViewers(); } catch (e) { box.innerHTML = `<div class="pf-empty">${esc(e.message)}</div>`; return; }
  const seen = new Map();
  for (const v of list) if (!seen.has(v.viewer_id)) seen.set(v.viewer_id, v);
  const rows = [...seen.values()];
  box.innerHTML = rows.length
    ? rows.map((v) => miRow(v.profiles?.display_name, v.profiles?.avatar_url, new Date(v.viewed_at).toLocaleString('el-GR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))).join('')
    : '<div class="pf-empty">Κανείς δεν έχει δει το προφίλ σου ακόμη.</div>';
}
function renderAvatarGrid() {
  const grid = $('avatar-grid');
  grid.innerHTML = AVATARS.map((a) => {
    const uri = avatarUri(a.svg);
    const sel = uri === pickedAvatar ? 'selected' : '';
    return `<button class="av-opt ${sel}" data-uri="${esc(uri)}" type="button">${a.svg}</button>`;
  }).join('');
  grid.querySelectorAll('.av-opt').forEach((el) => el.addEventListener('click', () => {
    pickedAvatar = el.dataset.uri;
    $('pf-avatar-current').innerHTML = `<img src="${esc(pickedAvatar)}" alt="">`;
    renderAvatarGrid();
  }));
}
async function saveProfile() {
  try {
    S.me = await auth.updateProfile({
      display_name: $('pf-name').value.trim(),
      phone: $('pf-phone').value.trim(),
      about: $('pf-about').value.trim(),
      avatar_url: pickedAvatar,
      show_about: pfShowAbout,
      read_receipts: pfReceipts,
      show_last_seen: pfLastSeen,
    });
    $('me-name').textContent = S.me.display_name;
    $('me-avatar').innerHTML = avatarInner(S.me.avatar_url, S.me.display_name);
    $('profile-modal').classList.add('hidden');
    await loadConversations();
    toast('Αποθηκεύτηκε');
  } catch (e) { toast(e.message); }
}

// ---- Ανέβασμα δικής σου φωτό προφίλ ----
async function resizeImage(file, size = 320) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const s = Math.min(img.width, img.height);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
  URL.revokeObjectURL(img.src);
  return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}
async function uploadProfilePhoto(file) {
  if (!file.type.startsWith('image/')) return toast('Διάλεξε εικόνα');
  toast('Ανέβασμα φωτό…');
  try {
    const blob = await resizeImage(file, 320);
    const url = await storage.uploadAvatar(blob, 'jpg');
    pickedAvatar = url;
    $('pf-avatar-current').innerHTML = `<img src="${esc(url)}" alt="">`;
    renderAvatarGrid();
    toast('Έτοιμη — πάτα «Αποθήκευση»');
  } catch (e) { toast('Αποτυχία: ' + e.message); }
}

// ---- Στοιχεία μηνύματος: ποιος & πότε το είδε ----
function miRow(name, avatar, time, pending) {
  return `<div class="mi-row"><div class="avatar">${avatarInner(avatar, name)}</div><span class="mi-name">${esc(name || 'Μέλος')}</span><span class="${pending ? 'mi-pending' : 'mi-time'}">${esc(time)}</span></div>`;
}
async function openMsgInfo(ts) {
  const conv = S.activeConv; if (!conv) return;
  const created = new Date(Number(ts));
  const body = $('msginfo-body'); body.innerHTML = '<div class="pf-empty">Φόρτωση…</div>';
  $('msginfo-modal').classList.remove('hidden');
  const sentLine = `<div class="mi-sent">📤 Στάλθηκε: ${created.toLocaleString('el-GR')}</div>`;
  if (S.me.read_receipts === false) {
    body.innerHTML = sentLine + '<div class="pf-empty">🔕 Έχεις κλειστές τις επιβεβαιώσεις ανάγνωσης — δεν βλέπεις πότε διάβασαν οι άλλοι.</div>';
    return;
  }
  let info = [];
  try { info = await chat.readInfo(conv.id); } catch (e) { body.innerHTML = `<div class="pf-empty">${esc(e.message)}</div>`; return; }
  const readBy = [], notYet = [], hidden = [];
  for (const m of info) {
    const rec = { name: m.profiles?.display_name, avatar: m.profiles?.avatar_url };
    if (m.profiles?.read_receipts === false) { hidden.push(rec); continue; }
    const t = m.last_read_at ? new Date(m.last_read_at) : null;
    if (t && t >= created) readBy.push({ ...rec, at: t }); else notYet.push(rec);
  }
  readBy.sort((a, b) => a.at - b.at);
  let h = sentLine;
  h += `<div class="mi-sec">✓✓ Διαβάστηκε από (${readBy.length})</div>`;
  h += readBy.length ? readBy.map((r) => miRow(r.name, r.avatar, r.at.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }))).join('') : '<div class="pf-empty">Κανείς ακόμη</div>';
  if (notYet.length) {
    h += `<div class="mi-sec">Δεν το είδαν ακόμη (${notYet.length})</div>`;
    h += notYet.map((r) => miRow(r.name, r.avatar, '—', true)).join('');
  }
  if (hidden.length) {
    h += `<div class="mi-sec">🔕 Κλειστές επιβεβαιώσεις (${hidden.length})</div>`;
    h += hidden.map((r) => miRow(r.name, r.avatar, 'κρυφό', true)).join('');
  }
  body.innerHTML = h;
}

// ---- Προφίλ επαφής (+ καταγραφή προβολής) ----
function openActiveContact() {
  const c = S.activeConv;
  if (c && c.type === 'direct' && c.others[0]) openContactProfile(c.others[0]);
}
async function openContactProfile(user) {
  if (!user) return;
  chat.logProfileView(user.id);
  const body = $('contact-body'); body.innerHTML = '<div class="pf-empty">Φόρτωση…</div>';
  $('contact-modal').classList.remove('hidden');
  let p = user;
  try { p = (await chat.getProfile(user.id)) || user; } catch {}
  const about = (p.show_about === false) ? '' : (p.about || '');
  const pres = presenceText(p);
  const tel = p.phone ? `<p><a class="msg-link" href="tel:${esc(String(p.phone).replace(/\s+/g, ''))}">📞 ${esc(p.phone)}</a></p>` : '';
  body.innerHTML = `<div class="contact-hero"><div class="avatar avatar-lg">${avatarInner(p.avatar_url, p.display_name)}</div><h2>${esc(p.display_name || 'Χρήστης')}</h2>${pres ? `<p>${esc(pres)}</p>` : ''}${tel}<p>${esc(about)}</p></div>`;
  $('contact-msg').onclick = async () => {
    $('contact-modal').classList.add('hidden');
    try { const cid = await chat.getOrCreateDirect(p.id); await loadConversations(); await openConversation(cid); } catch (e) { toast(e.message); }
  };
}

// ============================================================
//  CALLS UI
// ============================================================
function startCall(video) {
  const c = S.activeConv;
  if (!c || c.type !== 'direct') return;
  const peer = c.others[0];
  if (!peer) return toast('Δεν βρέθηκε παραλήπτης');
  calls.startCall({ convId: c.id, peerId: peer.id, peerName: c.title, video });
}
function openCallScreen(c, status) {
  $('call-screen').classList.remove('hidden');
  $('call-name').textContent = c.peerName || 'Κλήση';
  $('call-avatar').textContent = initials(c.peerName);
  $('call-status').textContent = status;
  $('btn-cam').classList.toggle('hidden', !c.video);
  const incoming = c.role === 'callee';
  $('call-incoming').classList.toggle('hidden', !incoming);
  $('call-controls').classList.toggle('hidden', incoming);
}
function onIncomingCall(c) {
  openCallScreen(c, c.video ? 'Εισερχόμενη βιντεοκλήση' : 'Εισερχόμενη κλήση');
}
function closeCallScreen() {
  $('call-screen').classList.add('hidden');
  $('remote-video').srcObject = null;
  $('local-video').srcObject = null;
  $('btn-mute').classList.remove('active');
  $('btn-cam').classList.remove('active');
}

// ============================================================
//  ΔΩΜΑΤΙΟ ΜΕΛΕΤΗΣ / ΣΥΝΑΝΤΗΣΗΣ
// ============================================================
const RS = { pdfDoc: null, url: null, pageNum: 1, numPages: 1, rendering: false, qaChannel: null,
  tool: 'pointer', color: '#ff2d7e', drawing: false, last: null, hands: {}, startedAt: 0 };

async function openRoom() {
  const conv = S.activeConv;
  if (!conv) return;
  $('room-screen').classList.remove('hidden');
  $('room-name').textContent = (conv.type === 'group' ? '👥 ' : '') + conv.title;
  $('room-videos').innerHTML = '';
  $('doc-empty').classList.remove('hidden');
  $('doc-view').classList.add('hidden');
  $('doc-bar').classList.add('hidden');
  $('ink-tools').classList.add('hidden');
  $('doc-overlay').classList.add('hidden');
  RS.pdfDoc = null; RS.url = null; RS.pageNum = 1; RS.hands = {}; RS.startedAt = Date.now();
  updateXpBadge();
  initInkColors();

  requestNotifPermission();
  await room.open(conv.id, {
    myId: S.me.id, myName: S.me.display_name, video: true,
    handlers: {
      onLocalStream: (s) => setLocalTile(s),
      onParticipants: (list) => { $('room-count').textContent = `${list.length} άτομ${list.length === 1 ? 'ο' : 'α'}`; },
      onPeerStream: (pid, stream) => addPeerTile(pid, stream),
      onPeerLeave: (pid) => { removePeerTile(pid); delete RS.hands[pid]; },
      onDoc: (state) => onRoomDoc(state),
      onApp: (kind, data, from) => onRoomApp(kind, data, from),
      onLeft: () => {},
    },
  });
  loadQA(conv.id);
}

// Δρομολόγηση ζωντανών γεγονότων δωματίου
function onRoomApp(kind, data, from) {
  if (from === S.me.id && kind !== 'timer') return; // δικά μας τα βλέπουμε ήδη (εκτός χρονομέτρου)
  if (kind === 'ink') drawRemoteInk(data);
  else if (kind === 'clear') clearOverlay();
  else if (kind === 'reaction') showReaction(data.emoji, data.name);
  else if (kind === 'hand') { RS.hands[from] = data.up ? data.name : null; renderHands(); }
  else if (kind === 'quiz') showQuizLive(data, from);
  else if (kind === 'answer') recordAnswer(data, from);
  else if (kind === 'timer') applyTimer(data);
  else if (kind === 'board') setBoardMode(data.on, false);
}

function leaveRoom() {
  room.leave();
  if (RS.qaChannel) { chat.unsubscribe(RS.qaChannel); RS.qaChannel = null; }
  clearInterval(RS.timerInt);
  try { speechSynthesis.cancel(); } catch {}
  RS.pdfDoc = null; RS.timer = null; RS.strokes = []; RS.pointers = {};
  ['room-screen', 'room-qa', 'room-quiz', 'study-timer', 'doc-overlay', 'ink-tools'].forEach((id) => $(id).classList.add('hidden'));
  $('room-videos').innerHTML = '';
}

// ---- βίντεο πλακίδια ----
function tileHtml(id, name, muted) {
  return `<div class="vtile" id="vt-${id}">
    <video autoplay playsinline ${muted ? 'muted' : ''}></video>
    <div class="vaudio hidden"><div class="avatar">${esc(initials(name))}</div></div>
    <span class="vname">${esc(name)}</span>
  </div>`;
}
function setLocalTile(stream) {
  const box = $('room-videos');
  let el = $('vt-local');
  if (!el) { box.insertAdjacentHTML('afterbegin', tileHtml('local', S.me.display_name + ' (εσύ)', true)); el = $('vt-local'); }
  const v = el.querySelector('video'); v.srcObject = stream;
  toggleAudioOnly(el, stream);
}
function addPeerTile(pid, stream) {
  let el = document.getElementById(`vt-${pid}`);
  if (!el) {
    const p = (room.channel && room.channel.presenceState()[pid]?.[0]) || {};
    $('room-videos').insertAdjacentHTML('beforeend', tileHtml(pid, p.name || 'Μέλος', false));
    el = document.getElementById(`vt-${pid}`);
  }
  el.querySelector('video').srcObject = stream;
  toggleAudioOnly(el, stream);
}
function toggleAudioOnly(el, stream) {
  const hasVideo = stream && stream.getVideoTracks && stream.getVideoTracks().length > 0;
  el.querySelector('.vaudio').classList.toggle('hidden', !!hasVideo);
}
function removePeerTile(pid) { document.getElementById(`vt-${pid}`)?.remove(); }

// ---- κοινό έγγραφο (PDF / εικόνα / Word / Excel / κείμενο) ----
function kindFromName(name = '') {
  const e = name.split('.').pop().toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(e)) return 'image';
  if (e === 'pdf') return 'pdf';
  if (e === 'docx') return 'word';
  if (['xlsx', 'xls', 'csv'].includes(e)) return 'excel';
  return 'text';
}
const _scriptCache = {};
function loadScript(src) {
  return _scriptCache[src] ??= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
}

async function shareDoc(file) {
  const kind = kindFromName(file.name);
  if (file.name.toLowerCase().endsWith('.doc')) return toast('Το παλιό .doc δεν υποστηρίζεται — αποθήκευσέ το ως .docx');
  toast('Ανέβασμα «' + file.name + '»…');
  try {
    const up = await storage.upload(file, S.activeConv.id);
    await room.openDoc({ url: up.url, name: up.name, kind });
  } catch (e) { toast('Αποτυχία: ' + e.message); }
}

function posLabel(state) {
  return state.kind === 'pdf' ? `Παρουσιαστής: σελ. ${state.page}` : 'Συγχρονισμένο 🔗';
}

async function onRoomDoc(state) {
  if (!state?.url) return;
  RS.kind = state.kind; RS.docName = state.name;
  $('pdf-follow').checked = state.presenter ? false : state.following;
  $('doc-presenter').textContent = state.presenter ? 'Είσαι ο παρουσιαστής' : posLabel(state);
  $('room-doc-name') && ($('room-doc-name').textContent = state.name || '');
  if (state.url !== RS.url) { RS.url = state.url; await renderDoc(state); return; }
  // ίδιο έγγραφο -> συγχρονισμός θέσης (μόνο για όσους ακολουθούν)
  if (state.presenter || !state.following) return;
  if (state.kind === 'pdf') { if (state.page !== RS.pageNum) { RS.pageNum = state.page; await renderPdfPage(state.page); } }
  else applyScroll(state.page || 0);
}

async function renderDoc(state) {
  const isPdf = state.kind === 'pdf';
  $('doc-empty').classList.add('hidden');
  $('doc-view').classList.remove('hidden');
  $('doc-bar').classList.remove('hidden');
  $('pdf-canvas').classList.toggle('hidden', !isPdf);
  $('doc-html').classList.toggle('hidden', isPdf);
  ['pdf-prev', 'pdf-next', 'pdf-page'].forEach((id) => $(id).classList.toggle('hidden', !isPdf));
  if (isPdf) {
    await loadPdf(state.url); RS.pageNum = state.page || 1; await renderPdfPage(RS.pageNum);
  } else {
    await renderRich(state);
    if (!state.presenter && state.following) applyScroll(state.page || 0);
  }
}

async function renderRich(state) {
  const box = $('doc-html');
  box.innerHTML = '<div class="conv-empty-state">Φόρτωση…</div>';
  try {
    if (state.kind === 'image') {
      box.innerHTML = `<img class="doc-img" src="${esc(state.url)}" alt="">`;
    } else if (state.kind === 'word') {
      const mammoth = await loadMammoth();
      const buf = await (await fetch(state.url)).arrayBuffer();
      const r = await mammoth.convertToHtml({ arrayBuffer: buf });
      box.innerHTML = `<div class="doc-paper">${r.value}</div>`;
    } else if (state.kind === 'excel') {
      const XLSX = await loadXLSX();
      const buf = await (await fetch(state.url)).arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      box.innerHTML = wb.SheetNames.map((n) =>
        `<h4 class="sheet-title">${esc(n)}</h4><div class="sheet-wrap">${XLSX.utils.sheet_to_html(wb.Sheets[n])}</div>`).join('');
    } else {
      const txt = await (await fetch(state.url)).text();
      box.innerHTML = `<pre class="doc-text">${esc(txt)}</pre>`;
    }
  } catch (e) { box.innerHTML = `<div class="conv-empty-state">Δεν φορτώθηκε: ${esc(e.message)}</div>`; }
}

async function loadMammoth() {
  await loadScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js');
  return window.mammoth;
}
async function loadXLSX() {
  await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  return window.XLSX;
}

// ---- συγχρονισμός κύλισης (για μη-PDF) ----
let _scrollThrottle = 0;
function onDocScroll() {
  if (RS.applyingScroll || RS.kind === 'pdf' || !RS.url) return;
  const el = $('doc-view');
  const denom = (el.scrollHeight - el.clientHeight) || 1;
  const frac = el.scrollTop / denom;
  if (room.isPresenter) {
    const now = Date.now();
    if (now - _scrollThrottle > 180) { _scrollThrottle = now; room.setPage(frac); }
  } else if (room.following) {
    room.setFollowing(false); $('pdf-follow').checked = false;
  }
}
function applyScroll(frac) {
  const el = $('doc-view');
  RS.applyingScroll = true;
  el.scrollTop = frac * ((el.scrollHeight - el.clientHeight) || 0);
  setTimeout(() => { RS.applyingScroll = false; }, 80);
}

async function loadPdf(url) {
  try {
    const lib = await ensurePdf();
    $('doc-empty').classList.add('hidden');
    $('doc-view').classList.remove('hidden');
    $('doc-bar').classList.remove('hidden');
    RS.pdfDoc = await lib.getDocument(url).promise;
    RS.url = url; RS.numPages = RS.pdfDoc.numPages;
  } catch (e) { toast('Δεν φορτώθηκε το PDF: ' + e.message); }
}

async function renderPdfPage(n) {
  if (!RS.pdfDoc || RS.rendering) return;
  RS.rendering = true;
  try {
    n = Math.max(1, Math.min(n, RS.numPages));
    const page = await RS.pdfDoc.getPage(n);
    const canvas = $('pdf-canvas');
    const wrap = canvas.parentElement;
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(2.2, Math.max(0.4, (wrap.clientWidth - 32) / vp1.width));
    const viewport = page.getViewport({ scale });
    canvas.width = viewport.width; canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    $('pdf-page').textContent = `${n} / ${RS.numPages}`;
  } catch (e) { /* ignore */ } finally { RS.rendering = false; }
}

async function navDoc(delta) {
  if (!RS.pdfDoc) return;
  const next = Math.max(1, Math.min(RS.pageNum + delta, RS.numPages));
  if (next === RS.pageNum) return;
  RS.pageNum = next;
  await renderPdfPage(next);
  if (room.isPresenter) room.setPage(next);
  else { room.setFollowing(false); $('pdf-follow').checked = false; }
}

// ---- Ερωτήσεις/απαντήσεις (αποθηκεύονται ως μηνύματα της συνομιλίας) ----
async function loadQA(convId) {
  const box = $('qa-messages');
  box.innerHTML = '';
  try {
    const msgs = await chat.listMessages(convId, 100);
    for (const m of msgs) if (m.type === 'text') box.insertAdjacentHTML('beforeend', qaHtml(m));
    box.scrollTop = box.scrollHeight;
  } catch {}
  if (RS.qaChannel) chat.unsubscribe(RS.qaChannel);
  RS.qaChannel = chat.subscribeConversationAs(convId, 'qa', (m) => {
    if (m.type !== 'text') return;
    box.insertAdjacentHTML('beforeend', qaHtml(m));
    box.scrollTop = box.scrollHeight;
  });
}
function qaHtml(m) {
  const name = m.sender_id === S.me.id ? 'Εσύ' : (m.profiles?.display_name || 'Μέλος');
  return `<div class="qa-msg"><span class="qn">${esc(name)}:</span>${esc(m.content)}</div>`;
}
async function sendQA() {
  const input = $('qa-input');
  const text = input.value.trim();
  if (!text || !S.activeConv) return;
  input.value = '';
  try { await chat.sendMessage(S.activeConv.id, { content: text, type: 'text' }); }
  catch (e) { toast(e.message); input.value = text; }
}

// ============================================================
//  ΕΡΓΑΛΕΙΑ ΔΩΜΑΤΙΟΥ (δείκτης/μαρκαδόρος/πίνακας, reactions, κουίζ, χρονόμετρο, σύνοψη, ανάγνωση)
// ============================================================

// ---- Δείκτης / μαρκαδόρος / πίνακας (κοινός καμβάς) ----
function initInkColors() {
  const colors = ['#ff2d7e', '#7b2ff7', '#ffd54a', '#22c1d6', '#34e89e', '#111111', '#ffffff'];
  const box = $('ink-colors');
  box.innerHTML = colors.map((c) => `<span class="ic ${c === RS.color ? 'sel' : ''}" data-c="${c}" style="background:${c}"></span>`).join('');
  box.querySelectorAll('.ic').forEach((el) => el.addEventListener('click', () => { RS.color = el.dataset.c; initInkColors(); }));
}
function toggleAnnotate() {
  const show = $('doc-overlay').classList.contains('hidden');
  $('doc-overlay').classList.toggle('hidden', !show);
  $('ink-tools').classList.toggle('hidden', !show);
  if (show) resizeOverlay();
}
function selectTool(t) {
  RS.tool = t;
  document.querySelectorAll('.ink-t[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  if (t === 'board') setBoardMode(true, true);
  else setBoardMode(false, true);
}
function setBoardMode(on, broadcast) {
  $('doc-overlay').classList.toggle('board', on);
  if (broadcast) room.broadcast('board', { on });
}
function resizeOverlay() {
  const o = $('doc-overlay'); const r = o.getBoundingClientRect();
  o.width = r.width; o.height = r.height; redrawOverlay();
}
function overlayXY(e) {
  const o = $('doc-overlay'); const r = o.getBoundingClientRect();
  const p = e.touches ? e.touches[0] : e;
  return { x: (p.clientX - r.left) / r.width, y: (p.clientY - r.top) / r.height };
}
function onOverlayDown(e) { e.preventDefault(); RS.drawing = true; RS.last = overlayXY(e); if (RS.tool === 'pointer') sendPointer(RS.last); }
function onOverlayMove(e) {
  const p = overlayXY(e);
  if (RS.tool === 'pointer') { if (RS.drawing) sendPointer(p); return; }
  if (!RS.drawing) return;
  const seg = { x0: RS.last.x, y0: RS.last.y, x1: p.x, y1: p.y, color: RS.color, size: RS.tool === 'marker' ? 16 : 3.5, marker: RS.tool === 'marker' };
  RS.last = p; RS.strokes.push(seg); drawSegment(seg);
  room.broadcast('ink', seg);
}
function onOverlayUp() { RS.drawing = false; RS.last = null; }
let _ptThrottle = 0;
function sendPointer(p) {
  const now = Date.now(); if (now - _ptThrottle < 60) return; _ptThrottle = now;
  const data = { pointer: true, x: p.x, y: p.y, name: S.me.display_name, color: RS.color };
  RS.pointers[S.me.id] = { ...data, t: now }; ensurePointerLoop();
  room.broadcast('ink', data);
}
function drawRemoteInk(data, from) {
  if (data.pointer) { RS.pointers[from || data.name] = { ...data, t: Date.now() }; ensurePointerLoop(); }
  else { RS.strokes.push(data); drawSegment(data); }
}
function drawSegment(s) {
  const o = $('doc-overlay'); const ctx = o.getContext('2d');
  ctx.globalAlpha = s.marker ? 0.35 : 1; ctx.strokeStyle = s.color; ctx.lineWidth = (s.size || 3) ; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(s.x0 * o.width, s.y0 * o.height); ctx.lineTo(s.x1 * o.width, s.y1 * o.height); ctx.stroke();
  ctx.globalAlpha = 1;
}
function redrawOverlay() {
  const o = $('doc-overlay'); const ctx = o.getContext('2d');
  ctx.clearRect(0, 0, o.width, o.height);
  for (const s of RS.strokes) drawSegment(s);
}
let _ptLoop = null;
function ensurePointerLoop() { if (!_ptLoop) _ptLoop = requestAnimationFrame(pointerFrame); }
function pointerFrame() {
  const now = Date.now(); redrawOverlay();
  const o = $('doc-overlay'); const ctx = o.getContext('2d'); let alive = false;
  for (const k in RS.pointers) {
    const p = RS.pointers[k]; const age = now - p.t;
    if (age > 1400) { delete RS.pointers[k]; continue; }
    alive = true;
    const x = p.x * o.width, y = p.y * o.height; const a = Math.max(0, 1 - age / 1400);
    ctx.globalAlpha = a; ctx.fillStyle = p.color || '#ff2d7e';
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill();
    ctx.globalAlpha = Math.min(1, a + 0.2); ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif';
    ctx.fillText(p.name || '', x + 12, y + 4); ctx.globalAlpha = 1;
  }
  _ptLoop = alive ? requestAnimationFrame(pointerFrame) : null;
  if (!alive) redrawOverlay();
}
function clearOverlay(local) { RS.strokes = []; RS.pointers = {}; redrawOverlay(); if (local) room.broadcast('clear', {}); }

// ---- Reactions & «σήκωσε χέρι» ----
function sendReaction(emoji) { room.broadcast('reaction', { emoji, name: S.me.display_name }); showReaction(emoji); }
function showReaction(emoji) {
  const el = document.createElement('div'); el.className = 'react-float'; el.textContent = emoji;
  el.style.left = (15 + Math.random() * 60) + '%';
  $('room-screen').appendChild(el); setTimeout(() => el.remove(), 2200);
}
function toggleHand() {
  RS.myHand = !RS.myHand;
  if (RS.myHand) RS.hands[S.me.id] = S.me.display_name; else delete RS.hands[S.me.id];
  room.broadcast('hand', { up: RS.myHand, name: S.me.display_name });
  $('room-hand').classList.toggle('active', RS.myHand); renderHands();
}
function renderHands() {
  const names = Object.values(RS.hands).filter(Boolean);
  const el = $('room-hands');
  el.textContent = names.length ? ('✋ ' + names.join(', ')) : '';
  el.classList.toggle('hidden', !names.length);
}

// ---- Κουίζ / flashcards ----
let quizOptCount = 2;
function openQuiz() { closeSidePanels(); $('room-quiz').classList.remove('hidden'); if (!$('quiz-opts').children.length) { quizOptCount = 2; renderQuizOpts(); } }
function renderQuizOpts() {
  let h = '';
  for (let i = 0; i < quizOptCount; i++) h += `<div class="qopt"><input type="text" class="qo" placeholder="Απάντηση ${i + 1}"><label class="mark"><input type="radio" name="qcorrect" value="${i}" ${i === 0 ? 'checked' : ''}>σωστή</label></div>`;
  $('quiz-opts').innerHTML = h;
}
function sendQuizForm() {
  const q = $('quiz-q').value.trim();
  const opts = [...document.querySelectorAll('#quiz-opts .qo')].map((i) => i.value.trim()).filter(Boolean);
  if (!q || opts.length < 1) return toast('Γράψε ερώτηση και απαντήσεις');
  const flash = $('quiz-flash').checked;
  const correct = flash ? 0 : Number(document.querySelector('input[name=qcorrect]:checked')?.value || 0);
  const quiz = { id: Date.now(), q, opts, correct, flash };
  room.broadcast('quiz', quiz); showQuizLive(quiz, S.me.id);
  $('quiz-q').value = '';
}
function showQuizLive(quiz, from) {
  RS.curQuiz = { ...quiz, answered: false, host: from };
  $('room-quiz').classList.remove('hidden'); $('quiz-make').classList.add('hidden');
  const live = $('quiz-live'); live.classList.remove('hidden');
  if (quiz.flash) {
    live.innerHTML = `<div class="ql-q">🃏 ${esc(quiz.q)}</div><button class="quiz-opt-btn" id="flash-reveal">Δείξε απάντηση</button><div id="flash-back" class="ql-q hidden" style="margin-top:8px"></div>`;
    live.querySelector('#flash-reveal').onclick = () => { const b = live.querySelector('#flash-back'); b.textContent = quiz.opts[0] || ''; b.classList.remove('hidden'); };
  } else {
    live.innerHTML = `<div class="ql-q">${esc(quiz.q)}</div>` + quiz.opts.map((o, i) => `<button class="quiz-opt-btn" data-i="${i}">${esc(o)}</button>`).join('');
    live.querySelectorAll('.quiz-opt-btn').forEach((b) => b.onclick = () => answerQuiz(Number(b.dataset.i)));
  }
}
function answerQuiz(i) {
  const q = RS.curQuiz; if (!q || q.answered) return; q.answered = true;
  const correct = i === q.correct;
  $('quiz-live').querySelectorAll('.quiz-opt-btn').forEach((b, idx) => { if (idx === q.correct) b.classList.add('correct'); else if (idx === i) b.classList.add('wrong'); });
  room.broadcast('answer', { correct, name: S.me.display_name });
  if (correct) bumpScore(S.me.display_name);
}
function recordAnswer(data) { if (data.correct) bumpScore(data.name); }
function bumpScore(name) { RS.quizScores = RS.quizScores || {}; RS.quizScores[name] = (RS.quizScores[name] || 0) + 1; renderQuizBoard(); }
function renderQuizBoard() {
  const rows = Object.entries(RS.quizScores || {}).sort((a, b) => b[1] - a[1]);
  $('quiz-board').innerHTML = rows.length ? ('<h4 class="sheet-title">🏆 Σκορ</h4>' + rows.map(([n, p]) => `<div class="qb-row"><span>${esc(n)}</span><span class="qb-pts">${p}</span></div>`).join('')) : '';
}
function addQuizOpt() { if (quizOptCount < 5) { quizOptCount++; renderQuizOpts(); } }
function newQuiz() { $('quiz-make').classList.remove('hidden'); $('quiz-live').classList.add('hidden'); }

// ---- Χρονόμετρο μελέτης (Pomodoro) + XP ----
function toggleTimer() { $('study-timer').classList.toggle('hidden'); }
function startTimer(kind) {
  const mins = kind === 'break' ? 5 : 25;
  const data = { endsAt: Date.now() + mins * 60000, kind, running: true, mins };
  room.broadcast('timer', data); applyTimer(data);
}
function stopTimer() { const d = { running: false }; room.broadcast('timer', d); applyTimer(d); }
function applyTimer(data) {
  clearInterval(RS.timerInt);
  $('study-timer').classList.remove('hidden');
  if (!data.running) { $('timer-display').textContent = '—'; $('timer-label').textContent = 'Σταμάτησε'; RS.timer = null; return; }
  RS.timer = { ...data };
  $('timer-label').textContent = data.kind === 'break' ? 'Διάλειμμα' : 'Εστίαση';
  tickTimer(); RS.timerInt = setInterval(tickTimer, 1000);
}
function tickTimer() {
  if (!RS.timer) return;
  const left = Math.max(0, RS.timer.endsAt - Date.now());
  const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
  $('timer-display').textContent = `${m}:${String(s).padStart(2, '0')}`;
  if (left <= 0) {
    clearInterval(RS.timerInt); const wasFocus = RS.timer.kind !== 'break'; const mins = RS.timer.mins || 25; RS.timer = null;
    if (wasFocus) {
      const r = gamify.finishFocus(mins); updateXpBadge();
      toast(`✅ Ολοκληρώθηκε! +${r.xpGained} XP`);
      r.newAchievements.forEach((a, i) => setTimeout(() => toast('🏅 Ξεκλείδωσες: ' + a), 1200 + i * 900));
      playPing();
    } else { toast('☕ Τέλος διαλείμματος'); }
  }
}
function updateXpBadge() {
  const st = gamify.stats();
  $('xp-badge').textContent = `⭐ Lvl ${st.level} · ${st.xp}XP${st.streak > 1 ? ` · 🔥${st.streak}` : ''}`;
}

// ---- Σύνοψη συνεδρίας ----
async function openRecap() {
  const conv = S.activeConv; if (!conv) return;
  const dur = Math.max(1, Math.round((Date.now() - RS.startedAt) / 60000));
  let msgs = []; try { msgs = await chat.listMessages(conv.id, 200); } catch {}
  const texts = msgs.filter((m) => m.type === 'text');
  const open = texts.filter((m) => /[;?]\s*$/.test((m.content || '').trim()));
  const parts = room.channel ? Object.keys(room.channel.presenceState()).length : 1;
  const st = gamify.stats();
  let t = `🧠 ΣΥΝΟΨΗ ΣΥΝΕΔΡΙΑΣ — ${conv.title}\n`;
  t += `📅 ${new Date().toLocaleString('el-GR')}\n`;
  t += `⏱️ Διάρκεια ~${dur}′  ·  👥 ${parts} άτομα\n`;
  if (RS.url) t += `📖 Υλικό: ${RS.docName || 'έγγραφο'}${RS.kind === 'pdf' ? ` (έως σελ. ${RS.pageNum}/${RS.numPages})` : ''}\n`;
  t += `\n💬 Συζήτηση (${texts.length} μηνύματα):\n`;
  texts.slice(-25).forEach((m) => { t += `• ${m.profiles?.display_name || 'Μέλος'}: ${m.content}\n`; });
  if (open.length) { t += `\n❓ Τι έμεινε (ανοιχτά ερωτήματα):\n`; open.slice(-12).forEach((m) => t += `• ${m.content}\n`); }
  if (RS.quizScores && Object.keys(RS.quizScores).length) {
    t += `\n🏆 Κουίζ:\n`; Object.entries(RS.quizScores).sort((a, b) => b[1] - a[1]).forEach(([n, p]) => t += `• ${n}: ${p} σωστές\n`);
  }
  t += `\n🎓 Πρόοδός σου: Lvl ${st.level} · ${st.xp} XP · σερί ${st.streak} ημ.\n`;
  $('recap-body').textContent = t;
  $('recap-modal').classList.remove('hidden');
}

// ---- Ανάγνωση φωνής + λεξικό/μετάφραση ----
async function readAloud() {
  try {
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); return toast('⏹ Διακοπή'); }
    let text = '';
    if (RS.kind === 'pdf' && RS.pdfDoc) {
      const page = await RS.pdfDoc.getPage(RS.pageNum);
      const tc = await page.getTextContent(); text = tc.items.map((i) => i.str).join(' ');
    } else { text = $('doc-html').innerText || ''; }
    if (!text.trim()) return toast('Δεν βρέθηκε κείμενο');
    const u = new SpeechSynthesisUtterance(text.slice(0, 4000)); u.lang = 'el-GR'; u.rate = 0.95;
    speechSynthesis.cancel(); speechSynthesis.speak(u); toast('🔊 Ανάγνωση…');
  } catch { toast('Η ανάγνωση δεν υποστηρίζεται'); }
}
function onDocDblClick() {
  const w = (window.getSelection().toString().trim().split(/\s+/)[0] || '').replace(/[^\p{L}\p{N}'’-]/gu, '');
  if (w) showWordPopup(w);
}
function showWordPopup(word) {
  let pop = $('word-popup');
  if (!pop) { pop = document.createElement('div'); pop.id = 'word-popup'; pop.className = 'word-popup'; document.body.appendChild(pop); }
  pop.innerHTML = `<strong>${esc(word)}</strong>
    <button data-a="say">🔊</button>
    <button data-a="tr">🌐 Μετάφραση</button>
    <button data-a="dic">📖 Λεξικό</button>
    <button data-a="x">✕</button>`;
  pop.classList.remove('hidden');
  pop.querySelector('[data-a=say]').onclick = () => { const u = new SpeechSynthesisUtterance(word); u.lang = 'el-GR'; speechSynthesis.speak(u); };
  pop.querySelector('[data-a=tr]').onclick = () => window.open(`https://translate.google.com/?sl=auto&tl=el&text=${encodeURIComponent(word)}&op=translate`, '_blank');
  pop.querySelector('[data-a=dic]').onclick = () => window.open(`https://el.wiktionary.org/wiki/${encodeURIComponent(word)}`, '_blank');
  pop.querySelector('[data-a=x]').onclick = () => pop.classList.add('hidden');
}

function closeSidePanels() { $('room-qa').classList.add('hidden'); $('room-quiz').classList.add('hidden'); }

// ============================================================
//  ΣΥΝΑΝΤΗΣΕΙΣ (ημερολόγιο + υπενθυμίσεις)
// ============================================================
async function openMeetings() {
  $('sidebar-menu').classList.add('hidden');
  const sel = $('mt-conv');
  sel.innerHTML = S.conversations.map((c) => `<option value="${c.id}">${esc((c.type === 'group' ? '👥 ' : '') + c.title)}</option>`).join('') || '<option value="">(καμία συνομιλία)</option>';
  if (S.activeConv) sel.value = S.activeConv.id;
  const d = new Date(Date.now() + 3600e3); d.setSeconds(0, 0);
  $('mt-when').value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  $('mt-title').value = '';
  $('meetings-modal').classList.remove('hidden');
  await renderMeetings();
}
async function renderMeetings() {
  const box = $('mt-list'); box.innerHTML = '<div class="mt-empty">Φόρτωση…</div>';
  let list = [];
  try { list = await chat.listMeetings(); } catch (e) { box.innerHTML = `<div class="mt-empty">${esc(e.message)}</div>`; return; }
  if (!list.length) { box.innerHTML = '<div class="mt-empty">Καμία προγραμματισμένη συνάντηση.</div>'; return; }
  box.innerHTML = list.map((m) => {
    const d = new Date(m.starts_at);
    const when = d.toLocaleString('el-GR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const cname = m.conversations?.name || 'Συνομιλία';
    return `<div class="mt-item"><div class="mt-when">${esc(when)}</div><div class="mt-info"><div>${esc(m.title)}</div><small>${esc((m.conversations?.type === 'group' ? '👥 ' : '') + cname)}</small></div><button class="mt-del" data-id="${m.id}">🗑️</button></div>`;
  }).join('');
  box.querySelectorAll('.mt-del').forEach((b) => b.addEventListener('click', async () => { try { await chat.deleteMeeting(b.dataset.id); renderMeetings(); } catch (e) { toast(e.message); } }));
  scheduleReminders(list);
}
async function createMeetingUI() {
  const title = $('mt-title').value.trim(); const convId = $('mt-conv').value; const when = $('mt-when').value;
  if (!title || !convId || !when) return toast('Συμπλήρωσε τίτλο, συνομιλία και ώρα');
  try {
    await chat.createMeeting(convId, title, new Date(when).toISOString());
    const d = new Date(when).toLocaleString('el-GR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    try { await chat.sendMessage(convId, { content: `📅 Προγραμματίστηκε συνάντηση: «${title}» στις ${d}`, type: 'text' }); } catch {}
    $('mt-title').value = ''; toast('Προγραμματίστηκε!');
    await renderMeetings();
  } catch (e) { toast('Σφάλμα: ' + e.message); }
}
const _reminded = new Set(); let _reminderTimers = [];
function scheduleReminders(list) {
  _reminderTimers.forEach(clearTimeout); _reminderTimers = [];
  for (const m of list) {
    const t = new Date(m.starts_at).getTime() - Date.now();
    [t - 5 * 60000, t].forEach((delay) => {
      const key = m.id + '@' + delay;
      if (delay > 0 && delay < 24 * 3600e3 && !_reminded.has(key)) {
        const id = setTimeout(() => {
          _reminded.add(key);
          notify('📅 Συνάντηση: ' + m.title, new Date(m.starts_at).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }), m.conversation_id);
          playPing();
        }, delay);
        _reminderTimers.push(id);
      }
    });
  }
}

// ============================================================
//  ΓΟΝΙΚΟΣ ΕΛΕΓΧΟΣ
// ============================================================
let _pcUnlocked = false;
function openParental() { $('sidebar-menu').classList.add('hidden'); renderParental(); $('parental-modal').classList.remove('hidden'); }
function renderParental() {
  const p = parental.get(); const body = $('parental-body');
  if (p.enabled && p.hasPin && !_pcUnlocked) {
    body.innerHTML = `<p class="pc-note">Ο γονικός έλεγχος είναι ενεργός. Δώσε το PIN για αλλαγές.</p>
      <div class="pc-pin"><input id="pc-pin-in" type="password" inputmode="numeric" maxlength="8" placeholder="PIN"></div>
      <button class="btn-primary" id="pc-unlock">Ξεκλείδωμα</button>`;
    body.querySelector('#pc-unlock').onclick = () => { if (parental.checkPin(body.querySelector('#pc-pin-in').value)) { _pcUnlocked = true; renderParental(); } else toast('Λάθος PIN'); };
    return;
  }
  const r = p.rules;
  const st = { enabled: p.enabled, noCalls: r.noCalls, noRooms: r.noRooms, contactsOnly: r.contactsOnly };
  body.innerHTML = `
    <div class="pc-row"><span>Ενεργοποίηση<small>Εφαρμόζει τους περιορισμούς</small></span><div class="pc-switch ${st.enabled ? 'on' : ''}" data-k="enabled"></div></div>
    <div class="pc-row"><span>Χωρίς κλήσεις<small>Κρύβει φωνή/βίντεο</small></span><div class="pc-switch ${st.noCalls ? 'on' : ''}" data-k="noCalls"></div></div>
    <div class="pc-row"><span>Χωρίς δωμάτια<small>Κρύβει το δωμάτιο μελέτης</small></span><div class="pc-switch ${st.noRooms ? 'on' : ''}" data-k="noRooms"></div></div>
    <div class="pc-row"><span>Μόνο υπάρχουσες επαφές<small>Χωρίς νέες συνομιλίες</small></span><div class="pc-switch ${st.contactsOnly ? 'on' : ''}" data-k="contactsOnly"></div></div>
    <div class="pc-quiet"><span>Ήσυχες ώρες:</span><input type="time" id="pc-qf" value="${r.quietFrom || ''}"> έως <input type="time" id="pc-qt" value="${r.quietTo || ''}"></div>
    <div class="pc-pin"><input id="pc-pin-set" type="password" inputmode="numeric" maxlength="8" placeholder="Νέο PIN (προαιρετικό)"></div>
    <button class="btn-primary" id="pc-save">Αποθήκευση</button>
    <p class="pc-note">Βασικό τοπικό κλείδωμα (ανά συσκευή).</p>`;
  body.querySelectorAll('.pc-switch').forEach((sw) => sw.onclick = () => { const k = sw.dataset.k; st[k] = !st[k]; sw.classList.toggle('on', st[k]); });
  body.querySelector('#pc-save').onclick = () => {
    const pin = body.querySelector('#pc-pin-set').value.trim();
    parental.update({ enabled: st.enabled, pin: pin || undefined, rules: { noCalls: st.noCalls, noRooms: st.noRooms, contactsOnly: st.contactsOnly, quietFrom: body.querySelector('#pc-qf').value, quietTo: body.querySelector('#pc-qt').value } });
    applyParental(); $('parental-modal').classList.add('hidden'); toast('Αποθηκεύτηκε');
  };
}
function applyParental() {
  const p = parental.get(); const on = p.enabled;
  const hide = (id, cond) => { const el = $(id); if (el) el.style.display = (on && cond) ? 'none' : ''; };
  hide('btn-voice-call', p.rules.noCalls);
  hide('btn-video-call', p.rules.noCalls);
  hide('btn-room', p.rules.noRooms);
  hide('btn-new-chat', p.rules.contactsOnly);
  hide('btn-new-group', p.rules.contactsOnly);
}

// ============================================================
//  EMOJI PICKER (σαν Viber)
// ============================================================
const EMOJI_GROUPS = [
  { name: '😊 Πρόσωπα', items: ['😀','😃','😄','😁','😆','😅','😂','🤣','🥲','😊','😇','🙂','🙃','😉','😌','😍','🥰','😘','😗','😙','😚','😋','😛','😝','😜','🤪','🤨','🧐','🤓','😎','🥳','🤩','😏','😒','😞','😔','😟','😕','🙁','☹️','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🤭','🤫','🤥','😶','😐','😑','😬','🙄','😯','😦','😮','😲','🥱','😴','🤤','😪','😵','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕','🤑','🤠','😈','👻','💀','👽','🤖','🎃','😺','😸','😹','😻','😼','😽','🙀','😿','😾'] },
  { name: '👍 Χειρονομίες', items: ['👍','👎','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','✋','🤚','🖐️','🖖','👋','🤝','🙏','💪','🦾','👏','🙌','👐','🤲','🤛','🤜','✊','👊','💅','👂','👃','👀','👁️','👅','👄','🧠','🦷'] },
  { name: '❤️ Καρδιές', items: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','❤️‍🔥','💋','💌'] },
  { name: '✨ Σύμβολα', items: ['✨','⭐','🌟','💫','💥','🔥','🎉','🎊','🎈','🎁','💯','✅','❌','⚡','💡','🔔','🎵','🎶','💤','💦','💨','🕳️','💬','👑','🏆','🥇','🥈','🥉','🎯','🚀','⚽','🏀','🎮','🎲','🎸','🎤'] },
  { name: '🐶 Ζώα & φύση', items: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🦆','🦄','🐝','🦋','🐌','🐞','🐢','🐍','🐙','🐠','🐬','🐳','🌸','🌼','🌻','🌹','🌷','🌵','🌲','🍀','🌈','☀️','🌙','⭐','❄️','☔'] },
  { name: '🍕 Φαγητό', items: ['🍕','🍔','🍟','🌭','🍿','🥪','🌮','🌯','🥗','🍝','🍜','🍣','🍤','🍳','🥞','🧇','🥓','🍗','🍖','🥩','🍰','🎂','🧁','🍩','🍪','🍫','🍬','🍭','🍦','🍉','🍓','🍌','🍎','🍇','🍺','🍻','🥂','🍷','🍸','☕','🍵','🥤','🧊'] },
  { name: '✈️ Ταξίδι & γιορτές', items: ['✈️','🚗','🚕','🚌','🚑','🚒','🚓','🏍️','🚲','⛵','🚁','🏖️','🏔️','🏝️','🗺️','🧭','🎄','🎅','🤶','🎆','🎇','🧨','🎀','🎗️','🕯️','🎓','💍','👰','🤵'] },
];
let emojiBuilt = false;
function buildEmojiPanel() {
  const p = $('emoji-panel');
  p.innerHTML = EMOJI_GROUPS.map((g) =>
    `<div class="emoji-cat">${g.name}</div>` + g.items.map((e) => `<button type="button" tabindex="-1">${e}</button>`).join('')).join('');
  p.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => insertEmoji(b.textContent)));
  emojiBuilt = true;
}
function toggleEmoji() {
  const p = $('emoji-panel');
  if (p.classList.contains('hidden')) { if (!emojiBuilt) buildEmojiPanel(); p.classList.remove('hidden'); $('btn-emoji').textContent = '⌨️'; }
  else { p.classList.add('hidden'); $('btn-emoji').textContent = '😊'; }
}
function hideEmoji() { $('emoji-panel').classList.add('hidden'); $('btn-emoji').textContent = '😊'; }
function insertEmoji(em) {
  const inp = $('msg-input');
  const s = inp.selectionStart ?? inp.value.length;
  const e = inp.selectionEnd ?? inp.value.length;
  inp.value = inp.value.slice(0, s) + em + inp.value.slice(e);
  const pos = s + em.length;
  inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {}
  onTypingInput();
}

// ============================================================
//  SOS / ΕΚΤΑΚΤΗ ΑΝΑΓΚΗ
// ============================================================
function openSos() {
  renderSosActions();
  clearInterval(RS_SOS.countInt);
  $('sos-after').classList.add('hidden');
  $('sos-countdown').classList.add('hidden');
  $('sos-send').style.display = '';
  $('sos-status').textContent = 'Διάλεξε ποιον να καλέσεις — ή στείλε τη θέση σου.';
  $('sos-screen').classList.remove('hidden');
  // Δείξε αμέσως τον χάρτη με το στίγμα σου (best-effort)
  sos.location().then((loc) => { if (loc) showSosMap(loc); }).catch(() => {});
}
function closeSos() {
  stopSosWatch();
  $('sos-screen').classList.add('hidden');
}
function renderSosActions() {
  const box = $('sos-actions');
  const contacts = sos.contacts();
  let h = '';
  if (contacts.length) {
    h += '<div class="sos-sep">Οι επαφές σου</div>';
    for (const c of contacts) h += sosCall('👤 ' + c.name, c.phone, c.phone, false);
  }
  h += '<div class="sos-sep">Υπηρεσίες έκτακτης ανάγκης</div>';
  for (const e of EMERGENCY) h += sosCall(`${e.icon} ${e.name}`, e.num, e.num, true);
  box.innerHTML = h;
}
function sosCall(name, sub, phone, service) {
  const tel = String(phone).replace(/\s+/g, '');
  return `<a class="sos-call ${service ? 'service' : ''}" href="tel:${esc(tel)}"><span class="sc-ico">📞</span><span><span>${esc(name)}</span><span class="sc-sub">${esc(sub)}</span></span><span class="sc-phone">›</span></a>`;
}
const RS_SOS = { active: false, countInt: null };

// Κουμπί «Στείλε θέση» -> ξεκινά αντίστροφη μέτρηση (auto-αποστολή αν δεν ακυρωθεί)
function sendSos() {
  const secs = sos.countdown();
  if (secs <= 0) return doSendSos(false);
  startSosCountdown(secs);
}
function startSosCountdown(secs) {
  clearInterval(RS_SOS.countInt);
  let left = secs;
  $('sos-send').style.display = 'none';
  $('sos-after').classList.add('hidden');
  $('sos-countdown').classList.remove('hidden');
  $('sos-count-num').textContent = left;
  $('sos-status').textContent = '🔴 Ετοιμάζεται ειδοποίηση…';
  RS_SOS.countInt = setInterval(() => {
    left--; $('sos-count-num').textContent = Math.max(0, left);
    if (left <= 0) { clearInterval(RS_SOS.countInt); $('sos-countdown').classList.add('hidden'); $('sos-send').style.display = ''; doSendSos(false); }
  }, 1000);
}
function cancelSosCountdown() {
  clearInterval(RS_SOS.countInt);
  $('sos-countdown').classList.add('hidden');
  $('sos-send').style.display = '';
  $('sos-status').textContent = '✋ Ακυρώθηκε — δεν στάλθηκε τίποτα.';
}

// Η πραγματική αποστολή· silent=true για αθόρυβο SOS (χωρίς κόκκινη οθόνη)
async function doSendSos(silent) {
  const loc = await sos.location();
  const map = sos.mapsLink(loc);
  const name = S.me?.display_name || 'Κάποιος';
  const when = new Date().toLocaleString('el-GR');
  const text = `🆘 ΕΚΤΑΚΤΗ ΑΝΑΓΚΗ! Ο/Η ${name} χρειάζεται βοήθεια.${map ? `\n📍 Τοποθεσία: ${map}` : '\n(χωρίς τοποθεσία)'}\n🕐 ${when}`;
  const sent = [];
  const convId = sos.alertConv();
  if (convId) { try { await chat.sendMessage(convId, { content: text, type: 'text' }); sent.push('οικογένεια'); } catch {} }
  const wh = sos.webhook();
  if (wh) { const ok = await sos.postWebhook(wh, { type: 'sos', silent: !!silent, name, when, location: loc, maps: map }); if (ok) sent.push('site'); }
  RS_SOS.active = true;
  if (silent) { toast(sent.length ? '🤫 Αθόρυβο SOS στάλθηκε' : '🤫 Αθόρυβο SOS (ρύθμισε επαφές/site)'); return; }
  playPing();
  if (loc) showSosMap(loc);
  const smsHref = sos.smsLink(text);
  const smsBtn = $('sos-sms');
  if (smsHref) { smsBtn.href = smsHref; smsBtn.style.display = ''; } else { smsBtn.style.display = 'none'; }
  $('sos-after').classList.remove('hidden');
  $('sos-status').textContent = sent.length
    ? `✅ Στάλθηκε ειδοποίηση (${sent.join(', ')}). Κάλεσε/στείλε SMS ↓`
    : (map ? '📍 Πάρθηκε η θέση. Στείλε SMS ή κάλεσε ↓' : 'Κάλεσε κάποιον — ή ρύθμισε επαφές/site ↓');
}

// Αθόρυβο SOS (κρυφό — τριπλό πάτημα στο avatar)
let _tapTimes = [];
function silentSosTap() {
  const now = Date.now();
  _tapTimes = _tapTimes.filter((t) => now - t < 800); _tapTimes.push(now);
  if (_tapTimes.length >= 3) { _tapTimes = []; doSendSos(true); }
}

async function cancelSos() {
  cancelSosCountdown();
  const name = S.me?.display_name || 'Κάποιος';
  const when = new Date().toLocaleString('el-GR');
  const text = `✅ Ασφάλεια: Ο/Η ${name} είναι ΑΣΦΑΛΗΣ τώρα. Ακύρωση του συναγερμού.\n🕐 ${when}`;
  const convId = sos.alertConv();
  if (convId) { try { await chat.sendMessage(convId, { content: text, type: 'text' }); } catch {} }
  const wh = sos.webhook();
  if (wh) { try { await sos.postWebhook(wh, { type: 'safe', name, when }); } catch {} }
  RS_SOS.active = false;
  stopSosWatch();
  $('sos-after').classList.add('hidden');
  $('sos-status').textContent = '✅ Δηλώθηκες ασφαλής — ο συναγερμός ακυρώθηκε.';
  toast('Δηλώθηκες ασφαλής');
}
function openSosSetup() {
  // Κλείδωμα πίσω από το PIN γονικού ελέγχου (αν είναι ενεργό)
  const p = parental.get();
  if (p.enabled && p.hasPin && !_pcUnlocked) {
    const pin = prompt('🔒 Δώσε το PIN γονικού ελέγχου για να αλλάξεις τις ρυθμίσεις SOS:');
    if (pin === null) return;
    if (!parental.checkPin(pin)) { toast('Λάθος PIN'); return; }
    _pcUnlocked = true;
  }
  const sel = $('sos-conv');
  sel.innerHTML = '<option value="">(διάλεξε)</option>' + (S.conversations || []).map((c) => `<option value="${c.id}">${esc((c.type === 'group' ? '👥 ' : '') + c.title)}</option>`).join('');
  sel.value = sos.alertConv();
  $('sos-webhook').value = sos.webhook();
  $('sos-count-secs').value = sos.countdown();
  $('sos-contacts').innerHTML = '';
  const cs = sos.contacts(); if (cs.length) cs.forEach((c) => addSosContactRow(c)); else addSosContactRow();
  $('sos-setup').classList.remove('hidden');
}
function addSosContactRow(c = {}) {
  const row = document.createElement('div'); row.className = 'sos-contact-row';
  row.innerHTML = `<input class="sc-name" placeholder="Όνομα (π.χ. Μαμά)" value="${esc(c.name || '')}"><input class="sc-phone" placeholder="Τηλέφωνο" inputmode="tel" value="${esc(c.phone || '')}"><button class="sc-del" type="button">🗑️</button>`;
  row.querySelector('.sc-del').onclick = () => row.remove();
  $('sos-contacts').appendChild(row);
}
function saveSos() {
  const contacts = [...document.querySelectorAll('#sos-contacts .sos-contact-row')]
    .map((r) => ({ name: r.querySelector('.sc-name').value.trim(), phone: r.querySelector('.sc-phone').value.trim() }))
    .filter((c) => c.name && c.phone);
  sos.set({ contacts, alertConv: $('sos-conv').value, webhook: $('sos-webhook').value.trim(), countdown: Number($('sos-count-secs').value) });
  $('sos-setup').classList.add('hidden');
  toast('Αποθηκεύτηκε');
}

// ============================================================
//  PUSH / ΠΡΟΣΚΛΗΣΗ / ONBOARDING
// ============================================================
async function enablePush() {
  $('sidebar-menu').classList.add('hidden');
  if (!push.supported()) return toast('Το push δεν είναι ρυθμισμένο ακόμη (δες SETUP.md → Push)');
  const r = await push.enable();
  toast(r.ok ? '🔔 Ειδοποιήσεις push ενεργές' : (r.reason === 'denied' ? 'Απορρίφθηκε η άδεια' : 'Μη διαθέσιμο'));
}

let inviteLink = '';
async function openInvite() {
  $('sidebar-menu').classList.add('hidden');
  inviteLink = `${location.origin}${location.pathname}?add=${S.me.id}`;
  $('invite-link').textContent = inviteLink;
  $('invite-modal').classList.remove('hidden');
  try {
    await loadScript('https://cdn.jsdelivr.net/npm/qrcode@1.5.3/build/qrcode.min.js');
    window.QRCode.toCanvas($('invite-qr'), inviteLink, { width: 200, margin: 1 });
  } catch {}
}
function handleShortcutParam() {
  let s = null;
  try { s = new URL(location.href).searchParams.get('shortcut'); } catch {}
  if (s === 'new') openPeople('chat');
  else if (s === 'sos') openSos();
  if (s) { try { history.replaceState({}, '', location.pathname); } catch {} }
}
async function handleInviteParam() {
  let id = null;
  try { id = new URL(location.href).searchParams.get('add'); } catch {}
  if (!id || id === S.me.id) return;
  try { const p = await chat.getProfile(id); if (p) openContactProfile(p); } catch {}
  try { history.replaceState({}, '', location.pathname); } catch {}
}

const OB_SLIDES = [
  { logo: true, h: 'Καλώς ήρθες στο Yoli', p: 'Δωρεάν μηνύματα, κλήσεις και μελέτη μαζί — για όλους. Χωρίς διαφημίσεις, χωρίς παρακολούθηση.' },
  { emoji: '📚', h: 'Μελετήστε μαζί', p: 'Ανοίξτε το ίδιο βιβλίο, μιλήστε με βίντεο, γράψτε στον κοινό πίνακα και κάντε κουίζ — όλα ζωντανά.' },
  { emoji: '🆘', h: 'Ασφάλεια για τα παιδιά', p: 'Κουμπί SOS με ζωντανή θέση, γονικός έλεγχος και ειδοποιήσεις — για ήσυχο μυαλό.' },
  { emoji: '🔒', h: 'Τα δεδομένα είναι δικά σου', p: 'Επιβεβαιώσεις ανάγνωσης, «τελευταία φορά online» και ιδιωτικότητα που ελέγχεις εσύ.' },
];
let obIndex = 0;
function maybeOnboard() {
  let seen = false; try { seen = localStorage.getItem('yoli-onboarded') === '1'; } catch {}
  if (seen) return;
  obIndex = 0; obRender(); $('onboard').classList.remove('hidden');
}
function obRender() {
  const s = OB_SLIDES[obIndex];
  $('ob-body').innerHTML = `${s.logo ? '<img class="ob-logo" src="icons/icon-192.png" alt="">' : `<div class="ob-emoji">${s.emoji}</div>`}<h2>${esc(s.h)}</h2><p>${esc(s.p)}</p>`;
  $('ob-dots').innerHTML = OB_SLIDES.map((_, i) => `<i class="${i === obIndex ? 'on' : ''}"></i>`).join('');
  $('ob-next').textContent = obIndex === OB_SLIDES.length - 1 ? 'Ξεκίνα 🚀' : 'Επόμενο';
}
function obNext() { if (obIndex < OB_SLIDES.length - 1) { obIndex++; obRender(); } else obFinish(); }
function obFinish() { try { localStorage.setItem('yoli-onboarded', '1'); } catch {} $('onboard').classList.add('hidden'); }

// ---- Χάρτης SOS (ζωντανό στίγμα) ----
const _cssCache = {};
function loadCss(href) {
  return _cssCache[href] ??= new Promise((res) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = res; l.onerror = res;
    document.head.appendChild(l);
  });
}
async function showSosMap(loc) {
  if (!loc) return;
  $('sos-map').classList.remove('hidden');
  const om = $('sos-openmap'); if (om) { om.href = sos.mapsLink(loc); om.classList.remove('hidden'); }
  try {
    await loadCss('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css');
    await loadScript('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js');
    const L = window.L;
    if (!RS_SOS.map) {
      RS_SOS.map = L.map($('sos-map')).setView([loc.lat, loc.lng], 16);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(RS_SOS.map);
      RS_SOS.marker = L.marker([loc.lat, loc.lng]).addTo(RS_SOS.map);
    } else {
      RS_SOS.map.setView([loc.lat, loc.lng], 16); RS_SOS.marker.setLatLng([loc.lat, loc.lng]);
    }
    RS_SOS.marker.bindPopup('📍 Εδώ είμαι').openPopup();
    setTimeout(() => RS_SOS.map.invalidateSize(), 200);
    startSosWatch();
  } catch {}
}
function startSosWatch() {
  if (RS_SOS.watchId != null || !navigator.geolocation) return;
  RS_SOS.watchId = navigator.geolocation.watchPosition((p) => {
    const loc = { lat: p.coords.latitude, lng: p.coords.longitude };
    if (RS_SOS.marker) { RS_SOS.marker.setLatLng([loc.lat, loc.lng]); RS_SOS.map.setView([loc.lat, loc.lng]); }
    const om = $('sos-openmap'); if (om) om.href = sos.mapsLink(loc);
  }, null, { enableHighAccuracy: true, maximumAge: 10000 });
}
function stopSosWatch() { if (RS_SOS.watchId != null) { navigator.geolocation.clearWatch(RS_SOS.watchId); RS_SOS.watchId = null; } }

// ============================================================
//  ΓΕΙΤΟΝΙΑ / ΠΛΑΤΕΙΑ
// ============================================================
const HOOD = { tab: 'feed', filter: null, posts: [], sub: null, map: null, markers: [], kind: 'help', geo: null };

function openHood() {
  $('sidebar-menu').classList.add('hidden');
  if (!IS_CONFIGURED) return toast('Χρειάζεται σύνδεση στο διαδίκτυο');
  $('hood-screen').classList.remove('hidden');
  renderHoodFilters();
  switchHoodTab('feed');
  loadHood();
  if (!HOOD.sub) HOOD.sub = hood.subscribe(() => loadHood());
}
function closeHood() {
  $('hood-screen').classList.add('hidden');
}
function switchHoodTab(tab) {
  HOOD.tab = tab;
  document.querySelectorAll('#hood-tabs .hood-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  const showMap = tab === 'map';
  $('hood-map').classList.toggle('hidden', !showMap);
  $('hood-feed').classList.toggle('hidden', showMap);
  $('hood-filters').classList.toggle('hidden', tab !== 'feed');
  if (showMap) renderHoodMap();
  else renderHoodFeed();
}
function renderHoodFilters() {
  const box = $('hood-filters');
  const chips = [{ id: null, label: 'Όλα', icon: '🏘️' }, ...HOOD_KINDS];
  box.innerHTML = chips.map((k) =>
    `<button class="hood-chip ${HOOD.filter === k.id ? 'active' : ''}" data-k="${k.id ?? ''}">${k.icon} ${esc(k.label)}</button>`).join('');
  box.querySelectorAll('.hood-chip').forEach((el) => el.addEventListener('click', () => {
    HOOD.filter = el.dataset.k || null;
    renderHoodFilters();
    renderHoodFeed();
  }));
}
async function loadHood() {
  try { HOOD.posts = await hood.list(); } catch (e) { toast('Σφάλμα: ' + e.message); return; }
  if (HOOD.tab === 'map') renderHoodMap(); else renderHoodFeed();
}
function hoodVisible() {
  let list = HOOD.posts;
  if (HOOD.tab === 'events') list = list.filter((p) => p.kind === 'event');
  else if (HOOD.filter) list = list.filter((p) => p.kind === HOOD.filter);
  if (HOOD.tab === 'events') list = [...list].sort((a, b) => new Date(a.event_at || a.created_at) - new Date(b.event_at || b.created_at));
  return list;
}
function hoodWhen(p) {
  if (p.kind === 'event' && p.event_at) {
    return '🗓️ ' + new Date(p.event_at).toLocaleString('el-GR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  return fmtDay(p.created_at) + ' · ' + fmtTime(p.created_at);
}
function renderHoodFeed() {
  const box = $('hood-feed');
  const list = hoodVisible();
  if (!list.length) {
    box.innerHTML = `<div class="hood-empty"><div class="hood-empty-ic">${HOOD.tab === 'events' ? '🎉' : '🏘️'}</div>
      <p>${HOOD.tab === 'events' ? 'Καμία εκδήλωση ακόμη.' : 'Καμία αγγελία ακόμη.'}</p>
      <p class="hood-empty-sub">Πάτα το ＋ για να γράψεις την πρώτη!</p></div>`;
    return;
  }
  box.innerHTML = list.map((p) => {
    const k = kindOf(p.kind);
    const author = p.profiles?.display_name || 'Γείτονας';
    const av = p.profiles?.avatar_url;
    const mine = S.me && p.author_id === S.me.id;
    return `<article class="hood-card" style="--k:${k.color}">
      <div class="hood-card-top">
        <span class="hood-kind-badge" style="background:${k.color}22;color:${k.color}">${k.icon} ${esc(k.label)}</span>
        <span class="hood-when">${esc(hoodWhen(p))}</span>
      </div>
      <h4 class="hood-card-title">${esc(p.title)}</h4>
      ${p.body ? `<p class="hood-card-body">${linkify(esc(p.body))}</p>` : ''}
      ${p.area ? `<div class="hood-area">📍 ${esc(p.area)}</div>` : ''}
      <div class="hood-card-foot">
        <span class="hood-author"><span class="avatar sm">${avatarInner(av, author)}</span>${esc(author)}</span>
        ${mine ? `<button class="hood-del" data-id="${p.id}" title="Διαγραφή">🗑️</button>` : ''}
      </div>
    </article>`;
  }).join('');
  box.querySelectorAll('.hood-del').forEach((el) => el.addEventListener('click', async () => {
    if (!confirm('Διαγραφή αυτής της αγγελίας;')) return;
    try { await hood.remove(el.dataset.id); toast('Διαγράφηκε'); loadHood(); } catch (e) { toast('Σφάλμα: ' + e.message); }
  }));
}
async function renderHoodMap() {
  const el = $('hood-map');
  const withLoc = HOOD.posts.filter((p) => p.lat != null && p.lng != null && (HOOD.filter ? p.kind === HOOD.filter : true));
  try {
    await loadCss('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css');
    await loadScript('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js');
    const L = window.L;
    if (!HOOD.map) {
      HOOD.map = L.map(el).setView([37.9838, 23.7275], 13); // default Αθήνα
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(HOOD.map);
    }
    HOOD.markers.forEach((m) => HOOD.map.removeLayer(m));
    HOOD.markers = [];
    const pts = [];
    withLoc.forEach((p) => {
      const k = kindOf(p.kind);
      const m = L.marker([p.lat, p.lng]).addTo(HOOD.map);
      m.bindPopup(`<b>${k.icon} ${esc(p.title)}</b><br>${esc(p.area || '')}`);
      HOOD.markers.push(m); pts.push([p.lat, p.lng]);
    });
    if (pts.length) HOOD.map.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
    setTimeout(() => HOOD.map.invalidateSize(), 150);
  } catch { toast('Ο χάρτης δεν φόρτωσε'); }
  if (!withLoc.length) toast('Καμία αγγελία με θέση — πρόσθεσε θέση όταν γράφεις');
}

function openHoodCompose() {
  HOOD.kind = HOOD.tab === 'events' ? 'event' : 'help';
  HOOD.geo = null;
  $('hc-title').value = ''; $('hc-body').value = ''; $('hc-area').value = '';
  if ($('hc-when')) $('hc-when').value = '';
  if ($('hc-geo')) $('hc-geo').checked = false;
  renderHoodKinds();
  $('hood-compose').classList.remove('hidden');
}
function renderHoodKinds() {
  const box = $('hood-kinds');
  box.innerHTML = HOOD_KINDS.map((k) =>
    `<button type="button" class="hood-kind ${HOOD.kind === k.id ? 'active' : ''}" data-k="${k.id}" style="--k:${k.color}">${k.icon} ${esc(k.label)}</button>`).join('');
  box.querySelectorAll('.hood-kind').forEach((el) => el.addEventListener('click', () => {
    HOOD.kind = el.dataset.k;
    renderHoodKinds();
  }));
  document.querySelector('.hc-when').classList.toggle('hidden', HOOD.kind !== 'event');
}
async function saveHoodPost() {
  const title = $('hc-title').value.trim();
  if (!title) return toast('Δώσε τίτλο');
  let lat = null, lng = null;
  if ($('hc-geo') && $('hc-geo').checked) {
    toast('Λήψη θέσης…');
    try {
      const loc = await sos.location();
      if (loc) { lat = loc.lat; lng = loc.lng; }
    } catch {}
  }
  let event_at = null;
  if (HOOD.kind === 'event' && $('hc-when').value) event_at = new Date($('hc-when').value).toISOString();
  try {
    await hood.create({ kind: HOOD.kind, title, body: $('hc-body').value, area: $('hc-area').value, lat, lng, event_at });
    $('hood-compose').classList.add('hidden');
    toast('🏘️ Δημοσιεύτηκε στη Γειτονιά');
    if (HOOD.kind === 'event') switchHoodTab('events');
    loadHood();
  } catch (e) { toast('Σφάλμα: ' + e.message); }
}

// go!
boot();
