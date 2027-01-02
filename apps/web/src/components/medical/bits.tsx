import { sayWhen, type MedForm } from '@fb/shared-types';

/** What kind of medicine it is, at a glance. Drawn here; never a company's pack. */
export function MedPic({ form, size = 48 }: { form: MedForm; size?: number }): React.ReactNode {
  const g = '#166B3C';
  const p: Record<MedForm, React.ReactNode> = {
    TABLET: (
      <>
        <rect x="6" y="10" width="36" height="28" rx="5" fill="#d7dfe2" />
        {[15, 24, 33].map((x) => [18, 30].map((y) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="3.6" ry="4.4" fill={y === 18 ? '#e9836f' : '#f3c14b'} />))}
      </>
    ),
    SYRUP: (
      <>
        <rect x="18" y="5" width="12" height="8" rx="2" fill={g} />
        <path d="M19 13h10v4c5 2 6 5 6 9v13a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V26c0-4 1-7 6-9z" fill="#8a4b1f" />
        <rect x="13" y="26" width="22" height="10" fill="#fffaf0" />
      </>
    ),
    CREAM: (
      <>
        <path d="M10 8h28l-4 28H14z" fill="#e8f3ec" stroke={g} strokeWidth="1.5" />
        <path d="M13 18h22l-1 8H14z" fill="#7cc29a" />
        <rect x="16" y="37" width="16" height="7" rx="2" fill={g} />
      </>
    ),
    DROPS: (
      <>
        <path d="M21 4h6l2 12H19z" fill={g} />
        <rect x="14" y="16" width="20" height="28" rx="5" fill="#cfe3f3" />
        <path d="M24 23c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8z" fill="#1d5d8f" />
      </>
    ),
    INJECTION: (
      <g transform="rotate(45 24 24)">
        <rect x="19" y="10" width="10" height="24" rx="2" fill="#dbe8ef" stroke="#1d5d8f" strokeWidth="1.5" />
        <rect x="20" y="20" width="8" height="13" fill="#7fb3d5" />
        <path d="M24 34v10M24 10V4M19 4h10" stroke="#5b6b73" strokeWidth="2.4" />
      </g>
    ),
    POWDER: (
      <>
        <rect x="11" y="6" width="26" height="37" rx="3" fill="#fbeecb" stroke="#d79a1e" strokeWidth="1.5" />
        <path d="M11 13h26" stroke="#d79a1e" strokeWidth="1.5" strokeDasharray="3 2" />
        <circle cx="24" cy="28" r="7" fill="#e9b949" />
      </>
    ),
    ITEM: (
      <g transform="rotate(-35 24 24)">
        <rect x="5" y="16" width="38" height="16" rx="8" fill="#eec39a" />
        <rect x="17" y="16" width="14" height="16" fill="#f8e3cd" />
      </g>
    ),
  };
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0 rounded bg-paper-2">
      {p[form]}
    </svg>
  );
}

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
/** Month and year as printed on a pack: two plain selects, because a month input is missing on many phones. `value`: "2027-08" */
export function MonthPick({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }): React.ReactNode {
  const [y = '', m = ''] = value.split('-');
  const from = new Date().getFullYear();
  const cls = 'h-12 w-full rounded border border-line-2 bg-card px-2 text-body tabular-nums';
  return (
    <fieldset className="text-base">
      <legend>{label}</legend>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <select aria-label={`${label} MM`} className={cls} value={m} onChange={(e) => onChange(`${y}-${e.target.value}`)}>
          <option value="">MM</option>
          {MONTHS.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select aria-label={`${label} YYYY`} className={cls} value={y} onChange={(e) => onChange(`${e.target.value}-${m}`)}>
          <option value="">YYYY</option>
          {Array.from({ length: 8 }, (_, i) => String(from + i)).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
    </fieldset>
  );
}
export const istWhen = (iso: string, lang: 'hi' | 'en'): string => {
  const d = new Date(Date.parse(iso) + 330 * 60_000).toISOString();
  return sayWhen(d.slice(0, 10), d.slice(11, 16), lang);
};
export const monthOk = (v: string): boolean => /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
/** "2027-08" → "08/2027", as on the pack */
export const mmYyyy = (v: string): string => `${v.slice(5, 7)}/${v.slice(0, 4)}`;
/** 22 → "22", 182.5 → "182.50" */
export const rs = (v: string | number): string => (Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(2));
