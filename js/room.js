// «Δωμάτιο μελέτης/συνάντησης» — πολλαπλά άτομα (mesh WebRTC) + κοινό έγγραφο συγχρονισμένο.
// Signaling & presence & doc-sync μέσω ενός Supabase Realtime channel ανά συνομιλία.
import { supabase } from './supabaseClient.js';

const ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const room = {
  convId: null, myId: null, myName: '',
  channel: null, localStream: null, video: false,
  peers: {},                 // peerId -> { pc, stream }
  doc: null,                 // { url, name, page } κοινό έγγραφο
  following: true,           // ακολουθώ τον παρουσιαστή;
  isPresenter: false,
  h: {},                     // handlers

  async open(convId, { myId, myName, video, handlers }) {
    this.convId = convId; this.myId = myId; this.myName = myName; this.video = !!video;
    this.peers = {}; this.doc = null; this.following = true; this.isPresenter = false;
    this.h = handlers || {};

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: this.video });
    } catch { this.localStream = null; }
    this.h.onLocalStream?.(this.localStream);

    this.channel = supabase.channel(`room:${convId}`, { config: { presence: { key: myId } } });
    this.channel
      .on('presence', { event: 'sync' }, () => this._onSync())
      .on('broadcast', { event: 'signal' }, ({ payload }) => this._onSignal(payload))
      .on('broadcast', { event: 'page' }, ({ payload }) => this._onPage(payload))
      .on('broadcast', { event: 'app' }, ({ payload }) => this.h.onApp?.(payload.kind, payload.data, payload.from))
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') { await this.channel.track(this._presence()); this.h.onJoined?.(); }
      });
  },

  // Γενικό ζωντανό γεγονός (δείκτης, μαρκαδόρος, πίνακας, κουίζ, χρονόμετρο, reactions…)
  broadcast(kind, data) {
    this.channel?.send({ type: 'broadcast', event: 'app', payload: { kind, data, from: this.myId } });
  },

  _presence() {
    return { id: this.myId, name: this.myName, video: this.video, doc: this.isPresenter ? this.doc : null };
  },

  _onSync() {
    const state = this.channel.presenceState();
    const list = []; let sharedDoc = null;
    for (const key in state) {
      const meta = state[key][0] || {};
      list.push({ id: key, name: meta.name || 'Μέλος', video: !!meta.video });
      if (meta.doc) sharedDoc = meta.doc;
    }
    this.h.onParticipants?.(list);

    // mesh: σύνδεση με όλους (ντετερμινιστικός εκκινητής -> αποφυγή διπλής προσφοράς)
    for (const p of list) {
      if (p.id === this.myId) continue;
      if (!this.peers[p.id] && this.myId < p.id) this._createOffer(p.id);
    }
    for (const pid in this.peers) {
      if (!list.find((p) => p.id === pid)) this._removePeer(pid);
    }

    // υιοθέτηση κοινού εγγράφου (για όσους μπαίνουν αργότερα)
    if (sharedDoc && !this.isPresenter) {
      this.doc = sharedDoc;
      this.h.onDoc?.({ ...sharedDoc, following: this.following, presenter: false });
    }
  },

  _pc(peerId) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    if (this.localStream) this.localStream.getTracks().forEach((t) => pc.addTrack(t, this.localStream));
    pc.onicecandidate = (e) => { if (e.candidate) this._send(peerId, { kind: 'ice', candidate: e.candidate }); };
    pc.ontrack = (e) => { if (this.peers[peerId]) this.peers[peerId].stream = e.streams[0]; this.h.onPeerStream?.(peerId, e.streams[0]); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this._removePeer(peerId); };
    this.peers[peerId] = { pc, stream: null };
    return pc;
  },

  async _createOffer(peerId) {
    const pc = this._pc(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this._send(peerId, { kind: 'offer', sdp: offer });
  },

  async _onSignal(p) {
    if (p.to !== this.myId) return;
    const from = p.from;
    if (p.kind === 'offer') {
      const pc = this.peers[from]?.pc || this._pc(from);
      await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      this._send(from, { kind: 'answer', sdp: ans });
    } else if (p.kind === 'answer') {
      const pc = this.peers[from]?.pc;
      if (pc && !pc.currentRemoteDescription) await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
    } else if (p.kind === 'ice') {
      const pc = this.peers[from]?.pc;
      if (pc) try { await pc.addIceCandidate(new RTCIceCandidate(p.candidate)); } catch {}
    }
  },

  _send(to, data) {
    this.channel?.send({ type: 'broadcast', event: 'signal', payload: { ...data, from: this.myId, to } });
  },

  _removePeer(pid) {
    const p = this.peers[pid];
    if (p) { try { p.pc.close(); } catch {} delete this.peers[pid]; this.h.onPeerLeave?.(pid); }
  },

  // ---------- κοινό έγγραφο (κάθε τύπου) ----------
  async openDoc({ url, name, kind }) {
    this.isPresenter = true; this.following = false;
    this.doc = { url, name, kind, page: kind === 'pdf' ? 1 : 0 };
    await this.channel.track(this._presence());
    this.channel.send({ type: 'broadcast', event: 'page', payload: { ...this.doc, from: this.myId } });
    this.h.onDoc?.({ ...this.doc, following: false, presenter: true });
  },

  // page = αριθμός σελίδας (PDF) ή κλάσμα κύλισης 0..1 (άλλα)
  setPage(page) {
    if (!this.doc) return;
    this.doc = { ...this.doc, page };
    if (this.isPresenter) {
      this.channel.track(this._presence());
      this.channel.send({ type: 'broadcast', event: 'page', payload: { ...this.doc, from: this.myId } });
    }
    this.h.onDoc?.({ ...this.doc, following: this.following, presenter: this.isPresenter });
  },

  _onPage(p) {
    if (p.from === this.myId) return;
    this.doc = { url: p.url, name: p.name, kind: p.kind, page: p.page };
    this.h.onDoc?.({ ...this.doc, following: this.following, presenter: false });
  },

  setFollowing(f) {
    this.following = f;
    if (f && this.doc) this.h.onDoc?.({ ...this.doc, following: true, presenter: this.isPresenter });
  },

  toggleMic() { const t = this.localStream?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; return !t.enabled; } return false; },
  toggleCam() { const t = this.localStream?.getVideoTracks()[0]; if (t) { t.enabled = !t.enabled; return !t.enabled; } return false; },

  leave() {
    for (const pid in this.peers) this._removePeer(pid);
    if (this.localStream) this.localStream.getTracks().forEach((t) => t.stop());
    if (this.channel) { try { this.channel.untrack(); } catch {} supabase.removeChannel(this.channel); }
    this.channel = null; this.localStream = null; this.doc = null;
    this.h.onLeft?.();
  },
};
