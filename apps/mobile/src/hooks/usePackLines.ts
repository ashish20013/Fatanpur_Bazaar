import { useCallback } from 'react';
import { packName, packText, type VariantView } from '@fb/shared-types';
import { useLang, useUnitLabel } from '../store/lang';

/** C307 — a pack's own name, and its size on the line below unless the name says it already (same as the website). */
export function usePackLines(): (v: VariantView) => { title: string; size: string | null } {
  const { lang } = useLang();
  const unitOf = useUnitLabel();
  return useCallback(
    (v) => {
      const size = unitOf(null, v.displayUnit);
      const name = packName(v, lang === 'en' ? 'en' : 'hi');
      return { title: name ?? size, size: name && packText(name, size) !== name ? size : null };
    },
    [lang, unitOf],
  );
}
