'use client';

import dynamic from 'next/dynamic';

/**
 * The contact buttons for pages that are part of EVERY route's bundle (the not-found boundary): loaded only in the
 * browser when such a page is actually shown, so the home page does not carry them (home JS budget).
 */
export const LazyContactLinks = dynamic(() => import('./ContactLinks').then((m) => m.ContactLinks), { ssr: false });
