import type { CareType } from '@fb/shared-types';

/** What kind of test it is, at a glance. Drawn here. */
export function CarePic({ type, size = 44 }: { type: CareType; size?: number }): React.ReactNode {
  const g = '#166B3C';
  const p: Record<CareType, React.ReactNode> = {
    LAB: (
      <>
        <path d="M17 6h14M20 6v28a4 4 0 0 0 8 0V6" fill="#fff" stroke="#5b6b73" strokeWidth="2.2" />
        <path d="M21 20h6v14a3 3 0 0 1-6 0z" fill="#c8342b" />
        <path d="M38 26c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8z" fill="#c8342b" />
      </>
    ),
    XRAY: (
      <>
        <rect x="8" y="5" width="32" height="38" rx="3" fill="#17324a" />
        <path d="M24 10v26M16 15q8 5 16 0M14 21q10 6 20 0M15 27q9 6 18 0" stroke="#dbe8ef" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </>
    ),
    ULTRASOUND: (
      <>
        <rect x="6" y="6" width="28" height="22" rx="3" fill="#24343d" />
        <path d="M20 10l9 13q-9 5-18 0z" fill="#8fa7b3" />
        <path d="M20 28v6M13 36h14" stroke="#5b6b73" strokeWidth="2.6" />
        <path d="M34 30q8-2 7 5l-3 7h-7z" fill={g} />
      </>
    ),
    CT: (
      <>
        <circle cx="27" cy="21" r="15" fill="#dbe8ef" stroke="#5b6b73" strokeWidth="2.2" />
        <circle cx="27" cy="21" r="7" fill="#fff" stroke="#5b6b73" strokeWidth="2" />
        <rect x="4" y="25" width="26" height="6" rx="3" fill={g} />
        <path d="M8 31v10M22 36v5" stroke="#5b6b73" strokeWidth="2.6" />
      </>
    ),
    MRI: (
      <>
        <rect x="14" y="6" width="28" height="30" rx="7" fill="#cfe3f3" stroke="#1d5d8f" strokeWidth="2" />
        <circle cx="28" cy="20" r="8" fill="#fff" stroke="#1d5d8f" strokeWidth="2" />
        <rect x="4" y="25" width="26" height="6" rx="3" fill="#1d5d8f" />
      </>
    ),
    ECG: (
      <>
        <rect x="5" y="10" width="38" height="28" rx="3" fill="#fff6f4" stroke="#e0a69f" strokeWidth="1.6" />
        <path d="M8 25h8l3-8 5 16 4-12 2 4h10" stroke="#c8342b" strokeWidth="2.4" fill="none" strokeLinejoin="round" />
      </>
    ),
    OPD: (
      <>
        <circle cx="24" cy="15" r="9" fill="#c98a5b" />
        <path d="M8 43c0-10 6-16 16-16s16 6 16 16z" fill="#fff" stroke="#5b6b73" strokeWidth="2" />
        <path d="M18 28v6a5 5 0 0 0 10 0v-6" fill="none" stroke={g} strokeWidth="2.4" />
        <circle cx="33" cy="37" r="2.6" fill={g} />
      </>
    ),
    OPERATION: (
      <>
        <circle cx="24" cy="12" r="9" fill="#f3d98a" stroke="#d79a1e" strokeWidth="2" />
        <path d="M6 30h36v6H6z" fill={g} />
        <path d="M10 36v8M38 36v8" stroke="#5b6b73" strokeWidth="3" />
        <path d="M12 26h16l4-3" stroke="#5b6b73" strokeWidth="2.6" fill="none" />
      </>
    ),
    BED: (
      <>
        <path d="M6 12v28M6 34h36v6M42 34v-6a6 6 0 0 0-6-6H20v12" fill="#cfe3f3" stroke="#1d5d8f" strokeWidth="2.6" />
        <circle cx="13" cy="26" r="4" fill="#c98a5b" />
      </>
    ),
    ICU: (
      <>
        <rect x="6" y="5" width="36" height="22" rx="3" fill="#0b1318" />
        <path d="M9 17h7l3-6 4 11 3-7 2 2h11" stroke="#52d08a" strokeWidth="2.2" fill="none" />
        <path d="M6 34h36v6H6z" fill="#cfe3f3" stroke="#1d5d8f" strokeWidth="2" />
      </>
    ),
    VENTILATOR: (
      <>
        <rect x="7" y="8" width="22" height="26" rx="3" fill="#dbe8ef" stroke="#5b6b73" strokeWidth="2" />
        <rect x="11" y="12" width="14" height="8" rx="1" fill="#0b1318" />
        <path d="M29 26c8 0 4 12 12 12" stroke={g} strokeWidth="3.4" fill="none" />
        <path d="M12 34v8M24 34v8" stroke="#5b6b73" strokeWidth="2.6" />
        <circle cx="41" cy="38" r="4" fill={g} />
      </>
    ),
    OTHER: (
      <>
        <rect x="10" y="7" width="28" height="35" rx="3" fill="#fff" stroke="#5b6b73" strokeWidth="2" />
        <rect x="18" y="4" width="12" height="7" rx="2" fill={g} />
        <path d="M16 20h16M16 27h16M16 34h10" stroke="#9aa7ad" strokeWidth="2.2" />
      </>
    ),
  };
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0 rounded bg-paper-2">
      {p[type]}
    </svg>
  );
}
/** "2026-12-28", counted from today in India */
export const istDay = (n: number): string => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
export const pill = (on: boolean): string => `min-h-11 rounded-full border px-4 text-base ${on ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`;
export const choice = (on: boolean): string => `flex min-h-12 items-center gap-3 rounded border px-3 py-2 text-base ${on ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`;
export const input = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body';
