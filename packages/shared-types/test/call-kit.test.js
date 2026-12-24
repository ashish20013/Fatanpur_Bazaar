const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { CallPeer } = require('../dist/call/peer');
const { turnCredential } = require('../dist/call/turn');

test('turnCredential: coturn REST scheme, tenant tag, expiry clamp, bad input refused', () => {
  const c = turnCredential({ secret: 's3', tenant: 'fbprod', userId: 42, ttlSec: 210, nowMs: 1_000_000 });
  assert.equal(c.username, '1210:fbprod-42');
  assert.equal(c.credential, createHmac('sha1', 's3').update('1210:fbprod-42').digest('base64'));
  assert.equal(turnCredential({ secret: 's', tenant: 'x', userId: 1, ttlSec: 999999, nowMs: 0 }).expiresAt, 3600, 'at most 1 h');
  assert.throws(() => turnCredential({ secret: '', tenant: 'fb', userId: 1, ttlSec: 60 }));
  assert.throws(() => turnCredential({ secret: 's', tenant: 'FB prod', userId: 1, ttlSec: 60 }));
});

function fakeRtc(log) {
  const track = (kind) => ({ kind, enabled: true, stopped: false, stop() { this.stopped = true; } });
  const stream = { tracks: [track('audio')], getTracks() { return this.tracks; } };
  class PC {
    constructor(cfg) { this.cfg = cfg; this.remoteDescription = null; this.connectionState = 'new'; log.pc = this; }
    addTrack(t) { log.push(`add:${t.kind}`); }
    async createOffer() { return { type: 'offer', sdp: 'O' }; }
    async createAnswer() { return { type: 'answer', sdp: 'A' }; }
    async setLocalDescription(d) { log.push(`local:${d.type}`); }
    async setRemoteDescription(d) { this.remoteDescription = d; log.push(`remote:${d.type}`); }
    async addIceCandidate(c) { log.push(`ice:${c.candidate}`); }
    close() { log.push('close'); }
  }
  return { stream, rtc: { RTCPeerConnection: PC, getUserMedia: async (c) => { log.media = c; return stream; } } };
}

test('CallPeer: audio only by default, ICE queued until the offer, answers, mute, close stops the mic', async () => {
  const log = []; const sent = [];
  const { rtc, stream } = fakeRtc(log);
  const p = new CallPeer({ rtc, ice: [{ urls: ['stun:x'] }], onSignal: (s) => sent.push(s), onRemoteStream: () => {} });
  await p.open();
  assert.equal(log.media.video, false);
  assert.deepEqual(log.pc.cfg.iceServers, [{ urls: ['stun:x'] }]);
  await p.handle({ type: 'ice', data: { candidate: 'c1' } });
  assert.ok(!log.includes('ice:c1'), 'waits for the remote description');
  await p.handle({ type: 'offer', data: { type: 'offer', sdp: 'O' } });
  assert.ok(log.indexOf('remote:offer') < log.indexOf('ice:c1'));
  assert.deepEqual(sent.at(-1), { type: 'answer', data: { type: 'answer', sdp: 'A' } });
  p.setMuted(true);
  assert.equal(stream.tracks[0].enabled, false);
  p.close();
  assert.ok(log.includes('close'));
  assert.equal(stream.tracks[0].stopped, true);
  await assert.rejects(p.offer(), /not open/);
});

test('CallPeer: video when asked (other projects), caller offer', async () => {
  const log = []; const sent = [];
  const { rtc } = fakeRtc(log);
  const p = new CallPeer({ rtc, ice: [], video: true, onSignal: (s) => sent.push(s), onRemoteStream: () => {} });
  await p.open();
  assert.ok(log.media.video && log.media.video.facingMode === 'user');
  await p.offer();
  assert.deepEqual(sent[0], { type: 'offer', data: { type: 'offer', sdp: 'O', n: 1 } });
});
