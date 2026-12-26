import { NextResponse, type NextRequest } from 'next/server';
import { api } from '@/lib/api';
import { getSettings } from '@/lib/data';
import { SITE_URL } from '@/lib/env';

/**
 * v2 P8b/P8c (A43) — an invite link: /r/CODE. Counts the open (the API keeps only a keyed hash of the address) and
 * keeps the code for 30 days in a first-party cookie the login form reads.
 *  • Android phone + Play Store link set → the invite page offers the app; the Play link carries `ref=CODE`, which
 *    the app reads once from the Install Referrer after install (C151).
 *  • Anything else → the home page. When the app is already installed and App Links are verified, Android opens
 *    the app before this ever runs.
 * Nothing about the referrer is shown; a bad code just goes home.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }): Promise<NextResponse> {
  const code = (await ctx.params).code.toUpperCase();
  const home = new URL('/', SITE_URL);
  if (!/^[A-Z2-9]{6,12}$/.test(code)) return NextResponse.redirect(home, 302);
  const r = await api<{ valid: boolean }>('/referrals/open', { method: 'POST', body: { code, source: 'WEB' } }).catch(() => ({ valid: false }));
  if (!r.valid) return NextResponse.redirect(home, 302);
  const android = /Android/i.test(req.headers.get('user-agent') ?? '');
  const play = android ? String((await getSettings().catch(() => null))?.raw.playstore_url ?? '') : '';
  const to = android && /^https:\/\/play\.google\.com\//.test(play) ? new URL(`/invite/${code}`, SITE_URL) : home;
  if (to === home) home.searchParams.set('invite', '1');
  const res = NextResponse.redirect(to, 302);
  res.cookies.set('fb_ref', code, { maxAge: 30 * 86400, sameSite: 'lax', secure: SITE_URL.startsWith('https'), path: '/' });
  res.headers.set('x-robots-tag', 'noindex');
  return res;
}
