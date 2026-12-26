const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { CallClient } = require('../dist/call/client');
const { speechSdp } = require('../dist/call/peer');

const all = [];
afterEach(() => all.splice(0).forEach((c) => clearInterval(c.tick)));

/** A small stand-in for the server and the network between two people; time is ours. */
function world() {
  let t = 1e6;
  const live = { status: null, seq: { A: 0, B: 0 }, box: { A: [], B: [] }, dev: {}, ends: [], answers: 0 };
  const cut = { A: false, B: false }; // no network at all
  const deaf = { A: false, B: false }; // only the socket is dead
  const clients = {};
  const pcs = { A: [], B: [] };
  const final = (m) => Object.assign(new Error(m), { final: true });
  const emit = (to, name, p) => !cut[to] && !deaf[to] && clients[to].event(name, { callId: 'c1', ...p });
  const other = (x) => (x === 'A' ? 'B' : 'A');
  const post = (me) => async (path, body) => {
    await null;
    if (cut[me]) throw new Error('network');
    if (path === '/ring') {
      if (live.status) throw final('busy');
      Object.assign(live, { status: 'RINGING' });
      live.dev.A = body.device;
      emit('B', 'call.ring', { fromName: 'Ramu', maxSec: 60, ringSec: 30 });
      return { callId: 'c1', peerName: 'Care', ice: [], maxSec: 60, ringSec: 30 };
    }
    if (path.endsWith('/answer')) {
      live.answers++;
      if (live.status === 'ACTIVE' && live.dev.B === body.device) return { callId: 'c1', peerName: 'Ramu', ice: [], maxSec: 60, leftMs: 60_000 };
      if (live.status !== 'RINGING') throw final('gone');
      live.status = 'ACTIVE';
      live.dev.B = body.device;
      live.endsAt = t + 60_000;
      emit('A', 'call.answer', { leftMs: 60_000, endsAt: 'nonsense' });
      if (world.loseReply) throw new Error('reply lost');
      return { callId: 'c1', peerName: 'Ramu', ice: [], maxSec: 60, leftMs: 60_000 };
    }
    if (path.endsWith('/signals')) {
      if (live.status !== 'ACTIVE') throw final('off');
      for (const x of body.items) {
        const to = other(me);
        const y = { ...x, seq: ++live.seq[to] };
        live.box[to].push(y);
        emit(to, 'call.signal', y);
      }
      return {};
    }
    if (path.endsWith('/end')) {
      live.ends.push(`${me}:${body.reason}`);
      live.status = null;
      emit(other(me), 'call.end', { reason: body.reason });
    }
    return {};
  };
  const getNow = (me) => async (path) => {
    await null;
    if (cut[me]) throw new Error('network');
    if (!live.status) return null;
    const after = Number(/after=(\d+)/.exec(path)[1]);
    return { callId: 'c1', status: live.status, side: me === 'A' ? 'CALLER' : 'CALLEE', device: live.dev[me] ?? null, leftMs: live.status === 'ACTIVE' ? live.endsAt - t : null, ring: me === 'B' && live.status === 'RINGING' ? { callId: 'c1', fromName: 'Ramu', maxSec: 60, ringSec: 30 } : null, signals: live.box[me].filter((x) => x.seq > after) };
  };
  const mic = { A: null, B: null };
  const rtc = (me) => ({
    getUserMedia: async () => {
      if (mic[me]) throw mic[me];
      return { getTracks: () => [{ kind: 'audio', enabled: true, stop() { this.stopped = true; } }] };
    },
    RTCPeerConnection: class {
      constructor() {
        this.connectionState = 'new';
        this.remoteDescription = null;
        this.log = [];
        pcs[me].push(this);
      }
      addTrack() {}
      async createOffer(o) {
        return { type: 'offer', sdp: o?.iceRestart ? 'again' : 'first' };
      }
      async createAnswer() {
        return { type: 'answer', sdp: 'yes' };
      }
      async setLocalDescription() {
        this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `from-${me}` }) } });
      }
      async setRemoteDescription(d) {
        this.log.push(`${d.type}:${d.sdp}`);
        this.remoteDescription = d;
        if (d.type === 'answer') for (const x of ['A', 'B']) pcs[x].at(-1).to('connected');
      }
      async addIceCandidate(c) {
        this.log.push(c.candidate);
      }
      to(s) {
        this.connectionState = s;
        this.onconnectionstatechange?.();
      }
      close() {
        this.closed = true;
      }
    },
  });
  const seen = { A: [], B: [] };
  for (const me of ['A', 'B'])
    clients[me] = new CallClient({ rtc: () => rtc(me), post: post(me), get: getNow(me), device: `device-${me}`, now: () => t, onChange: (s) => seen[me].at(-1) !== s.phase && seen[me].push(s.phase), isFinal: (e) => e.final === true });
  all.push(clients.A, clients.B);
  /** let promises run, and the clock with the clients' own beat */
  const pass = async (ms = 0) => {
    for (let left = ms; ; left -= 500) {
      for (let i = 0; i < 60; i++) await null;
      await new Promise((r) => setTimeout(r, 0));
      if (left <= 0) break;
      t += 500;
      clients.A.beat();
      clients.B.beat();
    }
  };
  return { ...clients, live, cut, deaf, pcs, mic, seen, pass, stop: () => [clients.A, clients.B].forEach((c) => clearInterval(c.tick)) };
}
const talk = async (w) => {
  await w.A.start('/ring');
  await w.pass();
  await w.B.accept();
  await w.pass(500);
};

test('ring, answer, connect, hang up — signals arrive in order and once', async () => {
  const w = world();
  await talk(w);
  assert.deepEqual([w.A.state.phase, w.B.state.phase], ['live', 'live']);
  assert.deepEqual(w.pcs.B[0].log, ['offer:first', 'from-A']);
  assert.deepEqual(w.pcs.A[0].log, ['answer:yes', 'from-B']);
  assert.equal(w.A.state.leftSec, 60);
  w.B.hangUp();
  await w.pass();
  assert.deepEqual([w.A.state.phase, w.A.state.reason, w.B.state.phase], ['over', 'HANGUP', 'over']);
  assert.ok(w.pcs.A[0].closed && w.pcs.B[0].closed);
  await w.pass(6000);
  assert.deepEqual([w.A.state.phase, w.B.state.phase], ['idle', 'idle']);
  w.stop();
});
test('the live connection is dead on both sides: the call still rings, connects and ends', async () => {
  const w = world();
  w.deaf.A = w.deaf.B = true;
  await w.A.start('/ring');
  w.B.resync();
  await w.pass();
  assert.equal(w.B.state.phase, 'in');
  await w.B.accept();
  await w.pass(7000);
  assert.deepEqual([w.A.state.phase, w.B.state.phase], ['live', 'live']);
  assert.deepEqual(w.pcs.B[0].log, ['offer:first', 'from-A'], 'nothing twice');
  w.A.hangUp();
  await w.pass(9000);
  assert.ok(['over', 'idle'].includes(w.B.state.phase));
  w.stop();
});
test('no microphone: told so, and the caller keeps ringing; allowed later → works', async () => {
  const w = world();
  w.mic.B = Object.assign(new Error('x'), { name: 'NotFoundError' });
  await w.A.start('/ring');
  await w.pass();
  await w.B.accept();
  await w.pass();
  assert.deepEqual([w.B.state.phase, w.B.state.problem, w.A.state.phase, w.live.status], ['in', 'NO_MIC', 'out', 'RINGING']);
  w.mic.B = null;
  await w.B.accept();
  await w.pass(500);
  assert.equal(w.A.state.phase, 'live');
  w.stop();
  const v = world();
  v.mic.A = Object.assign(new Error('x'), { name: 'NotAllowedError' });
  await v.A.start('/ring');
  assert.deepEqual([v.A.state.phase, v.A.state.problem, v.live.status], ['over', 'MIC', null], 'nobody was rung for nothing');
  v.stop();
});
test('the way of the voice is lost: looks for a new one, the caller offers, both come back; never back → ends after 30 s', async () => {
  for (const who of ['A', 'B']) {
    const w = world();
    await talk(w);
    w.pcs[who][0].to('failed');
    await w.pass();
    assert.equal(w[who].state.phase === 'lost' || w[who].state.phase === 'live', true);
    await w.pass(3000);
    assert.deepEqual([w.A.state.phase, w.B.state.phase], ['live', 'live'], who);
    assert.ok(w.pcs.B[0].log.includes('offer:again'), 'offered again');
    w.cut.A = w.cut.B = true;
    w.pcs.A[0].to('disconnected');
    await w.pass(10_000);
    assert.equal(w.A.state.phase, 'lost');
    await w.pass(22_000);
    assert.deepEqual([w.A.state.phase === 'over' || w.A.state.phase === 'idle', w.pcs.A[0].closed], [true, true]);
    w.stop();
  }
});
test('an answer whose reply was lost is asked for again, not refused', async () => {
  const w = world();
  await w.A.start('/ring');
  await w.pass();
  world.loseReply = true;
  const p = w.B.accept();
  await new Promise((r) => setTimeout(r, 50));
  world.loseReply = false;
  await p;
  await w.pass(500);
  assert.deepEqual([w.live.answers, w.B.state.phase, w.A.state.phase], [2, 'live', 'live']);
  w.stop();
});
test('answered on his other phone: this one stops ringing; a refusal from the server is shown', async () => {
  const w = world();
  await w.A.start('/ring');
  await w.pass();
  w.B.event('call.end', { callId: 'c1', reason: 'TAKEN' });
  assert.equal(w.B.state.phase, 'over');
  await w.B.start('/ring');
  assert.deepEqual([w.B.state.phase, w.B.state.message.message], ['over', 'busy']);
  w.stop();
});
test('the server cut it at the limit and its word was lost', async () => {
  const w = world();
  await talk(w);
  w.deaf.A = true;
  w.cut.A = true;
  await w.pass(66_000);
  assert.ok(['over', 'idle'].includes(w.A.state.phase));
  assert.ok(w.seen.A.includes('over'));
  w.stop();
});
test('speech settings go into the opus line, whatever is there', () => {
  const a = speechSdp('m=audio 9 X 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=x\r\n');
  assert.match(a, /a=fmtp:111 minptime=10;useinbandfec=1;stereo=0;maxaveragebitrate=32000\r\na=x/);
  assert.match(speechSdp('a=rtpmap:96 opus/48000/2\r\na=x\r\n'), /opus\/48000\/2\r\na=fmtp:96 useinbandfec=1;stereo=0;maxaveragebitrate=32000\r\na=x/);
  assert.equal(speechSdp('v=0'), 'v=0');
});
