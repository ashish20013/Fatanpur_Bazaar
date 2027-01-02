// Harness stand-in for react-native-image-picker: "picks" a small generated JPEG (a real image, so the API's
// sniff + re-encode path runs for real).
type Resp = { didCancel?: boolean; assets?: { uri: string; type: string; fileName: string; fileSize: number }[] };
// `__FB_PHOTO__ = [900, 1200]` picks one big enough for goods and services (they need 600 px).
async function makeJpeg(): Promise<Resp> {
  const c = document.createElement('canvas');
  const [w, h] = (globalThis as { __FB_PHOTO__?: [number, number] }).__FB_PHOTO__ ?? [320, 240];
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c84';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff';
  g.fillText('shop', 140, 120);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.8));
  return { assets: [{ uri: URL.createObjectURL(blob), type: 'image/jpeg', fileName: 'shop.jpg', fileSize: blob.size }] };
}
export function launchImageLibrary(): Promise<Resp> {
  return makeJpeg();
}
export function launchCamera(): Promise<Resp> {
  return makeJpeg();
}
