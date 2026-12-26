// react-native-webrtc → the browser's own WebRTC (same API shape), so the app's call layer runs for real in the
// harness and can call the website. The native module itself is checked on the APK.
export const RTCPeerConnection = globalThis.RTCPeerConnection;
export const mediaDevices = globalThis.navigator?.mediaDevices;

// v2 P9d-3 — RTCView: a <video> playing the stream. The browser's MediaStream has no toURL(), so the harness stream
// gets one that resolves through a small registry (the app passes the URL back here).
import React from 'react';
const streams = new Map<string, MediaStream>();
let n = 0;
const proto = (globalThis as { MediaStream?: { prototype: Record<string, unknown> } }).MediaStream?.prototype;
if (proto && !proto.toURL) {
  proto.toURL = function toURL(this: MediaStream & { __url?: string }): string {
    if (!this.__url) {
      this.__url = `harness-stream:${++n}`;
      streams.set(this.__url, this);
    }
    return this.__url;
  };
}
export function RTCView(p: { streamURL: string; style?: unknown; mirror?: boolean }): React.ReactElement {
  const ref = React.useRef<HTMLVideoElement | null>(null);
  React.useEffect(() => {
    if (ref.current) ref.current.srcObject = streams.get(p.streamURL) ?? null;
  }, [p.streamURL]);
  return React.createElement('video', { ref, autoPlay: true, playsInline: true, muted: p.mirror === true, style: { width: '100%', height: '100%', objectFit: 'cover', position: 'absolute', inset: 0 }, 'data-testid': 'rtcview' });
}
