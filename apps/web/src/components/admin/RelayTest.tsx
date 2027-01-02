'use client';

import { useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

const T = {
  hi: { test: 'कॉल सर्वर जाँचें', busy: 'जाँच रहे हैं…', none: 'कॉल सर्वर भरा नहीं है: दो अलग मोबाइल नेटवर्क के बीच कॉल अक्सर नहीं जुड़ेगी। ऊपर तीनों चीज़ें भरकर सहेजें।', ok: (ms: number) => `ठीक है — कॉल सर्वर से रास्ता बना (${ms} ms)।`, auth: 'सर्वर मिला, पर उसने मना किया: tenant का नाम या secret ग़लत है।', far: 'सर्वर तक पहुँच नहीं हुई: लिंक ग़लत है, सर्वर बंद है, या port बंद है।', nosupport: 'यह ब्राउज़र कॉल नहीं कर सकता — Chrome में जाँचें।' },
  en: { test: 'Test the call relay', busy: 'Testing…', none: 'No relay is set: calls between two different mobile networks will often not connect. Fill in the three fields above and save.', ok: (ms: number) => `Working — a path through the relay was made (${ms} ms).`, auth: 'The server answered but refused: the tenant name or the secret is wrong.', far: 'The server cannot be reached: wrong link, server down, or the port is closed.', nosupport: 'This browser cannot make calls — test in Chrome.' },
} as const;

/** Two ends in this page that may ONLY use the relay: if they meet, calls between two mobile networks can too. */
async function probe(ice: RTCIceServer[]): Promise<{ ms: number } | { code: number }> {
  const a = new RTCPeerConnection({ iceServers: ice, iceTransportPolicy: 'relay' });
  const b = new RTCPeerConnection({ iceServers: ice, iceTransportPolicy: 'relay' });
  const t0 = performance.now();
  let code = 0;
  try {
    return await new Promise((done) => {
      const stop = setTimeout(() => done({ code }), 12_000);
      for (const [x, y] of [[a, b], [b, a]] as const) {
        x.onicecandidate = (e) => void (e.candidate && y.addIceCandidate(e.candidate).catch(() => undefined));
        x.onicecandidateerror = (e) => {
          // 401 / 441 = refused; 701 (one address did not answer) is common and says little by itself
          if (e.errorCode < 700) code = e.errorCode;
        };
      }
      const ch = a.createDataChannel('test');
      ch.onopen = () => {
        clearTimeout(stop);
        done({ ms: Math.round(performance.now() - t0) });
      };
      void (async () => {
        await a.setLocalDescription();
        if (a.localDescription) await b.setRemoteDescription(a.localDescription);
        await b.setLocalDescription();
        if (b.localDescription) await a.setRemoteDescription(b.localDescription);
      })().catch(() => done({ code }));
    });
  } finally {
    a.close();
    b.close();
  }
}

/** v2 P12b (C173) — says in one press whether the saved call relay (TURN) really works. */
export function RelayTest({ lang }: { lang: Lang }): React.ReactNode {
  const t = T[lang];
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (): Promise<void> => {
    setBusy(true);
    setRes(null);
    try {
      const { ice } = await call<{ ice: RTCIceServer[] }>('/admin/call-relay');
      if (!ice.length) setRes({ ok: false, text: t.none });
      else if (typeof RTCPeerConnection === 'undefined') setRes({ ok: false, text: t.nosupport });
      else {
        const r = await probe(ice);
        setRes('ms' in r ? { ok: true, text: t.ok(r.ms) } : { ok: false, text: r.code ? `${t.auth} (${r.code})` : t.far });
      }
    } catch (e) {
      setRes({ ok: false, text: errText(e, lang) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={buttonClass('secondary', 'md')} disabled={busy} onClick={() => void run()}>{busy ? t.busy : t.test}</button>
      {res ? <p role="status" className={`text-base font-semibold ${res.ok ? 'text-em-700' : 'text-danger'}`}>{res.text}</p> : null}
    </div>
  );
}
