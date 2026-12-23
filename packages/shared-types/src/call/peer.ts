/**
 * Reusable WebRTC call peer — audio or video, one-to-one. No framework, no project rules, no DOM types: the browser
 * passes `globalThis`, the React Native app passes react-native-webrtc. Signalling is yours (`onSignal` → your server →
 * `handle()` on the other side). Self-contained on purpose so other projects can copy `src/call/` as it is
 * (see README.md here). Used by Fatanpur Bazaar's website now, its app next.
 */

/** The parts of RTCPeerConnection / MediaStream this needs — the browser and react-native-webrtc both have them. */
export interface RtcTrack {
  kind: string;
  enabled: boolean;
  stop(): void;
}
export interface RtcStream {
  getTracks(): RtcTrack[];
}
export interface RtcSessionDescription {
  type: string;
  sdp?: string | null;
}
export interface RtcCandidate {
  toJSON(): Record<string, unknown>;
}
export interface RtcConnection {
  connectionState: string;
  remoteDescription: unknown;
  onicecandidate: ((e: { candidate: RtcCandidate | null }) => void) | null;
  ontrack: ((e: { streams: RtcStream[] }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  addTrack(track: RtcTrack, stream: RtcStream): unknown;
  createOffer(): Promise<RtcSessionDescription>;
  createAnswer(): Promise<RtcSessionDescription>;
  setLocalDescription(d: RtcSessionDescription): Promise<void>;
  setRemoteDescription(d: RtcSessionDescription): Promise<void>;
  addIceCandidate(c: Record<string, unknown>): Promise<void>;
  close(): void;
}
export interface RtcImpl {
  RTCPeerConnection: new (cfg: { iceServers: IceServerLike[] }) => RtcConnection;
  getUserMedia(c: { audio: unknown; video: unknown }): Promise<RtcStream>;
}
export interface IceServerLike {
  urls: string[];
  username?: string;
  credential?: string;
}
export type PeerSignal = { type: 'offer' | 'answer' | 'ice'; data: Record<string, unknown> };
export type PeerState = 'new' | 'connecting' | 'connected' | 'failed' | 'closed';

export interface CallPeerOptions {
  rtc: RtcImpl;
  ice: IceServerLike[];
  /** Fatanpur Bazaar: audio, except a doctor consultation (v2 P9d-3), which passes video: true. */
  video?: boolean;
  onSignal: (s: PeerSignal) => void;
  onRemoteStream: (s: RtcStream) => void;
  onState?: (s: PeerState) => void;
}

export class CallPeer {
  private conn: RtcConnection | null = null;
  private local: RtcStream | null = null;
  private pending: Record<string, unknown>[] = [];
  private closed = false;

  constructor(private readonly o: CallPeerOptions) {}

  /** Asks for the microphone (and camera if video) and builds the connection. Call on both sides before signalling. */
  async open(): Promise<void> {
    const video = this.o.video === true;
    this.local = await this.o.rtc.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: video ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false });
    if (this.closed) return this.stopLocal();
    const c = new this.o.rtc.RTCPeerConnection({ iceServers: this.o.ice });
    for (const t of this.local.getTracks()) c.addTrack(t, this.local);
    c.onicecandidate = (e) => {
      if (e.candidate) this.o.onSignal({ type: 'ice', data: e.candidate.toJSON() });
    };
    c.ontrack = (e) => {
      if (e.streams[0]) this.o.onRemoteStream(e.streams[0]);
    };
    c.onconnectionstatechange = () => {
      const s = c.connectionState;
      if (s === 'connecting' || s === 'connected' || s === 'failed' || s === 'closed') this.o.onState?.(s);
    };
    this.conn = c;
  }

  /** Caller side, once the other person has answered. */
  async offer(): Promise<void> {
    const c = this.need();
    const d = await c.createOffer();
    await c.setLocalDescription(d);
    this.o.onSignal({ type: 'offer', data: { type: d.type, sdp: d.sdp ?? '' } });
  }

  /** Everything the other side sent. ICE that arrives before the remote description waits in a queue. */
  async handle(s: PeerSignal): Promise<void> {
    const c = this.need();
    if (s.type === 'ice') {
      if (c.remoteDescription) await c.addIceCandidate(s.data).catch(() => undefined);
      else this.pending.push(s.data);
      return;
    }
    await c.setRemoteDescription({ type: String(s.data.type ?? s.type), sdp: String(s.data.sdp ?? '') });
    for (const x of this.pending.splice(0)) await c.addIceCandidate(x).catch(() => undefined);
    if (s.type === 'offer') {
      const d = await c.createAnswer();
      await c.setLocalDescription(d);
      this.o.onSignal({ type: 'answer', data: { type: d.type, sdp: d.sdp ?? '' } });
    }
  }

  /** The own camera/microphone stream (to show yourself small in a video call). */
  localStream(): RtcStream | null {
    return this.local;
  }

  /** Turn the camera off / on (video calls). */
  setCameraOff(off: boolean): void {
    for (const t of this.local?.getTracks() ?? []) if (t.kind === 'video') t.enabled = !off;
  }

  /** Mute / unmute the microphone (the camera stays as it is). */
  setMuted(muted: boolean): void {
    for (const t of this.local?.getTracks() ?? []) if (t.kind === 'audio') t.enabled = !muted;
  }

  close(): void {
    this.closed = true;
    this.conn?.close();
    this.conn = null;
    this.pending = [];
    this.stopLocal();
  }

  private stopLocal(): void {
    for (const t of this.local?.getTracks() ?? []) t.stop();
    this.local = null;
  }

  private need(): RtcConnection {
    if (!this.conn) throw new Error('call peer not open');
    return this.conn;
  }
}
