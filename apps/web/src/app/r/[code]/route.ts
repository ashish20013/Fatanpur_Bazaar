import { NextResponse, type NextRequest } from 'next/server';
import { api } from '@/lib/api';
import { SITE_URL } from '@/lib/env';

/**
 * v2 P8b (A43) — an invite link: /r/CODE. Counts the open (the API keeps only a keyed hash of the address), keeps
 * the code for 30 days in a first-party cookie the login form reads, and sends the visitor to the home page.
 * Nothing about the referrer is shown; a bad code just goes home.
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ code: string }> }): Promise<NextResponse> {
  const code = (await ctx.params).code.toUpperCase();
  const home = new URL('/', SITE_URL);
  if (!/^[A-Z2-9]{6,12}$/.test(code)) return NextResponse.redirect(home, 302);
  const r = await api<{ valid: boolean }>('/referrals/open', { method: 'POST', body: { code, source: 'WEB' } }).catch(() => ({ valid: false }));
  if (!r.valid) return NextResponse.redirect(home, 302);
  home.searchParams.set('invite', '1');
  const res = NextResponse.redirect(home, 302);
  res.cookies.set('fb_ref', code, { maxAge: 30 * 86400, sameSite: 'lax', secure: SITE_URL.startsWith('https'), path: '/' });
  res.headers.set('x-robots-tag', 'noindex');
  return res;
}
