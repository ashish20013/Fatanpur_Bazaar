import type { Config } from 'tailwindcss';

import { color as c } from '@fb/shared-types';

/**
 * Colours come from packages/shared-types/src/design-tokens.ts — the one source shared with the app.
 * Hex here (not CSS vars) so Tailwind's opacity modifiers like `bg-em-900/40` work.
 * The old `g-*` / `a-*` names stay as aliases so existing screens keep compiling.
 */
const em = {
  950: c.em950, 900: c.em900, 800: c.em800, 700: c.em700, 600: c.em600,
  500: c.em500, 300: c.em300, 200: c.em200, 100: c.em100, 50: c.em50,
};
const au = {
  800: c.au800, 700: c.au700, 600: c.au600, 500: c.au500, 400: c.au400,
  300: c.au300, 200: c.au200, 100: c.au100, 50: c.au50,
};
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        em,
        g: em,
        au,
        a: { 700: au[800], 600: au[600], 100: au[100] },
        ink: { DEFAULT: c.ink, 2: c.ink2, 3: c.ink3 },
        paper: { DEFAULT: c.paper, 2: c.paper2 },
        surface: c.paper,
        card: c.card,
        band: c.band,
        line: { DEFAULT: c.line, 2: c.line2 },
        night: c.night,
        danger: c.danger,
        warn: c.warn,
        ok: c.ok,
        info: c.info,
      },
      borderRadius: { sm: 'var(--r-sm)', DEFAULT: 'var(--r)', lg: 'var(--r-lg)', full: 'var(--r-full)' },
      boxShadow: { 1: 'var(--sh-1)', 2: 'var(--sh-2)', 3: 'var(--sh-3)', gold: 'var(--sh-gold)' },
      spacing: { 4.5: '1.125rem', header: 'var(--header-h)', bottomnav: 'var(--bottomnav-h)' },
      maxWidth: { app: 'var(--maxw)' },
      fontFamily: {
        sans: ['Mukta', 'system-ui', 'Nirmala UI', 'Noto Sans Devanagari', 'sans-serif'],
        display: ['FB Display', 'Mukta', 'Georgia', 'serif'],
      },
      fontSize: {
        xs: ['0.75rem', { lineHeight: '1.4' }], // 12
        sm: ['0.8125rem', { lineHeight: '1.45' }], // 13
        base: ['0.875rem', { lineHeight: '1.6' }], // 14 — meta text only
        body: ['1rem', { lineHeight: '1.65' }], // 16 — body (never smaller on mobile)
        lg: ['1.125rem', { lineHeight: '1.4' }], // 18
        xl: ['1.25rem', { lineHeight: '1.3' }], // 20
        '2xl': ['1.5rem', { lineHeight: '1.25' }], // 24
        '3xl': ['1.875rem', { lineHeight: '1.2' }], // 30
        '4xl': ['2.25rem', { lineHeight: '1.15' }], // 36
      },
      transitionDuration: { DEFAULT: '150ms' },
    },
  },
  plugins: [],
};

export default config;
