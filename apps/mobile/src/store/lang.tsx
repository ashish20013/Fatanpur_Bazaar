import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { sayStamp } from '@fb/shared-types';
import { applyNamespaceOverrides, type TextOverride } from '@fb/shared-types';
import { api } from '../services/api';
import { getLang, getStaffLang, getTextOverridesCache, setLangPref, setStaffLangPref, setTextOverridesCache } from '../services/storage';
import { en as staffEn } from '../i18n/en';
import { formatUnit, unitInEnglish } from '../utils/format';
import { site, type SiteDict } from '../i18n/site';
import { siteEn } from '../i18n/siteEn';
import { hi } from '../i18n/hi';
import { appEn, type AppDict } from '../i18n/appEn';
import { onPull } from '../hooks/usePull';

export type Lang = 'hi' | 'en';

/** Hindi first — §19, and the website's own `DEFAULT_LANG`. */
export const DEFAULT_LANG: Lang = 'hi';

export function isLang(v: string | null | undefined): v is Lang {
  return v === 'hi' || v === 'en';
}

/**
 * The language as a plain module value, kept in step with the provider below.
 *
 * ⚠️ This exists for the code that is NOT a React component and so cannot use a hook —
 * `services/api.ts`, which has to turn an error code into a sentence the customer can read.
 * Components must use `useSite()` / `useT()`; reading this from a component would render the
 * old language until something else happened to re-render it.
 */
let current: Lang = DEFAULT_LANG;
export function currentLang(): Lang {
  return current;
}

interface LangState {
  lang: Lang;
  /** A32 — the owner's text overrides (Global Admin → "Text / शब्द"), merged by useSite(). */
  overrides: readonly TextOverride[];
  /** C28 — rider panel language; null until chosen (riders default to Hindi). */
  staffLang: Lang | null;
  setStaffLang: (l: Lang) => void;
  setLang: (l: Lang) => void;
  /** False until the stored preference has been read — the splash waits on this. */
  ready: boolean;
}

const Ctx = createContext<LangState>({ lang: DEFAULT_LANG, overrides: [], staffLang: null, setStaffLang: () => undefined, setLang: () => undefined, ready: true });

/**
 * One tap switches Hindi ⇄ English, everywhere, and it is remembered.
 *
 * The website does this with a cookie and a server re-render (`LangToggle` → `savePrefs` →
 * `router.refresh()`); an app has no server render to redo, so the chosen dictionary is state at
 * the top of the tree and every screen reads it through a hook. That is the whole reason the
 * switch "did not work" before: the screens imported the Hindi dictionary as a module constant,
 * so nothing they displayed could ever change.
 */
export function LanguageProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [lang, setLangState] = useState<Lang>(DEFAULT_LANG);
  const [ready, setReady] = useState(false);
  const [overrides, setOverrides] = useState<readonly TextOverride[]>([]);
  const [staffLang, setStaffLangState] = useState<Lang | null>(null);

  useEffect(() => {
    let live = true;
    void getStaffLang().then((v) => {
      if (live && isLang(v)) setStaffLangState(v);
    });
    return () => {
      live = false;
    };
  }, []);
  const setStaffLang = useCallback((l: Lang): void => {
    setStaffLangState(l);
    void setStaffLangPref(l);
  }, []);

  // A32: last saved copy first (offline start), then the live list. Never blocks the launch.
  useEffect(() => {
    let live = true;
    void getTextOverridesCache().then((raw) => {
      if (!live || !raw) return;
      try {
        const items = (JSON.parse(raw) as { items: TextOverride[] }).items ?? [];
        if (items.length) setOverrides(items);
      } catch {
        // a broken cache is ignored; the live list below replaces it
      }
    });
    const read = (): void =>
      void api
        .get<{ v: string; items: TextOverride[] }>('/content/i18n')
        .then((r) => {
          if (!live) return;
          // Only re-render the whole app when the list actually changed (usually it is empty).
          const items = r.items ?? [];
          setOverrides((prev) => (JSON.stringify(prev) === JSON.stringify(items) ? prev : items));
          void setTextOverridesCache(JSON.stringify(r));
        })
        .catch(() => undefined);
    read();
    const offPull = onPull(read);
    return () => {
      offPull();
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void getLang().then((stored) => {
      if (!live) return;
      if (isLang(stored)) {
        current = stored;
        setLangState(stored);
      }
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const setLang = useCallback((l: Lang): void => {
    current = l;
    setLangState(l);
    void setLangPref(l); // best effort — the switch has already happened on screen
  }, []);

  const value = useMemo<LangState>(() => ({ lang, overrides, staffLang, setStaffLang, setLang, ready }), [lang, overrides, staffLang, setStaffLang, setLang, ready]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLang(): LangState {
  return useContext(Ctx);
}

/** The website's dictionary in the chosen language (the strings fatanpurbazaar.com shows). */
export function useSite(): SiteDict {
  const { lang, overrides } = useContext(Ctx);
  return useMemo(() => {
    const base = lang === 'en' ? siteEn : site;
    if (!overrides.length) return base;
    const out = {} as Record<string, unknown>;
    for (const k of Object.keys(base) as (keyof SiteDict)[]) out[k] = applyNamespaceOverrides(base[k], k, lang, overrides);
    return out as SiteDict;
  }, [lang, overrides]);
}

/** The app-only dictionary in the chosen language (screens the website has no page for). */
export function useT(): AppDict {
  return useContext(Ctx).lang === 'en' ? appEn : hi;
}

/**
 * C28 (owner 10 Dec) — the rider panel speaks both languages, Hindi by default, with its own हिं / EN
 * switch (Dashboard). `hi.ts` and `en.ts` have the same keys, so a rider screen just takes this.
 */
export function useRiderDict(): AppDict | typeof staffEn {
  const { staffLang } = useContext(Ctx);
  return (staffLang ?? 'hi') === 'en' ? staffEn : hi;
}

/**
 * Admin and supervisor screens: English regardless of this switch — the website does the same
 * (`staffLang()` always returns 'en'). The owner asked for the panel in English, and a rider's
 * screen must not change wording under them because a family member flipped the shop to Hindi.
 */
export function staffDict(): AppDict {
  return appEn;
}

/**
 * Picks a product's, category's or village's own name in the reader's language.
 *
 * The chrome is not the only thing on the screen that has two languages: every product and
 * category in the catalogue carries both `name` and `nameHi`, and the website shows
 * `lang === 'hi' ? (nameHi ?? name) : name` (apps/web/src/components/product.tsx). Without this
 * the switch left a page of Devanagari item names under an English header, which is exactly the
 * half-translated screen it is supposed to avoid.
 *
 * Hindi falls back to the English name when a row has no Devanagari one; English never falls
 * back to Devanagari, because `name` is always present.
 */
export function useName(): (name: string, nameHi?: string | null) => string {
  const { lang } = useLang();
  return useCallback((name: string, nameHi?: string | null): string => (lang === 'hi' ? (nameHi ?? name) : name), [lang]);
}

/** An instant in the reader's language, IST: "28 दिसंबर · रात 1:03" (old phones have no Hindi in Intl). `day` = the date alone. */
export function useStamp(rider = false): (iso: string, day?: boolean) => string {
  const { lang, staffLang } = useContext(Ctx);
  const l = (rider ? (staffLang ?? 'hi') : lang) === 'en' ? 'en' : 'hi';
  return useCallback((iso: string, day = false): string => (day ? sayStamp(iso, l).split(' · ')[0]! : sayStamp(iso, l)), [l]);
}

/**
 * A pack size — "1 किलो" / "1 kg" — in the reader's language.
 *
 * The API sends the label already written out in Hindi, so English needs the one word mapped
 * back (see `unitInEnglish`). Going through a hook keeps that decision in one place instead of
 * every card doing its own thing with it.
 */
export function useUnitLabel(): (unitValue: string | number | null | undefined, unit: string | null | undefined) => string {
  const { lang } = useLang();
  return useCallback(
    (unitValue: string | number | null | undefined, unit: string | null | undefined): string => {
      const label = formatUnit(unitValue, unit);
      return lang === 'en' ? unitInEnglish(label) : label;
    },
    [lang],
  );
}
