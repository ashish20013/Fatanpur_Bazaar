'use client';

import { useState } from 'react';
import { call } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { Badge, buttonClass } from '../ui';
import { useAdminAction } from './admin-client';

const field = 'h-12 w-full rounded border border-line px-3 text-body';

export interface RulesRow {
  id: number;
  cod_enabled: number | null;
  buy_enabled?: number | null;
  eta_minutes: number | null;
  open_time: string | null;
  close_time: string | null;
}

/**
 * A53 / C61 + MASTER §6 — this product's own rules: COD, delivery time, opening hours and whether
 * customers may buy it at all ("पूछताछ करें" when off). Blank = the category / higher level decides.
 * The API existed since P2.5a; this is its screen (P3b).
 */
export function ProductRulesPanel({ lang, p }: { lang: Lang; p: RulesRow }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const a = useAdminAction();
  const [f, setF] = useState({
    cod: p.cod_enabled === null || p.cod_enabled === undefined ? '' : String(Number(p.cod_enabled)),
    buy: Number(p.buy_enabled ?? 1) === 1,
    eta: p.eta_minutes ? String(p.eta_minutes) : '',
    open: p.open_time ? p.open_time.slice(0, 5) : '',
    close: p.close_time ? p.close_time.slice(0, 5) : '',
  });
  return (
    <form
      className="space-y-3 rounded-xl border border-line bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void a.run('rules', () => call(`/admin/products/${p.id}/rules`, {
          method: 'PATCH',
          body: { codEnabled: f.cod === '' ? null : f.cod === '1', buyEnabled: f.buy, etaMinutes: f.eta ? Number(f.eta) : null, openTime: f.open || null, closeTime: f.close || null },
        }), t.staff.saved);
      }}
    >
      <h2 className="text-lg font-bold">{t.staff.productRules}</h2>
      <p className="text-sm text-ink-3">{t.staff.productRulesHelp}</p>
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-2 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-2 text-base text-em-800">{a.ok}</p> : null}
      <label className="flex min-h-12 items-center gap-2 text-base"><input type="checkbox" className="size-5" checked={f.buy} onChange={(e) => setF({ ...f, buy: e.target.checked })} />{t.staff.buyOnLabel}</label>
      <label className="grid gap-1 text-base">COD
        <select className={field} value={f.cod} onChange={(e) => setF({ ...f, cod: e.target.value })}>
          <option value="">{t.staff.codFromAbove}</option>
          <option value="1">{t.staff.codOnOpt}</option>
          <option value="0">{t.staff.codOffOpt}</option>
        </select>
      </label>
      <label className="grid gap-1 text-base">{t.staff.etaMin}<input inputMode="numeric" className={field} value={f.eta} onChange={(e) => setF({ ...f, eta: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-base">{t.staff.opensAt}<input type="time" className={field} value={f.open} onChange={(e) => setF({ ...f, open: e.target.value })} /></label>
        <label className="grid gap-1 text-base">{t.staff.closesAt}<input type="time" className={field} value={f.close} onChange={(e) => setF({ ...f, close: e.target.value })} /></label>
      </div>
      <button type="submit" disabled={a.busy !== null} className={buttonClass('primary', 'md')}>{t.common.save}</button>
    </form>
  );
}

export interface PackRow {
  id: number;
  labelHi: string | null;
  labelEn: string | null;
  unit: string;
  unitValue: string;
  price: string;
  stockQty: number;
  isActive: boolean;
}
export interface PacksData {
  base: { unit: string; unitValue: string; price: string; stockQty: number; itemType: string };
  variants: PackRow[];
}

/** A36 / C85 — the product's other pack sizes; the base pack is the product's own unit/price/stock. */
export function ProductPacks({ lang, productId, data }: { lang: Lang; productId: number; data: PacksData }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const a = useAdminAction();
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ unit: data.base.unit, unitValue: '', price: '', stockQty: '', labelHi: '', labelEn: '' });
  if (data.base.itemType !== 'PRODUCT') return null;
  const name = (v: { labelHi: string | null; labelEn: string | null; unit: string; unitValue: string }): string =>
    (lang === 'hi' ? v.labelHi || v.labelEn : v.labelEn || v.labelHi) || `${Number(v.unitValue)} ${v.unit}`;
  return (
    <section className="space-y-3 rounded-xl border border-line bg-card p-3">
      <h2 className="text-lg font-bold">{t.staff.packs}</h2>
      <p className="text-sm text-ink-3">{t.staff.packsHelp}</p>
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-2 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-2 text-base text-em-800">{a.ok}</p> : null}
      <ul className="grid gap-2">
        <li className="rounded border border-line p-2">
          <span className="font-semibold">{Number(data.base.unitValue)} {data.base.unit}</span> <Badge tone="ok">{t.staff.basePack}</Badge>
          <span className="block text-sm text-ink-3">{rupees(data.base.price)} · {t.staff.stock} {data.base.stockQty}</span>
        </li>
        {data.variants.map((v) => (
          <PackLine key={v.id} v={v} label={name(v)} lang={lang} onSave={(body, msg) => void a.run(`v${v.id}`, () => call(`/admin/variants/${v.id}`, { method: 'PATCH', body }), msg)} busy={a.busy !== null} />
        ))}
      </ul>
      <button type="button" onClick={() => setAdding((x) => !x)} className={buttonClass('secondary', 'sm')}>{t.staff.addPack}</button>
      {adding ? (
        <form
          className="grid grid-cols-2 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run('add', () => call(`/admin/products/${productId}/variants`, {
              method: 'POST',
              body: { unit: f.unit.trim(), unitValue: Number(f.unitValue), price: f.price.trim(), stockQty: Number(f.stockQty || 0), labelHi: f.labelHi.trim() || null, labelEn: f.labelEn.trim() || null },
            }), t.staff.saved).then((r) => {
              if (r) {
                setAdding(false);
                setF({ unit: data.base.unit, unitValue: '', price: '', stockQty: '', labelHi: '', labelEn: '' });
              }
            });
          }}
        >
          <label className="grid gap-1 text-base">{t.staff.unitValueLabel}<input required inputMode="decimal" pattern="\d{1,6}(\.\d{1,3})?" className={field} value={f.unitValue} onChange={(e) => setF({ ...f, unitValue: e.target.value })} /></label>
          <label className="grid gap-1 text-base">{t.staff.unitLabel}<input required maxLength={30} className={field} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></label>
          <label className="grid gap-1 text-base">{t.staff.price} (₹)<input required inputMode="decimal" pattern="\d{1,7}(\.\d{1,2})?" className={field} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          <label className="grid gap-1 text-base">{t.staff.stock}<input required inputMode="numeric" pattern="\d{1,6}" className={field} value={f.stockQty} onChange={(e) => setF({ ...f, stockQty: e.target.value })} /></label>
          <label className="col-span-2 grid gap-1 text-base">{t.staff.packLabelHi}<input maxLength={60} className={field} value={f.labelHi} onChange={(e) => setF({ ...f, labelHi: e.target.value })} /></label>
          <label className="col-span-2 grid gap-1 text-base">{t.staff.packLabelEn}<input maxLength={60} className={field} value={f.labelEn} onChange={(e) => setF({ ...f, labelEn: e.target.value })} /></label>
          <div className="col-span-2"><button type="submit" disabled={a.busy !== null} className={buttonClass('primary', 'md')}>{t.common.save}</button></div>
        </form>
      ) : null}
    </section>
  );
}

function PackLine({ v, label, lang, onSave, busy }: { v: PackRow; label: string; lang: Lang; onSave: (body: Record<string, unknown>, msg: string) => void; busy: boolean }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const [price, setPrice] = useState(v.price);
  const [stock, setStock] = useState(String(v.stockQty));
  const changed = price !== v.price || stock !== String(v.stockQty);
  return (
    <li className={`grid gap-2 rounded border border-line p-2 ${v.isActive ? '' : 'opacity-60'}`}>
      <span>
        <span className="font-semibold">{label}</span> {v.isActive ? null : <Badge tone="muted">{t.staff.packOff}</Badge>}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <input aria-label={t.staff.price} inputMode="decimal" className="h-10 w-24 rounded border border-line px-2 text-body" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, '').slice(0, 10))} />
        <input aria-label={t.staff.stock} inputMode="numeric" className="h-10 w-20 rounded border border-line px-2 text-body" value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button type="button" disabled={busy || !changed || stock === ''} onClick={() => onSave({ ...(price !== v.price ? { price } : {}), ...(stock !== String(v.stockQty) ? { stockQty: Number(stock) } : {}) }, t.staff.saved)} className={buttonClass('secondary', 'sm')}>{t.common.save}</button>
        <button type="button" disabled={busy} onClick={() => onSave({ isActive: !v.isActive }, t.staff.saved)} className={buttonClass('secondary', 'sm')}>{v.isActive ? t.staff.turnOff : t.staff.turnOn}</button>
      </span>
    </li>
  );
}
