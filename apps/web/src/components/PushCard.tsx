'use client';

import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/i18n';
import { call, errText } from '@/lib/client';
import { buttonClass } from './ui';
import { pushPossible, subscribe, subscription } from '@/lib/webPush';

const T = {
  hi: {
    ask: 'वेबसाइट बंद हो तब भी नए ऑर्डर, कॉल और जवाब की सूचना यहाँ पाएँ।',
    on: 'सूचना चालू करें',
    isOn: 'इस ब्राउज़र पर सूचना चालू है।',
    test: 'जाँच करें',
    wait: (s: number) => `अब यह पेज बंद कर दें या छोटा कर दें — ${s} सेकंड में सूचना आएगी।`,
    blocked: 'इस ब्राउज़र में सूचना रोकी हुई है। पते के बगल वाले ताले को दबाएँ → Notifications → Allow।',
    none: 'सूचना नहीं भेजी जा सकी। पेज दोबारा खोलकर फिर कोशिश करें।',
    app: 'लॉक स्क्रीन पर पूरी घंटी सिर्फ़ मोबाइल ऐप में बजती है।',
  },
  en: {
    ask: 'Get new orders, calls and answers here even when the website is closed.',
    on: 'Switch notifications on',
    isOn: 'Notifications are on in this browser.',
    test: 'Test',
    wait: (s: number) => `Close or minimise this page now — the notification comes in ${s} seconds.`,
    blocked: 'This browser blocks notifications. Press the lock beside the address → Notifications → Allow.',
    none: 'The notification could not be sent. Open the page again and retry.',
    app: 'Only the mobile app rings on the lock screen.',
  },
};

/** Shown only where it can work: a browser that knows Web Push, and keys saved in the panel. `quiet` = nothing once it is on. */
export function PushCard({ lang, quiet = false }: { lang: Lang; quiet?: boolean }): React.ReactNode {
  const t = T[lang];
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<'ask' | 'on' | 'blocked' | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushPossible()) return;
    let live = true;
    void Promise.all([call<{ key: string | null }>('/notifications/vapid-public-key'), subscription()])
      .then(([k, s]) => {
        if (!live || !k.key) return;
        setKey(k.key);
        setState(Notification.permission === 'denied' ? 'blocked' : s && Notification.permission === 'granted' ? 'on' : 'ask');
        // the same browser, another person signed in: the address moves to him
        if (s) void call('/notifications/web-push', { method: 'POST', body: s.toJSON() }).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!key || !state || (quiet && state === 'on' && !note)) return null;

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setNote('');
    try {
      await work();
    } catch (e) {
      if (Notification.permission === 'denied') setState('blocked');
      else setNote(errText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  const on = (): Promise<void> =>
    run(async () => {
      const s = await subscribe(key);
      await call('/notifications/web-push', { method: 'POST', body: s.toJSON() });
      setState('on');
      setNote(t.isOn);
    });
  const test = (): Promise<void> =>
    run(async () => {
      const r = await call<{ browsers: number; delaySec: number }>('/notifications/test', { method: 'POST', body: { what: 'ORDER' } });
      setNote(r.browsers ? t.wait(r.delaySec) : t.none);
    });

  return (
    <section className="mb-4 rounded border border-line bg-card p-3" aria-live="polite">
      <p className="text-base text-ink-2">{note || (state === 'blocked' ? t.blocked : state === 'on' ? t.isOn : t.ask)}</p>
      {state === 'blocked' ? null : (
        <button type="button" className={`${buttonClass()} mt-2`} disabled={busy} onClick={() => void (state === 'on' ? test() : on())}>
          {state === 'on' ? t.test : t.on}
        </button>
      )}
      {quiet ? null : <p className="mt-2 text-sm text-ink-3">{t.app}</p>}
    </section>
  );
}
