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
  createOffer(o?: { iceRestart?: boolean }): Promise<RtcSessionDescription>;
  getStats?(): Promise<{ forEach(f: (r: Record<string, unknown>) => void): void }>;
  createAnswer(): Promise<RtcSessionDescription>;
  setLocalDescription(d: RtcSessionDescription): Promise<void>;
  setRemoteDescription(d: RtcSessionDescription): Promise<void>;
  addIceCandidate(c: Record<string, unknown>): Promise<void>;
  close(): void;
}
export interface RtcImpl {
  RTCPeerConnection: new (cfg: { iceServers: IceServerLike[]; iceTransportPolicy?: 'all' | 'relay' }) => RtcConnection;
  getUserMedia(c: { audio: unknown; video: unknown }): Promise<RtcStream>;
}
export interface IceServerLike {
  urls: string[];
  username?: string;
  credential?: string;
}
/** `restart`: "I lost you, please offer again" (only the caller offers, so two offers can never cross). */
export type PeerSignal = { type: 'offer' | 'answer' | 'ice' | 'restart'; data: Record<string, unknown> };
export type PeerState = 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';

/** Speech on a thin line: repair data inside the packets (FEC), mono, at most 32 kbit/s — about 0.3 MB a minute each way. */
export function speechSdp(sdp: string): string {
  const pt = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp)?.[1];
  if (!pt) return sdp;
  const want = { useinbandfec: '1', stereo: '0', maxaveragebitrate: '32000' };
  const line = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  const have = line.exec(sdp)?.[1];
  const kv = new Map((have ?? '').split(';').map((x) => x.trim().split('=') as [string, string]).filter(([k]) => k));
  for (const [k, v] of Object.entries(want)) kv.set(k, v);
  const out = `a=fmtp:${pt} ${[...kv].map(([k, v]) => (v === undefined ? k : `${k}=${v}`)).join(';')}`;
  return have === undefined ? sdp.replace(new RegExp(`(a=rtpmap:${pt} [^\\r\\n]*)`), `$1\r\n${out}`) : sdp.replace(line, out);
}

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
  /** number of the newest offer; an answer to an older one is ignored */
  private round = 0;

  constructor(private readonly o: CallPeerOptions) {}

  /** The microphone (and camera if video). Ask BEFORE the call starts or is answered: without it there is no call to make. */
  async media(): Promise<void> {
    if (this.local) return;
    const video = this.o.video === true;
    const st = await this.o.rtc.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: video ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false });
    this.local = st;
    if (this.closed) this.stopLocal();
  }

  connect(ice: IceServerLike[] = this.o.ice): void {
    if (this.closed || !this.local) throw new Error('call peer not open');
    const c = new this.o.rtc.RTCPeerConnection({ iceServers: ice });
    for (const t of this.local.getTracks()) c.addTrack(t, this.local);
    c.onicecandidate = (e) => {
      if (e.candidate) this.o.onSignal({ type: 'ice', data: e.candidate.toJSON() });
    };
    c.ontrack = (e) => {
      if (e.streams[0]) this.o.onRemoteStream(e.streams[0]);
    };
    c.onconnectionstatechange = () => {
      const s = c.connectionState;
      if (s === 'connecting' || s === 'connected' || s === 'disconnected' || s === 'failed' || s === 'closed') this.o.onState?.(s);
    };
    this.conn = c;
  }

  /** Both at once. */
  async open(): Promise<void> {
    await this.media();
    if (!this.closed) this.connect();
  }

  /** Caller side, once the other person has answered; `restart` looks for a new path after the old one was lost. */
  async offer(restart = false): Promise<void> {
    const c = this.need();
    const d = await c.createOffer(restart ? { iceRestart: true } : undefined);
    const sdp = speechSdp(d.sdp ?? '');
    const n = ++this.round;
    await c.setLocalDescription({ type: d.type, sdp });
    this.o.onSignal({ type: 'offer', data: { type: d.type, sdp, n } });
  }

  /** Everything the other side sent. ICE that arrives before the remote description waits in a queue. */
  async handle(s: PeerSignal): Promise<void> {
    const c = this.need();
    if (s.type === 'ice') {
      if (c.remoteDescription) await c.addIceCandidate(s.data).catch(() => undefined);
      else this.pending.push(s.data);
      return;
    }
    if (s.type === 'restart') return this.offer(true);
    if (s.type === 'answer' && typeof s.data.n === 'number' && s.data.n !== this.round) return;
    await c.setRemoteDescription({ type: String(s.data.type ?? s.type), sdp: String(s.data.sdp ?? '') });
    for (const x of this.pending.splice(0)) await c.addIceCandidate(x).catch(() => undefined);
    if (s.type === 'offer') {
      const d = await c.createAnswer();
      const sdp = speechSdp(d.sdp ?? '');
      await c.setLocalDescription({ type: d.type, sdp });
      this.o.onSignal({ type: 'answer', data: { type: d.type, sdp, ...(typeof s.data.n === 'number' ? { n: s.data.n } : {}) } });
    }
  }

  /** Did the voice find a direct way or does it go through the relay? null = not known. */
  async path(): Promise<'DIRECT' | 'RELAY' | null> {
    try {
      const all = new Map<string, Record<string, unknown>>();
      (await this.conn?.getStats?.())?.forEach((r) => all.set(String(r.id), r));
      const pair = [...all.values()].find((r) => r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated === true || r.selected === true));
      if (!pair) return null;
      return [pair.localCandidateId, pair.remoteCandidateId].some((id) => all.get(String(id))?.candidateType === 'relay') ? 'RELAY' : 'DIRECT';
    } catch {
      return null;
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
