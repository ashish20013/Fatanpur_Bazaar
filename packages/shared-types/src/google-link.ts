/**
 * C188 (owner 26 Dec) — a place from a Google Maps link, and from nothing else. Only the link's own text is read: the
 * pin of the place first (!3d!4d), then a point given as the query, then the middle of the map (@).
 */
const MAP_HOST = /^(www\.|maps\.)?google\.(com|co\.in)$/;

/** https + a Google Maps address; a short link has to be followed first (server only). */
export function googleMapsUrl(raw: string): { url: URL; short: boolean } | null {
  const text = raw.trim().match(/https?:\/\/\S+/)?.[0]; // the Share button puts the place's name before the link
  if (!text || text.length > 2000) return null;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const h = u.hostname.toLowerCase();
  if (h === 'maps.app.goo.gl' || (h === 'goo.gl' && u.pathname.startsWith('/maps/'))) return { url: u, short: true };
  return MAP_HOST.test(h) && (h.startsWith('maps.') || u.pathname === '/maps' || u.pathname.startsWith('/maps/')) ? { url: u, short: false } : null;
}

const N = '(-?\\d{1,3}\\.\\d+)';
export function pointInMapsUrl(u: URL): { lat: number; lng: number } | null {
  let path = u.href;
  try {
    path = decodeURIComponent(u.href);
  } catch {
    // a broken % in the link: read it as it is
  }
  const pins = [...path.matchAll(new RegExp(`!3d${N}!4d${N}`, 'g'))];
  const pin = pins[pins.length - 1];
  const q = ['q', 'query', 'destination', 'll', 'daddr'].map((k) => u.searchParams.get(k)?.match(new RegExp(`^(?:loc:)?\\s*${N}\\s*,\\s*${N}\\s*$`))).find(Boolean);
  const m = pin ?? q ?? path.match(new RegExp(`/(?:search|place|dir/[^/]*)/${N},[+\\s]*${N}(?:[/?]|$)`)) ?? path.match(new RegExp(`@${N},${N}`));
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/**
 * C188 — the phone's own spot is not the delivery spot when the chosen village is somewhere else (ordering for a
 * relative): beyond this many km from the village's middle the customer places the pin himself.
 */
export const OTHER_VILLAGE_KM = 2.5;
export function inOtherVillage(phone: { lat: number; lng: number }, village: { lat?: number | null; lng?: number | null } | null): boolean {
  if (village?.lat == null || village.lng == null) return false;
  const y = (phone.lat - Number(village.lat)) * 110.6;
  const x = (phone.lng - Number(village.lng)) * 111.3 * Math.cos((phone.lat * Math.PI) / 180);
  return Math.hypot(x, y) > OTHER_VILLAGE_KM;
}
