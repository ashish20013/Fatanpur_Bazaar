import { lockWords } from '@fb/shared-types/dist/accounts';
import type { MfaSetup } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

/** Scan, or type the secret by hand. Shown at login (lock compulsory) and in the panel. */
export function LockQr({ lang, setup }: { lang: Lang; setup: MfaSetup }): React.ReactNode {
  const t = lockWords[lang];
  return (
    <div className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-base">
        {t.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture made on the spot, nothing to optimise */}
      <img src={`data:image/svg+xml;utf8,${encodeURIComponent(setup.qrSvg)}`} alt="QR" width={200} height={200} className="border border-line" />
      <p className="text-sm text-ink-2">
        {t.byHand}: <code className="select-all break-all font-semibold text-ink">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
      </p>
    </div>
  );
}

export function PaperCodes({ lang, codes, onKept, label }: { lang: Lang; codes: string[]; onKept: () => void; label?: string }): React.ReactNode {
  const t = lockWords[lang];
  return (
    <div className="space-y-3">
      <h2 className="text-lg">{t.paper}</h2>
      <p className="text-base">{t.paperNote}</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 border-y border-line py-3 font-mono text-lg tabular-nums">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <button type="button" onClick={onKept} className={buttonClass('primary', 'md')}>
        {label ?? t.paperKept}
      </button>
    </div>
  );
}
