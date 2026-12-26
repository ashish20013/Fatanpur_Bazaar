'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * C75 — the shop's contact for the whole site (root layout). Kept apart from ContactLinks so the home page
 * carries only this tiny provider; the buttons load with the sheets/pages that show them.
 */
export interface Contact {
  phone: string;
  whatsapp: string;
  email: string;
  /** P6c — customer care chat is on: the first way to reach the shop (no number needed). */
  chat?: boolean;
}
const Ctx = createContext<Contact>({ phone: '', whatsapp: '', email: '' });

export function ContactProvider({ value, children }: { value: Contact; children: ReactNode }): ReactNode {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useContact(): Contact {
  return useContext(Ctx);
}

