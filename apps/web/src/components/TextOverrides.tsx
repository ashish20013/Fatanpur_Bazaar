'use client';

import type { ReactNode } from 'react';
import { setTextOverrides, type OverrideList } from '@/lib/i18n/overrides';

/**
 * Gives the browser the same text-override list the server used (A32), BEFORE any child renders —
 * it is set during this component's own render, which React runs before its children's.
 */
export function TextOverrides({ list, children }: { list: OverrideList | null; children: ReactNode }): ReactNode {
  setTextOverrides(list);
  return children;
}
