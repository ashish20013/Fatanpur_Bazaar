// Harness stand-in for react-native-image-picker: "picks" a small generated JPEG (a real image, so the API's
// sniff + re-encode path runs for real).
type Resp = { didCancel?: boolean; assets?: { uri: string; type: string; fileName: string; fileSize: number }[] };
async function makeJpeg(): Promise<Resp> {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 240;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c84';
  g.fillRect(0, 0, 320, 240);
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
