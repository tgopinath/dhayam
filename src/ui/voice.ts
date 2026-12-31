/**
 * Voice chat: a WebRTC audio mesh between the people in a room (up to 6), signalled through the
 * game server. Audio flows peer-to-peer; the server only relays offers/answers/ICE candidates.
 */
import { net } from './net';

type Peer = {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  /** ICE candidates that arrived before the offer/answer they belong to */
  ice: RTCIceCandidateInit[];
  /** signals are handled one at a time, in arrival order */
  queue: Promise<void>;
};

class Voice {
  active = false;
  muted = false;
  error: string | null = null;
  peers = new Map<string, Peer>();
  levels = new Map<string, number>(); // userId → 0..1 speaking level (self included)
  private stream: MediaStream | null = null;
  private ice: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  private listeners = new Set<() => void>();
  private off: (() => void) | null = null;
  private meter: ReturnType<typeof setInterval> | null = null;
  private analysers = new Map<string, AnalyserNode>();
  private actx: AudioContext | null = null;

  onChange(l: () => void) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }
  private emit() {
    for (const l of this.listeners) l();
  }

  async join() {
    if (this.active) return;
    this.error = null;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      this.error = 'Microphone access was blocked. Allow it in your browser or phone settings.';
      this.emit();
      return;
    }
    try {
      const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
      if (raw) this.ice = JSON.parse(raw);
    } catch {
      /* keep default STUN */
    }
    this.stream.getAudioTracks().forEach((t) => (t.enabled = !this.muted)); // still muted from last time
    this.active = true;
    this.actx = new AudioContext();
    this.watch('me', this.stream);
    this.off = net.on((m) => {
      if (m.t === 'room') this.sync();
      if (m.t === 'rtc') this.signal(m.from, m.data as any);
      if (m.t === 'room.left') this.leave();
    });
    net.send({ t: 'voice.join' });
    this.meter = setInterval(() => this.measure(), 120);
    this.emit();
  }

  leave() {
    if (!this.active) return;
    this.active = false;
    net.send({ t: 'voice.leave' });
    this.off?.();
    if (this.meter) clearInterval(this.meter);
    for (const [, p] of this.peers) {
      p.pc.close();
      p.audio.srcObject = null;
    }
    this.peers.clear();
    this.analysers.clear();
    this.levels.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.actx?.close();
    this.actx = null;
    this.emit();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = !this.muted));
    this.emit();
  }

  /** People whose audio is actually flowing. */
  get connected() {
    return [...this.peers.values()].filter((p) => p.pc.connectionState === 'connected').length;
  }

  /** Connect to every other voice member; the lower user id makes the offer (avoids glare). */
  private sync() {
    const room = net.room;
    const me = net.user?.id;
    if (!room || !me || !this.active) return;
    // Until the server lists us too, the rules refuse our signals; our own join brings another room update.
    if (!room.voice.includes(me)) return;
    for (const id of room.voice) {
      if (id === me || this.peers.has(id)) continue;
      const p = this.peer(id);
      if (me < id) void this.offer(id, p);
    }
    for (const id of [...this.peers.keys()]) if (!room.voice.includes(id)) this.drop(id);
    this.emit();
  }

  private peer(id: string): Peer {
    const existing = this.peers.get(id);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: this.ice });
    const audio = new Audio();
    audio.autoplay = true;
    (audio as any).playsInline = true;
    this.stream?.getTracks().forEach((t) => pc.addTrack(t, this.stream!));
    pc.onicecandidate = (e) => e.candidate && net.send({ t: 'rtc', to: id, data: { ice: e.candidate.toJSON() } });
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0];
      void audio.play().catch(() => undefined);
      this.watch(id, e.streams[0]);
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id)?.pc !== pc) return; // already replaced
      if (pc.connectionState === 'failed') {
        this.drop(id);
        setTimeout(() => this.sync(), 1500); // try again while both are still in the voice chat
      }
      this.emit();
    };
    const p: Peer = { pc, audio, ice: [], queue: Promise.resolve() };
    this.peers.set(id, p);
    return p;
  }

  private drop(id: string) {
    const p = this.peers.get(id);
    p?.pc.close();
    if (p) p.audio.srcObject = null;
    this.peers.delete(id);
    this.analysers.delete(id);
    this.levels.delete(id);
  }

  private async offer(id: string, p: Peer) {
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription(offer);
    net.send({ t: 'rtc', to: id, data: { sdp: p.pc.localDescription } });
  }

  private signal(from: string, data: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }) {
    if (!this.active) return;
    // A fresh offer on a connection that already had one means the other side started over.
    if (data.sdp?.type === 'offer' && this.peers.get(from)?.pc.remoteDescription) this.drop(from);
    const p = this.peer(from);
    p.queue = p.queue.then(() => this.handle(from, p, data)).catch((e) => console.warn('voice signal', e));
  }

  private async handle(from: string, p: Peer, data: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }) {
    if (p.pc.signalingState === 'closed') return;
    if (data.sdp) {
      await p.pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === 'offer') {
        const answer = await p.pc.createAnswer();
        await p.pc.setLocalDescription(answer);
        net.send({ t: 'rtc', to: from, data: { sdp: p.pc.localDescription } });
      }
      for (const c of p.ice.splice(0)) await p.pc.addIceCandidate(c);
    } else if (data.ice) {
      // Signals are separate documents, so a candidate can overtake its offer: keep it until then.
      if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.ice);
      else p.ice.push(data.ice);
    }
  }

  private watch(id: string, stream: MediaStream) {
    if (!this.actx) return;
    const src = this.actx.createMediaStreamSource(stream);
    const an = this.actx.createAnalyser();
    an.fftSize = 256;
    src.connect(an);
    this.analysers.set(id, an);
  }

  private measure() {
    const buf = new Uint8Array(128);
    let changed = false;
    for (const [id, an] of this.analysers) {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += ((v - 128) / 128) ** 2;
      const level = id === 'me' && this.muted ? 0 : Math.min(1, Math.sqrt(sum / buf.length) * 6);
      const key = id === 'me' ? net.user?.id ?? 'me' : id;
      if (Math.abs((this.levels.get(key) ?? 0) - level) > 0.05) changed = true;
      this.levels.set(key, level);
    }
    if (changed) this.emit();
  }
}

export const voice = new Voice();
