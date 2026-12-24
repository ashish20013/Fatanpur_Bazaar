'use client';

import { useState } from 'react';
import type { GatewayTest } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

const T = {
  hi: {
    test: 'Cashfree जाँचें', busy: 'जाँच रहे हैं…', copy: 'कॉपी करें', copied: 'कॉपी हो गया',
    result: { OK: 'ठीक है — Cashfree ने आपकी कुंजियाँ मान लीं।', REFUSED: 'Cashfree ने मना किया: App ID या Secret ग़लत है, या TEST/PROD गलत चुना है (TEST की कुंजी PROD में नहीं चलती)।', NO_KEYS: 'पहले ऊपर App ID और Secret Key भरकर सहेजें।', UNREACHABLE: 'Cashfree तक पहुँच नहीं हुई — थोड़ी देर बाद जाँचें।', ERROR: 'Cashfree से अजीब जवाब आया — थोड़ी देर बाद जाँचें।' },
    mode: (m: string) => (m === 'PROD' ? 'असली भुगतान (PROD)' : 'टेस्ट (TEST) — असली पैसा नहीं कटता'),
    off: 'ऑनलाइन भुगतान अभी बंद है — कुंजियाँ ठीक हों तो ऊपर चालू करें।',
    hook: 'यह लिंक Cashfree → Developers → Webhooks में जोड़ें (Payment के सभी events):',
    last: (d: string) => `Cashfree का पिछला संदेश: ${d}`, never: 'Cashfree का कोई संदेश अभी तक नहीं आया।',
  },
  en: {
    test: 'Test Cashfree', busy: 'Testing…', copy: 'Copy', copied: 'Copied',
    result: { OK: 'Working — Cashfree accepted your keys.', REFUSED: 'Cashfree refused: wrong App ID or secret, or the wrong TEST / PROD choice (a TEST key does not work in PROD).', NO_KEYS: 'Fill in the App ID and the Secret Key above and save first.', UNREACHABLE: 'Cashfree cannot be reached — try again a little later.', ERROR: 'Cashfree gave an unexpected answer — try again a little later.' },
    mode: (m: string) => (m === 'PROD' ? 'Real payments (PROD)' : 'Test mode — no real money moves'),
    off: 'Online payment is switched off — turn it on above once the keys work.',
    hook: 'Add this link at Cashfree → Developers → Webhooks (all payment events):',
    last: (d: string) => `Last message from Cashfree: ${d}`, never: 'No message from Cashfree has arrived yet.',
  },
} as const;

/** v2 P13 (C182) — one press: do the saved keys work, which link goes to Cashfree, and has Cashfree reached us? */
export function GatewayTestBox({ lang }: { lang: Lang }): React.ReactNode {
  const t = T[lang];
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<GatewayTest | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const run = async (): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      setR(await call<GatewayTest>('/admin/payments/gateway-test', { method: 'POST', body: {} }));
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <button type="button" className={buttonClass('secondary', 'md')} disabled={busy} onClick={() => void run()}>{busy ? t.busy : t.test}</button>
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      {r ? (
        <div role="status" className="space-y-2 text-base">
          <p className={`font-semibold ${r.result === 'OK' ? 'text-em-700' : 'text-danger'}`}>{t.result[r.result]}</p>
          <p className="text-ink-2">{t.mode(r.mode)}{r.enabled ? '' : `. ${t.off}`}</p>
          <p className="text-ink-2">{t.hook}</p>
          <p className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-paper-2 px-2 py-1 text-sm">{r.webhookUrl}</code>
            <button type="button" onClick={() => void navigator.clipboard.writeText(r.webhookUrl).then(() => setCopied(true), () => undefined)} className={buttonClass('ghost', 'md')}>{copied ? t.copied : t.copy}</button>
          </p>
          <p className="text-ink-2">{r.lastWebhookAt ? t.last(new Date(r.lastWebhookAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })) : t.never}</p>
        </div>
      ) : null}
    </div>
  );
}
