import { NextResponse } from 'next/server';
import { getSettings } from '@/lib/data';

/**
 * v2 P8c (C151) — /.well-known/assetlinks.json (rewritten here). Android checks it when the app is installed: if the
 * app's signing fingerprint (Global Admin → Integrations → `android_cert_sha256`, from Play Console → App integrity)
 * is listed, https://fatanpurbazaar.com/r/CODE (and the other app paths) open straight in the app.
 * Fingerprints are public by design; an empty setting serves an empty list (links then stay in the browser).
 */
// read the panel value per request (settings fetch is itself cached 5 min) — never frozen at build time
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const settings = await getSettings().catch(() => null);
  const prints = String(settings?.raw.android_cert_sha256 ?? '')
    .split(',')
    .map((x) => x.trim().toUpperCase())
    .filter((x) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x));
  const body = prints.length
    ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.fatanpurbazaar.app', sha256_cert_fingerprints: prints } }]
    : [];
  return NextResponse.json(body, { headers: { 'cache-control': 'public, max-age=3600' } });
}
