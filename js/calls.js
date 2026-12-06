// Κλήσεις φωνής/βίντεο 1-προς-1 (WebRTC).
// Signaling: προσωπικό κανάλι Supabase για το "χτύπημα" + κοινό κανάλι ανά κλήση για offer/answer/ICE.
import { supabase } from './supabaseClient.js';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  // Για αξιόπιστες κλήσεις πίσω από αυστηρά NAT χρειάζεται TURN server (δες SETUP.md).
];

export const calls = {
  myId: null,
  handlers: {},
  personalChannel: null,
  room: null,
  pc: null,
  localStream: null,
  remoteStream: null,
  current: null,           // { convId, peerId, peerName, video, role }

  /** Αρχικοποίηση: ακούει για εισερχόμενες κλήσεις στο προσωπικό κανάλι. */
  init(myId, handlers) {
    this.myId = myId;
    this.handlers = handlers || {};
    this.personalChannel = supabase
      .channel(`ring:${myId}`)
      .on('broadcast', { event: 'ring' }, ({ payload }) => {
        if (this.current) return; // ήδη σε κλήση
        this.current = { convId: payload.convId, peerId: payload.from, peerName: payload.fromName, video: payload.video, role: 'callee' };
        this.handlers.onIncoming?.(this.current);
      })
      .subscribe();
  },

  /** Ξεκίνα κλήση προς άλλον χρήστη */
  async startCall({ convId, peerId, peerName, video }) {
    this.current = { convId, peerId, peerName, video, role: 'caller' };
    await this._getMedia(video);
    this._joinRoom(convId);
    // Χτύπα το κινητό του άλλου
    const ring = supabase.channel(`ring:${peerId}`);
    ring.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        ring.send({ type: 'broadcast', event: 'ring', payload: { convId, from: this.myId, fromName: this.handlers.myName?.() || 'Κλήση', video } });
        setTimeout(() => supabase.removeChannel(ring), 1500);
      }
    });
    this.handlers.onOutgoing?.(this.current);
  },

  /** Αποδοχή εισερχόμενης */
  async accept() {
    if (!this.current) return;
    await this._getMedia(this.current.video);
    this._joinRoom(this.current.convId);
  },

  /** Απόρριψη / τερματισμός */
  hangup(silent = false) {
    if (!silent && this.room) {
      this.room.send({ type: 'broadcast', event: 'hangup', payload: { from: this.myId } });
    }
    if (this.pc) { try { this.pc.close(); } catch {} this.pc = null; }
    if (this.localStream) { this.localStream.getTracks().forEach((t) => t.stop()); this.localStream = null; }
    if (this.room) { supabase.removeChannel(this.room); this.room = null; }
    this.remoteStream = null;
    const ended = this.current;
    this.current = null;
    this.handlers.onEnded?.(ended);
  },

  toggleMute() {
    const track = this.localStream?.getAudioTracks()[0];
    if (track) { track.enabled = !track.enabled; return !track.enabled; }
    return false;
  },

  toggleVideo() {
    const track = this.localStream?.getVideoTracks()[0];
    if (track) { track.enabled = !track.enabled; return !track.enabled; }
    return false;
  },

  // ---------- εσωτερικά ----------
  async _getMedia(video) {
    this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: !!video });
    this.handlers.onLocalStream?.(this.localStream);
  },

  _createPc() {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.localStream.getTracks().forEach((t) => pc.addTrack(t, this.localStream));
    pc.ontrack = (e) => {
      this.remoteStream = e.streams[0];
      this.handlers.onRemoteStream?.(this.remoteStream);
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) this.room?.send({ type: 'broadcast', event: 'ice', payload: { from: this.myId, candidate: e.candidate } });
    };
    pc.onconnectionstatechange = () => {
      if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) this.hangup(true);
      if (pc.connectionState === 'connected') this.handlers.onConnected?.();
    };
    return pc;
  },

  _joinRoom(convId) {
    this.pc = this._createPc();
    this.room = supabase
      .channel(`call:${convId}`)
      .on('broadcast', { event: 'join' }, async () => {
        // Ο καλών φτιάχνει offer μόλις μπει ο δέκτης
        if (this.current?.role !== 'caller') return;
        const offer = await this.pc.createOffer();
        await this.pc.setLocalDescription(offer);
        this.room.send({ type: 'broadcast', event: 'offer', payload: { from: this.myId, sdp: offer } });
      })
      .on('broadcast', { event: 'offer', }, async ({ payload }) => {
        if (payload.from === this.myId) return;
        await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.room.send({ type: 'broadcast', event: 'answer', payload: { from: this.myId, sdp: answer } });
      })
      .on('broadcast', { event: 'answer' }, async ({ payload }) => {
        if (payload.from === this.myId) return;
        if (!this.pc.currentRemoteDescription) await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      })
      .on('broadcast', { event: 'ice' }, async ({ payload }) => {
        if (payload.from === this.myId) return;
        try { await this.pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); } catch {}
      })
      .on('broadcast', { event: 'hangup' }, ({ payload }) => {
        if (payload.from !== this.myId) this.hangup(true);
      })
      .subscribe((status) => {
        // Ο δέκτης ανακοινώνει ότι μπήκε -> ο καλών στέλνει offer
        if (status === 'SUBSCRIBED' && this.current?.role === 'callee') {
          this.room.send({ type: 'broadcast', event: 'join', payload: { from: this.myId } });
        }
      });
  },
};
