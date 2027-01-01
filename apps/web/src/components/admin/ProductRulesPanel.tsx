'use client';

import { useState } from 'react';
import { packName, packText } from '@fb/shared-types';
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
      className="space-y-3 rounded-lg border border-line bg-card p-3"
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

interface PackFields {
  labelHi: string | null;
  labelEn: string | null;
  unit: string;
  unitValue: string;
  price: string;
  stockQty: number;
}
export interface PackRow extends PackFields {
  id: number;
  isActive: boolean;
}
export interface PacksData {
  base: PackFields & { itemType: string };
  variants: PackRow[];
}

/** C307 — what staff read for a pack: its name and its size. */
export const packTitle = (v: PackFields, lang: Lang): string => packText(packName(v, lang), `${Number(v.unitValue)} ${v.unit}`);

/** A36 / C85 / C307 — the product's packs. The base pack is the product's own row, and is changed here like the rest. */
export function ProductPacks({ lang, productId, data }: { lang: Lang; productId: number; data: PacksData }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const a = useAdminAction();
  /** the pack being changed: its id, 'base', 'new', or none */
  const [open, setOpen] = useState<number | 'base' | 'new' | null>(null);
  if (data.base.itemType !== 'PRODUCT') return null;
  const save = (path: string, method: 'POST' | 'PATCH', body: Record<string, unknown>): void => void a.run('pack', () => call(path, { method, body }), t.staff.saved).then((r) => (r ? setOpen(null) : undefined));
  const row = (key: number | 'base', v: PackFields, badge: React.ReactNode, path: string, more?: React.ReactNode): React.ReactNode => (
    <li key={key} className="space-y-2 rounded border border-line p-2">
      <span className="block">
        <span className="font-semibold">{packTitle(v, lang)}</span> {badge}
        <span className="block text-sm text-ink-3">{rupees(v.price)} · {t.staff.stock} {v.stockQty}</span>
      </span>
      <span className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)} className={buttonClass('secondary', 'sm')}>{t.staff.editPack}</button>
        {more}
      </span>
      {open === key ? <PackForm key={`${v.price}/${v.stockQty}`} lang={lang} v={v} busy={a.busy !== null} onSave={(body) => save(path, 'PATCH', body)} /> : null}
    </li>
  );
  return (
    <section className="space-y-3 rounded-lg border border-line bg-card p-3">
      <h2 className="text-lg font-bold">{t.staff.packs}</h2>
      <p className="text-sm text-ink-3">{t.staff.packsHelp}</p>
      <ul className="grid gap-2">
        {row('base', data.base, <Badge tone="ok">{t.staff.basePack}</Badge>, `/admin/products/${productId}/base-pack`)}
        {data.variants.map((v) =>
          row(
            v.id,
            v,
            v.isActive ? null : <Badge tone="muted">{t.staff.packOff}</Badge>,
            `/admin/variants/${v.id}`,
            <button type="button" disabled={a.busy !== null} onClick={() => save(`/admin/variants/${v.id}`, 'PATCH', { isActive: !v.isActive })} className={buttonClass('secondary', 'sm')}>{v.isActive ? t.staff.turnOff : t.staff.turnOn}</button>,
          ),
        )}
      </ul>
      <button type="button" aria-expanded={open === 'new'} onClick={() => setOpen(open === 'new' ? null : 'new')} className={buttonClass('secondary', 'sm')}>{t.staff.addPack}</button>
      {open === 'new' ? <PackForm lang={lang} v={{ labelHi: '', labelEn: '', unit: data.base.unit, unitValue: '', price: '', stockQty: 0 }} isNew busy={a.busy !== null} onSave={(body) => save(`/admin/products/${productId}/variants`, 'POST', body)} /> : null}
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-2 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-2 text-base text-em-800">{a.ok}</p> : null}
    </section>
  );
}

/** Name, quantity, unit, price and stock of one pack. Only what was changed is sent, so a price nobody touched needs no permission. */
function PackForm({ lang, v, isNew = false, busy, onSave }: { lang: Lang; v: PackFields; isNew?: boolean; busy: boolean; onSave: (body: Record<string, unknown>) => void }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const was = { labelHi: v.labelHi ?? '', labelEn: v.labelEn ?? '', unit: v.unit, unitValue: v.unitValue && String(Number(v.unitValue)), price: v.price, stockQty: isNew ? '' : String(v.stockQty) };
  const [f, setF] = useState(was);
  const set = (k: keyof typeof was) => (e: React.ChangeEvent<HTMLInputElement>): void => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="grid grid-cols-2 items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const all = { labelHi: f.labelHi.trim() || null, labelEn: f.labelEn.trim() || null, unit: f.unit.trim(), unitValue: Number(f.unitValue), price: f.price.trim(), stockQty: Number(f.stockQty) };
        onSave(isNew ? all : Object.fromEntries(Object.entries(all).filter(([k]) => f[k as keyof typeof was] !== was[k as keyof typeof was])));
      }}
    >
      <label className="col-span-2 grid gap-1 text-base">{t.staff.packLabelHi}<input maxLength={60} className={field} value={f.labelHi} onChange={set('labelHi')} /></label>
      <label className="col-span-2 grid gap-1 text-base">{t.staff.packLabelEn}<input maxLength={60} className={field} value={f.labelEn} onChange={set('labelEn')} /></label>
      <label className="grid gap-1 text-base">{t.staff.unitValueLabel}<input required inputMode="decimal" pattern="\d{1,6}(\.\d{1,3})?" className={field} value={f.unitValue} onChange={set('unitValue')} /></label>
      <label className="grid gap-1 text-base">{t.staff.unitLabel}<input required maxLength={30} className={field} value={f.unit} onChange={set('unit')} /></label>
      <label className="grid gap-1 text-base">{t.staff.price} (₹)<input required inputMode="decimal" pattern="\d{1,7}(\.\d{1,2})?" className={field} value={f.price} onChange={set('price')} /></label>
      <label className="grid gap-1 text-base">{t.staff.stock}<input required inputMode="numeric" pattern="\d{1,6}" className={field} value={f.stockQty} onChange={set('stockQty')} /></label>
      <div className="col-span-2"><button type="submit" disabled={busy} className={buttonClass('primary', 'md')}>{t.common.save}</button></div>
    </form>
  );
}
