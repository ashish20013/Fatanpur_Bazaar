import type { VariantView } from '@fb/shared-types';
import { packName, packText } from '@fb/shared-types/dist/offers';
import type { Lang } from '@/lib/i18n';

/** The server's ready label; built here only if an older cached page lacks it. */
export const packUnit = (v: VariantView): string => v.displayUnit ?? `${Number(v.unitValue)} ${v.unit}`;
/** C307 — its own name, and its size on the line below unless the name says it already. */
export function packLines(v: VariantView, lang: Lang): { title: string; size: string | null } {
  const size = packUnit(v);
  const name = packName(v, lang);
  return { title: name ?? size, size: name && packText(name, size) !== name ? size : null };
}
