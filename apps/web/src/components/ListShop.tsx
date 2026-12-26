'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { chosen, pickRow, setRowQty, spokenMoney, startRows, undecided, type BulkAddResult, type ListOption, type ListParse, type ListRow } from '@fb/shared-types';
import { publishCart } from '@/lib/cart-bus';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { listShop as nsListShop } from '@/lib/i18n/ns/listShop';
import { bulk as nsBulk } from '@/lib/i18n/ns/bulk';
import { voiceGuide as nsVoiceGuide } from '@/lib/i18n/ns/voiceGuide';
import { listen, type Listening } from '@/lib/speech';
import { GuideBar } from './GuideBar';
import { Icon } from './icons';
import { PhotoList, type PhotoMode } from './PhotoList';
import { ProductVisual } from './ProductVisual';
import { buttonClass } from './ui';

/** v2 P11d — the same reading and checking for a big order: nothing goes to the cart, unknown goods stay in the list. */
export interface BulkMode {
  rows: ListRow[] | null;
  onRows: (r: ListRow[] | null) => void;
  onNext: () => void;
}

/** v2 P11b (C167, A45) — say or write a list → check what was understood → cart. Nothing goes in before the button. */
export function ListShop({ lang, voiceOn, guideOn, bulk, photo }: { lang: Lang; voiceOn: boolean; guideOn: boolean; bulk?: BulkMode; photo?: PhotoMode | null }): React.ReactNode {
  const { t, v, b } = pickNs(lang, { t: nsListShop, v: nsVoiceGuide, b: nsBulk });
  const router = useRouter();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<ListRow[] | null>(bulk?.rows ?? null);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [hearing, setHearing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const mic = useRef<Listening | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => mic.current?.abort(), []);
  useEffect(() => {
    if (rows) top.current?.focus();
  }, [rows === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => bulk?.onRows(rows), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (o: ListOption): string => (lang === 'hi' ? (o.nameHi ?? o.name) : o.name);
  const patch = (i: number, r: ListRow): void => setRows((rs) => rs && rs.map((x, k) => (k === i ? r : x)));

  // v2 P11e — a list customer care wrote joins what is already here; nothing he had is lost
  function fromPhoto(s: string): void {
    setText((x) => (x.trim() && !x.includes(s) ? `${x.trim()}\n${s}` : s).slice(0, 1000));
  }
  // opened from the notification while a checked list is kept: back to the box, where the photo's list goes in
  useEffect(() => {
    if (!photo?.id || !rows) return;
    setText(rows.filter((r) => !r.skip).map((r) => r.asked).join('\n'));
    setRows(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function speak(): void {
    setNote(null);
    setHearing('');
    mic.current = listen(lang, {
      text: setHearing,
      done: (s) => {
        setHearing(null);
        if (s) setText((x) => (x.trim() ? `${x.trim()}\n${s}` : s).slice(0, 1000));
      },
      problem: (p) => {
        setHearing(null);
        setNote(p === 'UNSUPPORTED' ? t.noVoice : p === 'DENIED' ? t.denied : t.nothingHeard);
      },
    });
    if (!mic.current) setHearing(null);
  }

  async function show(): Promise<void> {
    setBusy(true);
    setNote(null);
    setFailed([]);
    try {
      const r = await call<ListParse>('/shopping/parse', { method: 'POST', body: { text, bulk: bulk ? true : undefined } });
      if (r.lines.length) setRows(startRows(r.lines));
      else setNote(t.empty);
    } catch (e) {
      setNote(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  const sum = chosen(rows ?? []);
  const waiting = undecided(rows ?? []);
  async function add(): Promise<void> {
    setBusy(true);
    setNote(null);
    try {
      const r = await call<BulkAddResult>('/cart/items/bulk', { method: 'POST', body: { items: sum.items } });
      publishCart(r.cart);
      if (!r.failed.length) return router.push('/cart');
      const names = new Map((rows ?? []).flatMap((x) => x.options.map((o) => [o.productId, name(o)] as const)));
      setFailed(r.failed.map((f) => `${names.get(f.productId) ?? ''} — ${lang === 'hi' ? f.reason : f.reasonEn}`));
      setNote(t.added);
      router.refresh();
    } catch (e) {
      setNote(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  // v2 P11c — read back what was understood, so somebody who does not read can still check it
  const missing = (rows ?? []).filter((r) => !r.options.length && !r.skip).length;
  const readBack = [
    sum.count ? v.listCheck((rows ?? []).flatMap((r) => (r.pick === null ? [] : [v.listItem(name(r.options[r.pick]!), r.qty, r.options[r.pick]!.pack)])).join('। '), spokenMoney(sum.total, lang)) : '',
    waiting ? v.listLeft(waiting) : '',
    missing ? v.listMissing(missing) : '',
  ]
    .filter(Boolean)
    .join(' ');
  const guide = guideOn ? <GuideBar lang={lang} text={rows ? readBack : v.list} step={rows ? 'check' : 'write'} words={v} /> : null;

  if (!rows)
    return (
      <div className="space-y-3">
        {hearing === null ? guide : null}
        <p className="text-base text-ink-2">{t.intro}</p>
        <label className="block text-base font-semibold">
          {t.field}
          <textarea value={text} maxLength={1000} rows={6} onChange={(e) => setText(e.target.value)} className="mt-1 w-full rounded border border-line-2 bg-card p-3 text-lg font-normal" />
        </label>
        <p className="text-base text-ink-3">{t.example}</p>
        {voiceOn ? (
          hearing === null ? (
            <button type="button" className={buttonClass('secondary', 'lg', true)} onClick={speak}>
              <Icon name="microphone" size={22} /> {text.trim() ? t.speakMore : t.speak}
            </button>
          ) : (
            <div role="status" className="space-y-2 rounded border border-em-600 bg-card p-4 text-center">
              <p className="text-lg font-bold text-em-700">{t.listening}</p>
              <p className="min-h-7 text-lg" aria-live="polite">{hearing}</p>
              <button type="button" className={buttonClass('primary', 'lg', true)} onClick={() => mic.current?.stop()}>
                {t.stop}
              </button>
            </div>
          )
        ) : null}
        <button type="button" className={buttonClass('primary', 'lg', true)} disabled={busy || hearing !== null || text.trim().length < 2} onClick={() => void show()}>
          {t.show}
        </button>
        {note ? <p role="alert" className="text-base font-semibold text-danger">{note}</p> : null}
        {voiceOn ? <p className="text-sm text-ink-3">{t.voiceNote}</p> : null}
        {photo ? <PhotoList lang={lang} bulk={Boolean(bulk)} mode={photo} onText={fromPhoto} /> : null}
      </div>
    );

  return (
    <div className="space-y-3">
      {guide}
      <div className="flex items-center justify-between gap-2">
        <h2 ref={top} tabIndex={-1} className="text-lg font-bold outline-none">
          {t.check}
        </h2>
        <button type="button" className={buttonClass('ghost', 'md')} onClick={() => setRows(null)}>
          {t.edit}
        </button>
      </div>
      <ul className="space-y-2">
        {rows.map((r, i) => {
          const o = r.pick === null ? null : r.options[r.pick]!;
          const choosing = r.options.length > 0 && (open === i || (r.pick === null && !r.skip));
          return (
            <li key={i} className="fb-card space-y-2 p-3">
              <p className="text-base text-ink-3">{t.youSaid(r.asked)}</p>
              {o ? (
                <div className="flex items-center gap-3">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg">
                    <ProductVisual name={o.name} nameHi={o.nameHi} image={o.image} icon={o.icon} family={o.family} lang={lang} size="xs" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-semibold leading-tight">{name(o)}</p>
                    <p className="text-base text-ink-2">
                      {r.qty} × {o.pack} · <b className="fb-price">₹{((Math.round(Number(o.price) * 100) * r.qty) / 100).toFixed(2)}</b>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    {bulk ? null : (
                    <button type="button" aria-label={`${t.less} ${name(o)}`} disabled={r.qty <= 1} className="grid h-12 w-10 place-items-center text-2xl text-em-700 disabled:text-ink-3" onClick={() => patch(i, setRowQty(r, r.qty - 1))}>
                      −
                    </button>
                    )}
                    {bulk ? (
                      <input
                        aria-label={`${name(o)} — ${o.pack}`}
                        inputMode="numeric"
                        value={r.qty}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => patch(i, setRowQty(r, Number(e.target.value.replace(/\D/g, '').slice(0, 6)) || 1))}
                        className="h-12 w-16 rounded border border-line-2 bg-card text-center text-lg font-bold tabular-nums"
                      />
                    ) : (
                      <span className="w-6 text-center text-lg font-bold tabular-nums">{r.qty}</span>
                    )}
                    {bulk ? null : (
                    <button type="button" aria-label={`${t.more} ${name(o)}`} disabled={r.qty >= o.max} className="grid h-12 w-10 place-items-center text-2xl text-em-700 disabled:text-ink-3" onClick={() => patch(i, setRowQty(r, r.qty + 1))}>
                      +
                    </button>
                    )}
                  </div>
                </div>
              ) : null}
              {o?.approx ? <p className="text-base font-semibold text-warn">{t.approx}</p> : null}
              {!r.options.length ? (
                <div>
                  <p className="text-lg font-semibold">{bulk ? (r.skip ? b.removed : r.asked) : t.none}</p>
                  <p className="text-base text-ink-2">{bulk ? (r.skip ? '' : b.listNone) : t.noneHelp}</p>
                </div>
              ) : null}
              {choosing ? (
                <div role="group" aria-label={`${t.choose} ${r.asked}`} className="space-y-1">
                  <p className="text-base font-semibold">{t.choose}</p>
                  {r.options.map((x, k) => (
                    <button
                      key={`${x.productId}-${x.variantId ?? 0}`}
                      type="button"
                      disabled={!x.inStock}
                      aria-pressed={r.pick === k}
                      className={`flex min-h-12 w-full items-center justify-between gap-2 rounded border px-3 py-2 text-left text-base ${r.pick === k ? 'border-em-600 bg-em-50 font-bold' : 'border-line-2 bg-card'} disabled:text-ink-3`}
                      onClick={() => {
                        patch(i, pickRow(r, k));
                        setOpen(null);
                      }}
                    >
                      <span>
                        {name(x)} · {x.quantity} × {x.pack}
                      </span>
                      <span className="shrink-0">{x.inStock ? `₹${x.price}` : t.out}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {o && r.options.length > 1 && !choosing ? (
                  <button type="button" className={buttonClass('ghost', 'md')} onClick={() => setOpen(i)}>
                    {t.change}
                  </button>
                ) : null}
                {o ? (
                  <button
                    type="button"
                    className={buttonClass('ghost', 'md')}
                    onClick={() => {
                      patch(i, pickRow(r, null));
                      setOpen(null);
                    }}
                  >
                    {t.skip}
                  </button>
                ) : r.options.length && !choosing ? (
                  <button type="button" className={buttonClass('ghost', 'md')} onClick={() => setOpen(i)}>
                    {t.skipped} · {t.change}
                  </button>
                ) : null}
                {!r.options.length && bulk ? (
                  <button type="button" className={buttonClass('ghost', 'md')} onClick={() => patch(i, { ...r, skip: !r.skip })}>
                    {r.skip ? b.putBack : b.removeRow}
                  </button>
                ) : !r.options.length ? (
                  <Link href={`/khoj?q=${encodeURIComponent(r.asked.slice(0, 60))}`} prefetch={false} className={buttonClass('ghost', 'md')}>
                    {t.search}
                  </Link>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {waiting ? <p className="text-base font-semibold text-warn">{t.left(waiting)}</p> : null}
      {note ? <p role="alert" className="text-base font-semibold text-ink">{note}</p> : null}
      {bulk ? (
        <>
          <p className="text-base text-ink-2">{b.estNote}</p>
          <button type="button" className={buttonClass('primary', 'lg', true)} disabled={!sum.count && !missing} onClick={bulk.onNext}>
            {b.next(sum.count + missing, sum.total)}
          </button>
        </>
      ) : failed.length ? (
        <div className="rounded border border-danger p-3 text-base">
          <p className="font-semibold">{t.failed}</p>
          <ul>
            {failed.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <Link href="/cart" className={buttonClass('primary', 'lg', true)}>
            {t.toCart}
          </Link>
        </div>
      ) : (
        <button type="button" className={buttonClass('primary', 'lg', true)} disabled={busy || !sum.count} onClick={() => void add()}>
          {sum.count ? t.add(sum.count, sum.total) : t.nothingChosen}
        </button>
      )}
    </div>
  );
}
