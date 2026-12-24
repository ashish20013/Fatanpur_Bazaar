import { CallPeer, type IceServerLike, type PeerSignal, type PeerState, type RtcImpl, type RtcStream } from './peer';

/**
 * v2 P12b (C173) — one person's side of a call, the same for the website and the app: no screen, no framework, no clock
 * of its own to trust. What it must survive: a phone whose clock is wrong, a live connection (socket) that drops at the
 * worst moment, a network that changes in the middle, a second tab or phone of the same person, a missing microphone.
 *
 * The socket only makes things fast. The truth is `GET /calls/current`, asked every few seconds while anything is going
 * on: a missed ring, answer, signal or hang-up is found there.
 */
export type CallPhase = 'idle' | 'starting' | 'out' | 'in' | 'connecting' | 'live' | 'lost' | 'over';
export type CallProblem = 'MIC' | 'CAMERA' | 'NO_MIC' | 'NO_SUPPORT' | null;
export interface CallState {
  phase: CallPhase;
  callId: string | null;
  peerName: string;
  video: boolean;
  maxSec: number;
  /** whole seconds left; null until answered */
  leftSec: number | null;
  muted: boolean;
  camOff: boolean;
  /** why it ended (`over`) */
  reason: string | null;
  /** something he must do (allow the microphone…); while ringing the call goes on */
  problem: CallProblem;
  /** a sentence from the server, when it said no */
  message: unknown;
  local: RtcStream | null;
  remote: RtcStream | null;
}
interface Session {
  callId: string;
  peerName: string;
  ice: IceServerLike[];
  maxSec: number;
  ringSec: number;
  video?: boolean;
  leftMs?: number | null;
}
interface Ring {
  callId: string;
  fromName: string;
  maxSec: number;
  ringSec: number;
  video?: boolean;
}
export interface Numbered extends PeerSignal {
  seq: number;
}
/** What the server says about my call right now. */
export interface CallNow {
  callId: string;
  status: 'RINGING' | 'ACTIVE';
  side: 'CALLER' | 'CALLEE';
  /** the page / phone that holds this side; null = nobody yet */
  device: string | null;
  leftMs: number | null;
  ring: Ring | null;
  signals: Numbered[];
}
export interface CallPorts {
  rtc: () => RtcImpl | null;
  post: <T>(path: string, body: unknown) => Promise<T>;
  get: <T>(path: string) => Promise<T>;
  /** this page / this phone: different for every tab */
  device: string;
  /** monotonic milliseconds (never the wall clock) */
  now: () => number;
  /** the phone's permission question; throws 'mic' / 'camera' */
  permit?: (video: boolean) => Promise<void>;
  onChange: (s: CallState) => void;
  /** a refusal that will not change by trying again (4xx) */
  isFinal: (e: unknown) => boolean;
}

const IDLE: CallState = { phase: 'idle', callId: null, peerName: '', video: false, maxSec: 0, leftSec: null, muted: false, camOff: false, reason: null, problem: null, message: null, local: null, remote: null };
const OVER_MS = 5000;
/** no sound for this long → give up */
const GIVE_UP_MS = 30_000;
/** between two tries at a new path; a slow line needs a few seconds to finish one */
const RETRY_MS = 8000;

export class CallClient {
  private s: CallState = IDLE;
  private peer: CallPeer | null = null;
  private side: 'CALLER' | 'CALLEE' = 'CALLER';
  private deadline: number | null = null;
  private lastSeq = 0;
  private waiting = new Map<number, Numbered>();
  private chain: Promise<void> = Promise.resolve();
  private out: PeerSignal[] = [];
  private flushing = false;
  private tick: ReturnType<typeof setInterval> | null = null;
  private askedAt = -1e9;
  private asking = false;
  private badSince: number | null = null;
  private triedAt = -1e9;
  private overAt = 0;
  private wasConnected = false;
  /** grows with every new call: an answer that comes back for an older one is dropped */
  private gen = 0;

  constructor(private readonly p: CallPorts) {}

  get state(): CallState {
    return this.s;
  }

  // ── what the person does ──
  /** `path`: the API call that rings the other side. */
  async start(path: string, video = false): Promise<void> {
    if (this.s.phase !== 'idle' && this.s.phase !== 'over') return;
    const gen = this.reset();
    this.side = 'CALLER';
    this.set({ ...IDLE, phase: 'starting', video });
    this.run();
    try {
      const peer = await this.open(video, gen);
      if (!peer) return;
      const x = await this.p.post<Session>(path, { device: this.p.device });
      if (gen !== this.gen) return void this.p.post(`/calls/${x.callId}/end`, { reason: 'HANGUP', device: this.p.device }).catch(() => undefined);
      this.set({ phase: 'out', callId: x.callId, peerName: x.peerName, maxSec: x.maxSec, video: x.video === true });
      peer.connect(x.ice);
      void this.ask();
    } catch (e) {
      if (gen === this.gen) this.fail(e);
    }
  }

  async accept(): Promise<void> {
    if (this.s.phase !== 'in' || !this.s.callId) return;
    const id = this.s.callId;
    const gen = this.gen;
    this.set({ phase: 'starting', problem: null });
    let peer: CallPeer | null;
    try {
      peer = await this.open(this.s.video, gen);
    } catch (e) {
      // no microphone here: the caller keeps ringing, somebody else (or he, after allowing it) can still answer
      if (gen === this.gen) this.set({ phase: 'in', problem: this.problemOf(e), local: null });
      return;
    }
    if (!peer) return;
    try {
      const x = await this.answer(id);
      if (gen !== this.gen) return;
      this.side = 'CALLEE';
      peer.connect(x.ice);
      this.answered(x.leftMs ?? x.maxSec * 1000);
      void this.ask();
    } catch (e) {
      if (gen === this.gen) this.fail(e);
    }
  }

  /** The network may blink just as he presses: the server gives the same device the same answer again. */
  private async answer(id: string): Promise<Session> {
    for (let i = 1; ; i++) {
      try {
        return await this.p.post<Session>(`/calls/${id}/answer`, { device: this.p.device });
      } catch (e) {
        if (i >= 5 || this.p.isFinal(e)) throw e;
        await new Promise((r) => setTimeout(r, 400 * i));
      }
    }
  }

  hangUp(reason: 'HANGUP' | 'REJECTED' | 'FAILED' = 'HANGUP'): void {
    const id = this.s.callId;
    if (id) void this.sure(`/calls/${id}/end`, { reason, device: this.p.device });
    if (this.s.phase !== 'idle') this.over(reason);
  }

  setMuted(muted: boolean): void {
    this.peer?.setMuted(muted);
    this.set({ muted });
  }
  setCameraOff(camOff: boolean): void {
    this.peer?.setCameraOff(camOff);
    this.set({ camOff });
  }

  // ── what the socket brings ──
  event(name: string, raw: unknown): void {
    const e = (raw ?? {}) as Record<string, unknown>;
    const mine = e.callId === this.s.callId;
    if (name === 'call.ring') return this.ring(e as unknown as Ring);
    if (!mine) return;
    if (name === 'call.answer' && this.s.phase === 'out') return this.answered(typeof e.leftMs === 'number' ? e.leftMs : this.s.maxSec * 1000);
    if (name === 'call.signal') return this.receive([{ type: e.type as PeerSignal['type'], data: (e.data ?? {}) as Record<string, unknown>, seq: Number(e.seq) }]);
    if (name === 'call.end') {
      // TAKEN matters only while it still rings here; the one who picked up is already past that
      if (e.reason === 'TAKEN' && this.s.phase !== 'in') return;
      this.over(String(e.reason));
    }
  }

  /** The live connection came (back): look at once. Also worth calling when the page becomes visible. */
  resync(): void {
    void this.ask();
  }

  /** The page or app is going away, or he logged out: a call ends; a ring just stops here (others may still answer it). */
  leave(): void {
    if (this.s.phase === 'in') this.over('ENDED');
    else if (this.s.callId && this.s.phase !== 'over') this.hangUp('HANGUP');
  }

  // ── inside ──
  private set(p: Partial<CallState>): void {
    this.s = { ...this.s, ...p };
    this.p.onChange(this.s);
  }

  private reset(): number {
    this.peer?.close();
    this.peer = null;
    this.deadline = null;
    this.lastSeq = 0;
    this.waiting.clear();
    this.chain = Promise.resolve();
    this.out = [];
    this.badSince = null;
    this.triedAt = -1e9;
    this.wasConnected = false;
    return ++this.gen;
  }

  private ring(r: Ring): void {
    if ((this.s.phase !== 'idle' && this.s.phase !== 'over') || !r.callId) return;
    this.reset();
    this.set({ ...IDLE, phase: 'in', callId: r.callId, peerName: r.fromName, maxSec: r.maxSec, video: r.video === true });
    this.run();
  }

  private async open(video: boolean, gen: number): Promise<CallPeer | null> {
    const rtc = this.p.rtc();
    if (!rtc) throw new Error('nosupport');
    await this.p.permit?.(video);
    const peer = new CallPeer({
      rtc,
      ice: [],
      video,
      onSignal: (x) => {
        if (gen !== this.gen) return;
        this.out.push(x);
        void this.flush();
      },
      onRemoteStream: (remote) => gen === this.gen && this.set({ remote }),
      onState: (st) => gen === this.gen && this.link(st),
    });
    await peer.media();
    if (gen !== this.gen) {
      peer.close();
      return null;
    }
    this.peer = peer;
    if (this.s.muted) peer.setMuted(true);
    this.set({ local: peer.localStream() });
    return peer;
  }

  private answered(leftMs: number): void {
    this.deadline = this.p.now() + leftMs;
    this.badSince = this.p.now();
    this.set({ phase: 'connecting', leftSec: Math.ceil(leftMs / 1000), problem: null });
    if (this.side === 'CALLER') void this.offer(false);
    this.receive([]);
  }

  private async offer(restart: boolean): Promise<void> {
    this.triedAt = this.p.now();
    await this.peer?.offer(restart).catch(() => undefined); // the watch below tries again
  }

  /** The voice path itself. */
  private link(st: PeerState): void {
    if (st === 'connected') {
      const first = !this.wasConnected;
      this.wasConnected = true;
      this.badSince = null;
      this.triedAt = -1e9;
      this.set({ phase: 'live' });
      if (first && this.s.callId) {
        const id = this.s.callId;
        void this.peer?.path().then((via) => this.p.post(`/calls/${id}/connected`, { device: this.p.device, via })).catch(() => undefined);
      }
    } else if (st === 'disconnected' || st === 'failed') {
      this.badSince ??= this.p.now();
      if (this.s.phase === 'live') this.set({ phase: 'lost' });
      if (st === 'failed') this.repair();
    }
  }

  /** Look for a new way: the caller offers again, the other side asks him to. */
  private repair(): void {
    if (this.p.now() - this.triedAt < RETRY_MS) return;
    this.triedAt = this.p.now();
    if (this.side === 'CALLER') void this.offer(true);
    else {
      this.out.push({ type: 'restart', data: {} });
      void this.flush();
    }
  }

  /** Signals in the order they were sent, each once — whichever way they came. */
  private receive(list: Numbered[]): void {
    for (const x of list) if (x.seq > this.lastSeq) this.waiting.set(x.seq, x);
    // an older server sends no numbers
    const plain = list.filter((x) => !Number.isFinite(x.seq));
    if (!this.peer || (this.s.phase !== 'connecting' && this.s.phase !== 'live' && this.s.phase !== 'lost')) return;
    const gen = this.gen;
    const take = (x: PeerSignal): void => {
      this.chain = this.chain.then(async () => {
        if (gen !== this.gen) return;
        await this.peer?.handle(x).catch(() => undefined); // a broken piece must not end the call; repair() starts afresh
      });
    };
    plain.forEach(take);
    for (let x = this.waiting.get(this.lastSeq + 1); x; x = this.waiting.get(this.lastSeq + 1)) {
      this.waiting.delete(x.seq);
      this.lastSeq = x.seq;
      take(x);
    }
    if (this.waiting.size) void this.ask(); // one is missing
  }

  /** Everything to send goes out in order, several at a time, and is tried again when the network blinks. */
  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    try {
      let tries = 0;
      while (this.out.length && this.s.callId) {
        const gen = this.gen;
        const items = this.out.slice(0, 20);
        try {
          await this.p.post(`/calls/${this.s.callId}/signals`, { items, device: this.p.device });
          tries = 0;
        } catch (e) {
          if (gen !== this.gen) continue;
          if (!this.p.isFinal(e) && ++tries < 40) {
            await new Promise((r) => setTimeout(r, Math.min(2000, 250 * tries)));
            continue;
          }
        }
        if (gen === this.gen) this.out.splice(0, items.length);
      }
    } finally {
      this.flushing = false;
    }
  }

  private async sure(path: string, body: unknown): Promise<void> {
    for (let i = 0; i < 6; i++) {
      try {
        await this.p.post(path, body);
        return;
      } catch (e) {
        if (this.p.isFinal(e)) return;
        await new Promise((r) => setTimeout(r, 500 * (i + 1)));
      }
    }
  }

  /** GET /calls/current — what is really going on. */
  private async ask(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    this.askedAt = this.p.now();
    const gen = this.gen;
    const id = this.s.callId;
    try {
      const c = await this.p.get<CallNow | null>(`/calls/current?after=${this.lastSeq}&device=${encodeURIComponent(this.p.device)}`);
      if (gen !== this.gen) return;
      if (!c || (id && c.callId !== id)) {
        if (id && id === this.s.callId && this.s.phase !== 'over' && this.s.phase !== 'starting') this.over('ENDED');
      } else if (c.status === 'RINGING') {
        if (c.side === 'CALLEE' && c.ring) this.ring(c.ring);
      } else if (c.device !== this.p.device) {
        if (this.s.phase === 'in') this.over('TAKEN'); // picked up on his other phone or tab
      } else {
        if (this.s.phase === 'out') this.answered(c.leftMs ?? this.s.maxSec * 1000);
        else if (c.leftMs !== null && this.deadline !== null) this.deadline = this.p.now() + c.leftMs;
        this.receive(c.signals);
      }
    } catch {
      // no network just now; the next round asks again
    } finally {
      this.asking = false;
    }
  }

  private run(): void {
    this.tick ??= setInterval(() => this.beat(), 500);
  }

  private beat(): void {
    const now = this.p.now();
    const ph = this.s.phase;
    if (ph === 'over') {
      if (now - this.overAt > OVER_MS) this.set(IDLE);
      return;
    }
    if (ph === 'idle') {
      if (this.tick) clearInterval(this.tick);
      this.tick = null;
      return;
    }
    if (this.deadline !== null) {
      const leftSec = Math.max(0, Math.ceil((this.deadline - now) / 1000));
      if (leftSec !== this.s.leftSec) this.set({ leftSec });
      if (now > this.deadline + 4000) return this.over('MAX'); // the server cut it and its word was lost
    }
    if (this.badSince !== null && this.peer && (ph === 'connecting' || ph === 'lost')) {
      if (now - this.badSince > GIVE_UP_MS) return this.hangUp('FAILED');
      if (now - this.badSince > (ph === 'lost' ? 2000 : 12_000)) this.repair();
    }
    if (ph !== 'starting' && now - this.askedAt > (ph === 'live' ? 8000 : ph === 'connecting' || ph === 'lost' ? 1000 : 2000)) void this.ask();
  }

  private problemOf(e: unknown): CallProblem {
    const x = e as { name?: string; message?: string } | null;
    if (x?.message === 'nosupport') return 'NO_SUPPORT';
    if (x?.name === 'NotFoundError' || x?.name === 'DevicesNotFoundError' || x?.name === 'NotReadableError') return 'NO_MIC';
    if (x?.message === 'camera') return 'CAMERA';
    if (x?.message === 'mic' || x?.name === 'NotAllowedError' || x?.name === 'SecurityError') return this.s.video ? 'CAMERA' : 'MIC';
    return null;
  }

  private fail(e: unknown): void {
    const problem = this.problemOf(e);
    const id = this.s.callId;
    if (id) void this.sure(`/calls/${id}/end`, { reason: 'FAILED', device: this.p.device });
    this.over('FAILED', { problem, message: problem ? null : e });
  }

  private over(reason: string, more: Partial<CallState> = {}): void {
    this.reset();
    this.overAt = this.p.now();
    this.set({ ...IDLE, phase: 'over', reason, ...more });
    this.run();
  }
}
