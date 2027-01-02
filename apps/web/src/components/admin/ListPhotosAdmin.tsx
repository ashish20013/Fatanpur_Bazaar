'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ListParse, ListPhotoView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { bffFile } from '../KycDocs';
import { buttonClass } from '../ui';

const TABS = ['NEW', 'READY', 'CLOSED'] as const;

/** v2 P11e (C170) — customer care write down what a customer's list photo says; "Check" shows what the shop makes of it. */
export function ListPhotosAdmin({ rows, status, base }: { rows: ListPhotoView[]; status: string; base: string }): React.ReactNode {
  const router = useRouter();
  const [text, setText] = useState<Record<number, string>>({});
  const [shown, setShown] = useState<Record<number, boolean>>({});
  const [seen, setSeen] = useState<Record<number, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const run = async (f: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await f();
    } catch (e) {
      setErr(errText(e, 'en'));
    } finally {
      setBusy(false);
    }
  };
  const check = (p: ListPhotoView): Promise<void> =>
    run(async () => {
      const r = await call<ListParse>('/shopping/parse', { method: 'POST', body: { text: text[p.id], bulk: p.bulk || undefined } });
      setSeen((s) => ({ ...s, [p.id]: r.lines.map((l) => `${l.asked} → ${l.options.length ? l.options.slice(0, 3).map((o) => o.name).join(' / ') : 'not in the shop'}`) }));
    });
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-x-1 border-b border-line">
        {TABS.map((f) => (
          <Link key={f} href={`${base}?status=${f}`} role="tab" aria-selected={status === f} className={`-mb-px flex h-11 items-center border-b-2 px-3 text-base font-semibold no-underline ${status === f ? 'border-em-700 text-em-800' : 'border-transparent text-ink-2'}`}>
            {f === 'NEW' ? 'Waiting' : f === 'READY' ? 'Answered' : 'Closed'}
          </Link>
        ))}
      </div>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {ok ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{ok}</p> : null}
      {rows.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">Nothing here.</p> : null}
      <ul className="space-y-3">
        {rows.map((p) => (
          <li key={p.id} className="fb-card space-y-3 p-4">
            <p className="flex flex-wrap justify-between gap-2 text-base">
              <b>
                #{p.id} · {p.userName ?? 'Customer'} {p.bulk ? '· big order' : ''}
              </b>
              <span className="text-ink-3">{new Date(p.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}</span>
            </p>
            {!p.photoUrl ? (
              <p className="text-base text-ink-3">Photo deleted.</p>
            ) : shown[p.id] ? (
              // a private, ten-minute picture through the BFF: next/image cannot fetch it
              // eslint-disable-next-line @next/next/no-img-element
              <img src={bffFile(p.photoUrl)} alt={`List photo ${p.id}`} className="max-h-[70vh] w-full rounded border border-line object-contain" onError={() => setErr('The photo link has expired — reload the page.')} />
            ) : (
              <button type="button" className={buttonClass('secondary', 'md')} onClick={() => setShown((s) => ({ ...s, [p.id]: true }))}>
                Show photo (recorded)
              </button>
            )}
            {p.status === 'NEW' ? (
              <>
                <label className="block text-base font-semibold">
                  What the list says — one item per line
                  <textarea rows={8} maxLength={1000} value={text[p.id] ?? ''} onChange={(e) => setText((x) => ({ ...x, [p.id]: e.target.value }))} placeholder={'आलू 2 किलो\nप्याज 1 किलो'} className="mt-1 w-full rounded border border-line-2 bg-card p-3 text-base font-normal" />
                </label>
                {seen[p.id] ? (
                  <ul className="list-disc pl-5 text-base text-ink-2">
                    {seen[p.id]!.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || (text[p.id] ?? '').trim().length < 2} className={buttonClass('primary', 'md')} onClick={() => void run(async () => { await call(`/admin/list-photos/${p.id}/reply`, { method: 'POST', body: { text: text[p.id] } }); setOk(`Sent to the customer — #${p.id}`); router.refresh(); })}>
                    Send to customer
                  </button>
                  <button type="button" disabled={busy || (text[p.id] ?? '').trim().length < 2} className={buttonClass('secondary', 'md')} onClick={() => void check(p)}>
                    Check
                  </button>
                  <button type="button" disabled={busy} className={buttonClass('ghost', 'md')} onClick={() => void run(async () => { await call(`/admin/list-photos/${p.id}/close`, { method: 'POST', body: { reason: 'फ़ोटो साफ़ नहीं है — रोशनी में दोबारा खींचकर भेजें' } }); setOk(`Closed — #${p.id}`); router.refresh(); })}>
                    Not readable
                  </button>
                </div>
              </>
            ) : (
              <p className="whitespace-pre-line text-base">{p.text ?? p.reason ?? '—'}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
