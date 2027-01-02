'use client';

import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/i18n';

/**
 * A53 — "अभी दुकान बंद है — 8 बजे खुलेगी" under a product whose shop is shut right now.
 * Worked out in the browser after mount: product cards are cached pages, so the server cannot
 * know whether it is open at the moment the customer looks. Same rule as shared-types `inWindow`
 * (IST, a window may cross midnight, a day belongs to the day it started); kept local so the home
 * bundle does not pull the whole shared-types package. The server checks again at checkout.
 */
type Hours = { start: string; end: string; daysMask: number | null };

const min = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const dayOn = (mask: number | null, d: number): boolean => ((mask ?? 127) & (1 << d)) !== 0;

export function isOpenNow(h: Hours, at: Date = new Date()): boolean {
  const ist = new Date(at.getTime() + 330 * 60_000);
  const day = ist.getUTCDay();
  const m = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const s = min(h.start);
  const e = min(h.end);
  if (s === e) return true;
  if (s < e) return dayOn(h.daysMask, day) && m >= s && m < e;
  if (m >= s) return dayOn(h.daysMask, day);
  return m < e && dayOn(h.daysMask, (day + 6) % 7);
}

export function ShopClosedNote({ hours, lang }: { hours: Hours; lang: Lang }): React.ReactNode {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    setClosed(!isOpenNow(hours));
  }, [hours]);
  if (!closed) return null;
  return <p className="fb-pcard-closed">{lang === 'hi' ? `अभी दुकान बंद है — ${hours.start} बजे खुलेगी` : `Shop closed now — opens at ${hours.start}`}</p>;
}
