// react-native-webrtc → the browser's own WebRTC (same API shape), so the app's call layer runs for real in the
// harness and can call the website. The native module itself is checked on the APK.
export const RTCPeerConnection = globalThis.RTCPeerConnection;
export const mediaDevices = globalThis.navigator?.mediaDevices;
