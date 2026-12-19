# Call kit — reusable 1:1 audio/video call pieces

Self-contained (no imports from the rest of this package). Copy `src/call/` into another project as it is.

| File | Runs on | What |
|---|---|---|
| `peer.ts` | browser, React Native (react-native-webrtc) | `CallPeer`: microphone/camera, offer/answer, ICE queue, mute, close |
| `turn.ts` | Node server only | `turnCredential()`: short-lived TURN username/password for the shared relay |

The relay itself (TURN/STUN, coturn) is one shared service for all projects: `infra/shared/callrelay/` — every project
**and** environment gets its own tenant name + secret (`callrelay.sh add-tenant <name>`). Revoke one without touching the
others (`remove-tenant`). Each project's server keeps its secret (encrypted); clients only get `turnCredential()` output.

Flow (your server does the rules and passes signals between the two people only):
1. caller: server creates the call → `ice` (STUN + `turnCredential`) → `peer.open()`
2. callee picks up → server tells the caller → caller `peer.offer()`
3. every `onSignal` → POST to your server → pushed to the other side → `peer.handle(signal)`
4. end/limit: server decides, both sides `peer.close()`

Browser: `new CallPeer({ rtc: { RTCPeerConnection, getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c) }, … })`.
React Native: `import { RTCPeerConnection, mediaDevices } from 'react-native-webrtc'` → same, with `mediaDevices.getUserMedia`.
