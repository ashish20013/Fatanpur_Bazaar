'use client';

import { Fragment, useState } from 'react';
import { CATEGORY_VERTICALS, type CategoryVertical } from '@fb/shared-types';
import { call } from '@/lib/client';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { ColourArt, Icon } from '../icons';
import { SafeImg } from '../SafeImg';
import { Badge, EmptyState, buttonClass } from '../ui';
import { opt, upload, useAdminAction } from './admin-client';
import { Check, Field, Notice, PanelTitle, inputCls, textareaCls } from './form-kit';
import { TableWrap, Td, Th } from './table';
import { imageRuleHint } from '@fb/shared-types';
import { checkImageFile } from '@/lib/image-check';

/** Row exactly as GET /admin/categories returns it (raw columns + counts). */
export interface CategoryRow {
  id: number;
  parent_id: number | null;
  vertical: CategoryVertical;
  item_type: 'PRODUCT' | 'SERVICE';
  name: string;
  name_hi: string | null;
  slug: string;
  image_url: string | null;
  image_url_sm: string | null;
  icon: string | null;
  sort_order: number;
  is_active: 0 | 1;
  seo_title: string | null;
  seo_description: string | null;
  intro_html: string | null;
  parent_name: string | null;
  product_count: number | string;
  child_count: number | string;
  // A53 / C61 rule columns (NULL = from above)
  cod_enabled?: 0 | 1 | null;
  eta_minutes?: number | null;
  open_time?: string | null;
  close_time?: string | null;
  worker_booking?: number;
  doctor_booking?: number;
  /** v2 P12c — opens a feature's own page: no goods, no rules */
  feature_key?: string | null;
  join_role?: string | null;
  app_switch?: string | null;
}

interface CatForm {
  name: string;
  nameHi: string;
  parentId: string;
  vertical: CategoryVertical;
  itemType: 'PRODUCT' | 'SERVICE';
  icon: string;
  sortOrder: string;
  isActive: boolean;
  seoTitle: string;
  seoDescription: string;
  introHtml: string;
  /** A53 — '' = from above, '1' on, '0' off */
  cod: '' | '1' | '0';
  etaMinutes: string;
  openTime: string;
  closeTime: string;
  /** v2 P9c-2 — SERVICE only: bookings go to workers (paid first) */
  workerBooking: boolean;
  /** v2 P9d-1 — SERVICE only: doctors join from this page; consultations are booked here */
  doctorBooking: boolean;
  /** v2 P12c — '' = worked out */
  joinRole: string;
  appSwitch: string;
}

const EMPTY: CatForm = { name: '', nameHi: '', parentId: '', vertical: 'GROCERY', itemType: 'PRODUCT', icon: '', sortOrder: '0', isActive: true, seoTitle: '', seoDescription: '', introHtml: '', cod: '', etaMinutes: '', openTime: '', closeTime: '', workerBooking: false, doctorBooking: false, joinRole: '', appSwitch: '' };

/** A53 / C61 — the rule fields go to their own audited endpoint (blank = from above). */
function rulesBody(f: CatForm): Record<string, unknown> {
  return {
    codEnabled: f.cod === '' ? null : f.cod === '1',
    etaMinutes: f.etaMinutes.trim() ? Number(f.etaMinutes) : null,
    openTime: f.openTime || null,
    closeTime: f.closeTime || null,
  };
}

function fromRow(c: CategoryRow): CatForm {
  return {
    name: c.name,
    nameHi: c.name_hi ?? '',
    parentId: c.parent_id ? String(c.parent_id) : '',
    vertical: c.vertical,
    itemType: c.item_type,
    icon: c.icon ?? '',
    sortOrder: String(c.sort_order),
    isActive: c.is_active === 1,
    seoTitle: c.seo_title ?? '',
    seoDescription: c.seo_description ?? '',
    introHtml: c.intro_html ?? '',
    cod: c.cod_enabled === null || c.cod_enabled === undefined ? '' : c.cod_enabled === 1 ? '1' : '0',
    etaMinutes: c.eta_minutes ? String(c.eta_minutes) : '',
    openTime: c.open_time ? c.open_time.slice(0, 5) : '',
    closeTime: c.close_time ? c.close_time.slice(0, 5) : '',
    workerBooking: Number(c.worker_booking ?? 0) === 1,
    doctorBooking: Number(c.doctor_booking ?? 0) === 1,
    joinRole: c.join_role ?? '',
    appSwitch: c.app_switch ?? '',
  };
}

/** The API replaces every column on PUT, so the full form is always sent (blank → cleared). */
function toBody(f: CatForm): Record<string, unknown> {
  return {
    name: f.name.trim(),
    nameHi: opt(f.nameHi),
    parentId: f.parentId ? Number(f.parentId) : null,
    vertical: f.vertical,
    itemType: f.itemType,
    icon: opt(f.icon),
    sortOrder: Number(f.sortOrder) || 0,
    isActive: f.isActive,
    seoTitle: opt(f.seoTitle),
    seoDescription: opt(f.seoDescription),
    introHtml: opt(f.introHtml),
    workerBooking: f.itemType === 'SERVICE' && f.workerBooking,
    doctorBooking: f.itemType === 'SERVICE' && f.doctorBooking,
    joinRole: f.joinRole || null,
    appSwitch: f.appSwitch || null,
  };
}

const VERTICAL_LABEL: Record<CategoryVertical, string> = {
  VEGETABLES: 'Vegetables',
  FRUITS: 'Fruits',
  GROCERY: 'Grocery',
  PHARMACY: 'Pharmacy',
  AGRI_INPUT: 'Farming inputs',
  SERVICE: 'Services',
  OTHER: 'Other',
};

function CategoryForm({ initial, rows, selfId, slug, feature = null, busy, onSave, onCancel }: { initial: CatForm; rows: CategoryRow[]; selfId: number | null; slug?: string; feature?: string | null; busy: boolean; onSave: (f: CatForm) => void; onCancel: () => void }): React.ReactNode {
  const [f, setF] = useState<CatForm>(initial);
  const set = <K extends keyof CatForm>(k: K, v: CatForm[K]): void => setF((p) => ({ ...p, [k]: v }));
  // Two-level tree: only top-level categories can be parents, and never the category itself.
  const parents = rows.filter((r) => r.parent_id === null && r.id !== selfId && !r.feature_key);
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(f);
      }}
    >
      <Field label="Name (English)">
        <input required minLength={2} maxLength={120} value={f.name} onChange={(e) => set('name', e.target.value)} className={inputCls} />
      </Field>
      <Field label="Name (Hindi)">
        <input maxLength={120} value={f.nameHi} onChange={(e) => set('nameHi', e.target.value)} className={inputCls} lang="hi" />
      </Field>
      <Field label="Slug" hint={slug ? 'Set automatically from the name when the category is created.' : 'Generated from the English name on save.'}>
        <input value={slug ?? ''} readOnly disabled placeholder="auto" className={`${inputCls} font-mono`} />
      </Field>
      {feature ? null : (
        <>
      <Field label="Parent category">
        <select value={f.parentId} onChange={(e) => set('parentId', e.target.value)} className={inputCls}>
          <option value="">— None (top level) —</option>
          {parents.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} {p.name_hi ? `· ${p.name_hi}` : ''}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Vertical" hint="Switching a vertical off in Settings hides every category in it.">
        <select value={f.vertical} onChange={(e) => set('vertical', e.target.value as CategoryVertical)} className={inputCls}>
          {CATEGORY_VERTICALS.map((v) => (
            <option key={v} value={v}>
              {VERTICAL_LABEL[v]} ({v})
            </option>
          ))}
        </select>
      </Field>
      <Field label="Item type">
        <select value={f.itemType} onChange={(e) => set('itemType', e.target.value as CatForm['itemType'])} className={inputCls}>
          <option value="PRODUCT">Products</option>
          <option value="SERVICE">Services (booking)</option>
        </select>
      </Field>
        </>
      )}
      <Field label="Registration on this page" hint="Who can join from this category. Needs the applications feature on.">
        <select value={f.joinRole} onChange={(e) => set('joinRole', e.target.value)} className={inputCls}>
          <option value="">Automatic (goods → shop)</option>
          <option value="SELLER">Shop / seller</option>
          <option value="DELIVERY_BOY">Delivery boy / rider</option>
          <option value="WORKER">Worker</option>
          <option value="DOCTOR">Doctor</option>
          <option value="SCHOOL">School / coaching</option>
          <option value="CSC">CSC centre</option>
          <option value="NONE">Nobody</option>
        </select>
      </Field>
      <Field label="In the Android app" hint="The website is not touched. A health choice follows that switch in Features.">
        <select value={f.appSwitch} onChange={(e) => set('appSwitch', e.target.value)} className={inputCls}>
          <option value="">Shown</option>
          <option value="OFF">Not shown</option>
          <option value="doctor_app">With &quot;Video doctor&quot;</option>
          <option value="labs_app">With &quot;Test centres&quot;</option>
          <option value="hospital_app">With &quot;Hospitals&quot;</option>
          <option value="medstore_app">With &quot;Medical stores&quot;</option>
        </select>
      </Field>
      <Field label="Icon name" hint="Tabler icon name, e.g. carrot, apple, pill">
        <span className="flex items-center gap-2">
          <input maxLength={40} value={f.icon} onChange={(e) => set('icon', e.target.value.trim())} className={inputCls} />
          {f.icon ? <Icon name={f.icon} size={24} className="shrink-0 text-em-700" /> : null}
        </span>
      </Field>
      <Field label="Sort order" hint="Lower numbers show first">
        <input inputMode="numeric" value={f.sortOrder} onChange={(e) => set('sortOrder', e.target.value.replace(/[^\d-]/g, ''))} className={inputCls} />
      </Field>
      <Field label="SEO title">
        <input maxLength={180} value={f.seoTitle} onChange={(e) => set('seoTitle', e.target.value)} className={inputCls} />
      </Field>
      <Field label="SEO description">
        <input maxLength={320} value={f.seoDescription} onChange={(e) => set('seoDescription', e.target.value)} className={inputCls} />
      </Field>
      <Field label="Intro HTML" hint="Shown at the top of the category page. Unsafe tags are removed on save." wide>
        <textarea maxLength={20000} value={f.introHtml} onChange={(e) => set('introHtml', e.target.value)} className={`${textareaCls} font-mono text-sm`} />
      </Field>
      {feature ? null : (
        <>
      {/* A53 / C61 — rules for everything in this category (a product can still override) */}
      <Field label="Cash on delivery" hint="From above = the global switch decides.">
        <select value={f.cod} onChange={(e) => set('cod', e.target.value as CatForm['cod'])} className={inputCls}>
          <option value="">From above</option>
          <option value="1">On</option>
          <option value="0">Off (online payment only)</option>
        </select>
      </Field>
      <Field label="Delivery time (minutes)" hint="Blank = village time. The customer sees the longer one (e.g. building material 480).">
        <input inputMode="numeric" value={f.etaMinutes} onChange={(e) => set('etaMinutes', e.target.value.replace(/\D/g, ''))} className={inputCls} />
      </Field>
      <Field label="Shop opens (IST)" hint="Both blank = always open. Closed → “अभी दुकान बंद है — 8 बजे खुलेगी”.">
        <input type="time" value={f.openTime} onChange={(e) => set('openTime', e.target.value)} className={inputCls} />
      </Field>
      <Field label="Shop closes (IST)">
        <input type="time" value={f.closeTime} onChange={(e) => set('closeTime', e.target.value)} className={inputCls} />
      </Field>
        </>
      )}
      <Check label="Active (visible on the website)" checked={f.isActive} onChange={(v) => set('isActive', v)} />
      {f.itemType === 'SERVICE' && !feature ? (
        <>
          <Check label="Worker booking (mazdoor / karigar): paid first, offered to workers with this skill" checked={f.workerBooking} onChange={(v) => set('workerBooking', v)} />
          <Check label="Doctor consultation: doctors join from this page (needs the Doctor feature on)" checked={f.doctorBooking} onChange={(v) => set('doctorBooking', v)} />
        </>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
        <button type="button" onClick={onCancel} className={buttonClass('ghost', 'sm')}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className={buttonClass('primary', 'sm')}>
          {busy ? 'Saving…' : 'Save category'}
        </button>
      </div>
    </form>
  );
}

/** 40px preview of whatever the website will show for this category. */
function CategoryThumb({ c }: { c: CategoryRow }): React.ReactNode {
  const src = imageUrl(c.image_url_sm ?? c.image_url, PUBLIC_API_URL);
  const iconFallback = (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-paper-2 ring-1 ring-line">
      <ColourArt name={`cat-${c.slug}`} fallback={c.icon ?? 'category'} size={26} />
    </span>
  );
  if (src) {
    return <SafeImg src={src} alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-line" fallback={iconFallback} />;
  }
  return iconFallback;
}

function CategoryRowView({ c, onEdit, onDelete, onPhoto, onPhotoRemove, busy }: { c: CategoryRow; onEdit: () => void; onDelete: () => void; onPhoto: (f: File) => void; onPhotoRemove: () => void; busy: boolean }): React.ReactNode {
  return (
    <tr className={c.is_active ? '' : 'bg-paper/60'}>
      <Td>
        <span className={`flex items-center gap-2 ${c.parent_id ? 'pl-5' : ''}`}>
          <CategoryThumb c={c} />
          <span>
            <span className="block font-semibold">{c.name}</span>
            <span className="block text-sm text-ink-3" lang="hi">
              {c.name_hi ?? ''}
            </span>
          </span>
        </span>
      </Td>
      <Td className="font-mono text-sm">{c.slug}</Td>
      <Td>
        {c.app_switch === 'OFF' ? <Badge tone="muted">Not in the app</Badge> : null}
        <Badge tone={c.feature_key ? 'warn' : 'info'}>{c.feature_key ? 'Feature page' : VERTICAL_LABEL[c.vertical]}</Badge>
      </Td>
      <Td className="text-sm">{c.parent_name ?? '—'}</Td>
      <Td align="right">{Number(c.product_count)}</Td>
      <Td align="center">
        <Badge tone={c.is_active ? 'ok' : 'muted'}>{c.is_active ? 'On' : 'Off'}</Badge>
      </Td>
      <Td align="right">{c.sort_order}</Td>
      <Td align="right">
        <span className="inline-flex flex-wrap justify-end gap-1">
          <label className={`${buttonClass('secondary', 'sm')} cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
            <Icon name="photo" size={16} /> {c.image_url ? 'Replace' : 'Photo'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = ''; // so picking the same file twice still fires
                if (f) onPhoto(f);
              }}
              title={imageRuleHint('categories', 'en')}
            />
          </label>
          {c.image_url ? (
            <button type="button" disabled={busy} onClick={onPhotoRemove} className={buttonClass('ghost', 'sm')} aria-label={`Remove photo of ${c.name}`}>
              <Icon name="trash" size={16} className="text-danger" />
            </button>
          ) : null}
          <button type="button" onClick={onEdit} className={buttonClass('secondary', 'sm')} aria-label={`Edit ${c.name}`}>
            <Icon name="pencil" size={16} /> Edit
          </button>
          <button type="button" disabled={busy} onClick={onDelete} className={buttonClass('ghost', 'sm')} aria-label={`Delete ${c.name}`}>
            <Icon name="trash" size={16} className="text-danger" />
          </button>
        </span>
      </Td>
    </tr>
  );
}

/** Catalog tree admin. Delete = hard delete only when empty; otherwise the API switches it off. */
export function CategoriesAdmin({ rows }: { rows: CategoryRow[] }): React.ReactNode {
  const a = useAdminAction();
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);

  async function save(id: number | null, f: CatForm): Promise<void> {
    const r = await a.run(
      id ? `save-${id}` : 'create',
      async () => {
        const saved = await call<{ id: number }>(id ? `/admin/categories/${id}` : '/admin/categories', { method: id ? 'PUT' : 'POST', body: toBody(f) });
        if (!rows.find((r) => r.id === id)?.feature_key) await call(`/admin/categories/${id ?? saved.id}/rules`, { method: 'PATCH', body: rulesBody(f) });
        return saved;
      },
      id ? 'Category saved.' : 'Category created.',
    );
    if (r) {
      setAdding(false);
      setEditId(null);
    }
  }

  /**
   * The category's picture on the website. Squared and re-encoded by the API exactly like a
   * product shot, so the shopkeeper can use a straight phone photo here too.
   */
  async function setPhoto(c: CategoryRow, file: File): Promise<void> {
    // Measured in the browser before it is uploaded, so a phone photo that would be refused never
    // costs the shopkeeper a minute of 3G. The server checks the same rule and is what counts.
    const bad = await checkImageFile('categories', file);
    if (bad) return a.setErr(bad);
    const fd = new FormData();
    fd.append('file', file);
    await a.run(`photo-${c.id}`, () => upload(`/admin/categories/${c.id}/image`, fd), `Photo set for "${c.name}".`);
  }

  async function removePhoto(c: CategoryRow): Promise<void> {
    if (!window.confirm(`Remove the photo of "${c.name}"? The drawn picture comes back.`)) return;
    await a.run(`photo-${c.id}`, () => call<{ ok: true }>(`/admin/categories/${c.id}/image`, { method: 'DELETE' }), `Photo removed from "${c.name}".`);
  }

  async function remove(c: CategoryRow): Promise<void> {
    const n = Number(c.product_count) + Number(c.child_count);
    const msg = c.feature_key ? `"${c.name}" opens a feature page. It will be switched OFF here (rail, menu, footer); the feature itself stays as it is. Continue?` : n > 0 ? `"${c.name}" still has ${c.product_count} product(s) and ${c.child_count} sub-categories. It will be switched OFF instead of deleted. Continue?` : `Delete "${c.name}" permanently?`;
    if (!window.confirm(msg)) return;
    await a.run(`del-${c.id}`, () => call<{ deleted: boolean; deactivated: boolean }>(`/admin/categories/${c.id}`, { method: 'DELETE' }), (r) => (r.deleted ? `"${c.name}" was deleted.` : `"${c.name}" was switched OFF, not deleted.`));
  }

  return (
    <div className="space-y-4">
      <PanelTitle
        action={
          <button type="button" onClick={() => setAdding(!adding)} className={buttonClass(adding ? 'ghost' : 'primary', 'sm')}>
            <Icon name={adding ? 'x' : 'plus'} size={18} /> {adding ? 'Close' : 'New category'}
          </button>
        }
      >
        {rows.length} categories
      </PanelTitle>
      <Notice err={a.err} ok={a.ok} />
      {adding ? (
        <div className="fb-card p-4">
          <CategoryForm initial={EMPTY} rows={rows} selfId={null} busy={a.busy === 'create'} onSave={(f) => void save(null, f)} onCancel={() => setAdding(false)} />
        </div>
      ) : null}
      {rows.length ? (
        <TableWrap>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Slug</Th>
              <Th>Vertical</Th>
              <Th>Parent</Th>
              <Th align="right">Products</Th>
              <Th align="center">Active</Th>
              <Th align="right">Sort</Th>
              <Th align="right">Actions</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <Fragment key={c.id}>
                <CategoryRowView
                  c={c}
                  busy={a.busy === `del-${c.id}` || a.busy === `photo-${c.id}`}
                  onEdit={() => setEditId(editId === c.id ? null : c.id)}
                  onDelete={() => void remove(c)}
                  onPhoto={(f) => void setPhoto(c, f)}
                  onPhotoRemove={() => void removePhoto(c)}
                />
                {editId === c.id ? (
                  <tr>
                    <td colSpan={8} className="border-b border-line bg-paper/50 p-4">
                      <CategoryForm initial={fromRow(c)} rows={rows} selfId={c.id} slug={c.slug} feature={c.feature_key} busy={a.busy === `save-${c.id}`} onSave={(f) => void save(c.id, f)} onCancel={() => setEditId(null)} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </TableWrap>
      ) : (
        <div className="fb-card">
          <EmptyState icon="category" title="No categories yet" body="Create the first category to start listing products." />
        </div>
      )}
    </div>
  );
}
