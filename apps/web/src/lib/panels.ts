import { ROLE_HOME, roleWords, Role, type Work } from '@fb/shared-types';
import type { Lang } from './i18n';

export interface PanelLink {
  href: string;
  label: string;
  icon: string;
}

const ICON: Partial<Record<Role, string>> = { ADMIN: 'layout-dashboard', SUPERVISOR: 'clipboard-list', DELIVERY_BOY: 'motorbike', SELLER: 'building-store', WORKER: 'tool', DOCTOR: 'stethoscope' };

/** The panels this person can open, his main one first; empty for a customer. ⚠️ A link is not access: the API decides. */
export const panelsOf = (roles: readonly Role[] | null | undefined, lang: Lang): PanelLink[] =>
  (roles ?? []).filter((r) => r !== 'CUSTOMER').map((r) => ({ href: ROLE_HOME[r], label: roleWords[lang].works[r as Work], icon: ICON[r] ?? 'briefcase' }));

/** C292 — which of his roles a page belongs to; null on the shop's own pages. */
export function roleOfPath(path: string): Role | null {
  const first = `/${path.split('/')[1] ?? ''}`;
  return (Object.keys(ROLE_HOME) as Role[]).find((r) => r !== 'CUSTOMER' && ROLE_HOME[r] === first) ?? null;
}
