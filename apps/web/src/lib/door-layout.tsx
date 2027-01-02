import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { doorOpen, type DoorKey } from '@fb/shared-types';
import { getSettings } from './data';

/** C241 — switched off for the website: the page does not exist here, whatever the app shows. */
export function doorLayout(key: DoorKey) {
  return async function DoorLayout({ children }: { children: ReactNode }): Promise<ReactNode> {
    if (!doorOpen(key, (await getSettings()).raw)) notFound();
    return children;
  };
}
