import { isFeatureOn } from '@fb/shared-types';
import type { PhotoMode } from '@/components/PhotoList';

/** v2 P11e — what the list screens need to know about photos; null when the feature is off. */
export function photoMode(raw: Record<string, string | null>, signedIn: boolean, id: string | undefined): PhotoMode | null {
  if (!isFeatureOn(raw, 'list_photo')) return null;
  return { signedIn, id: /^\d{1,12}$/.test(id ?? '') ? Number(id) : null, minutes: Number(raw.list_photo_minutes) || 30, days: Number(raw.list_photo_days) || 30 };
}
