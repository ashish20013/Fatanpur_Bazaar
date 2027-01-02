import React, { useCallback, useEffect, useState } from 'react';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Card, Check, Chips, Empty, Field, Pill, Row } from '../../components/admin/AdminKit';

type JoinChoice = 'SELLER' | 'DELIVERY_BOY' | 'WORKER' | 'DOCTOR' | 'SCHOOL' | 'CSC' | 'NONE';

export interface CategoryRow {
  id: number; parent_id: number | null; vertical: string; item_type: 'PRODUCT' | 'SERVICE';
  name: string; name_hi: string | null; slug: string; image_url: string | null;
  icon: string | null; sort_order: number; is_active: 0 | 1;
  seo_title?: string | null; seo_description?: string | null; intro_html?: string | null; feature_key?: string | null; join_role?: JoinChoice | null; app_switch?: string | null;
  parent_name: string | null; product_count: number | string; child_count: number | string;
}

/**
 * Categories (GET /admin/categories). Switching one off removes it and its goods from the
 * shop everywhere at once — rail, home, search, sitemap — so it is the one control here.
 * Renaming, re-ordering and artwork stay on the website, where the tree is visible at a glance.
 */
export default function AdminCategoriesScreen(): React.JSX.Element {
  const [rows, setRows] = useState<CategoryRow[] | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try { setRows(await api.get<CategoryRow[]>('/admin/categories')); }
    catch (e) { setErr(errText(e, true)); }
  }, [setErr]);

  useEffect(() => { void load(); }, [load]);

  /**
   * ⚠️ PUT /admin/categories/:id validates a WHOLE category (CategorySchema: name and vertical
   * are required). `{ isActive }` alone was a 422 and the switch did nothing, so the whole row
   * goes back with the one flag changed.
   */
  const setActive = (c: CategoryRow, next: boolean, workerBooking?: boolean, doctorBooking?: boolean, joinRole?: JoinChoice | null, appSwitch?: string | null): void => {
    const body = {
      name: c.name,
      nameHi: c.name_hi ?? undefined,
      parentId: c.parent_id,
      vertical: c.vertical as 'VEGETABLES' | 'FRUITS' | 'GROCERY' | 'PHARMACY' | 'AGRI_INPUT' | 'SERVICE' | 'OTHER',
      itemType: c.item_type,
      sortOrder: c.sort_order,
      icon: c.icon ?? undefined,
      // PUT replaces the row: what is not sent back is cleared
      seoTitle: c.seo_title ?? undefined,
      seoDescription: c.seo_description ?? undefined,
      introHtml: c.intro_html ?? undefined,
      isActive: next,
      ...(workerBooking === undefined ? {} : { workerBooking }),
      ...(doctorBooking === undefined ? {} : { doctorBooking }),
      ...(joinRole === undefined ? {} : { joinRole }),
      ...(appSwitch === undefined ? {} : { appSwitch }),
    };
    const msg = appSwitch !== undefined ? 'Saved for the app' : joinRole !== undefined ? 'Registration saved' : doctorBooking !== undefined ? (doctorBooking ? 'Doctor consultation on' : 'Doctor consultation off') : workerBooking === undefined ? (next ? 'Category on' : 'Category off') : workerBooking ? 'Worker booking on' : 'Worker booking off';
    void run(String(c.id), () => api.put(`/admin/categories/${c.id}`, body), msg, () => void load());
  };

  return (
    <AdminScreen title="Categories" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      {rows && rows.length === 0 ? <Empty text="No categories." /> : null}
      {rows?.map((c) => (
        <Card key={c.id}>
          <Row label="Category" value={c.name_hi ?? c.name} strong />
          {c.parent_name ? <Row label="Inside" value={c.parent_name} /> : null}
          <Row label="Vertical" value={<Pill text={c.feature_key ? 'Feature page' : c.vertical} tone="info" />} />
          <Row label="Type" value={c.item_type} />
          <Row label="Products" value={String(c.product_count)} />
          <Row label="Sub-categories" value={String(c.child_count)} />
          <Row label="Order" value={c.sort_order} />
          <Check
            label="Active (shown in the shop)"
            checked={c.is_active === 1}
            disabled={busy === String(c.id)}
            onChange={(n) => setActive(c, n)}
          />
          {c.item_type === 'SERVICE' && !c.feature_key ? (
            <Check
              label="Worker booking (paid first, offered to workers with this skill)"
              checked={Number((c as CategoryRow & { worker_booking?: number }).worker_booking ?? 0) === 1}
              disabled={busy === String(c.id)}
              onChange={(n) => setActive(c, c.is_active === 1, n)}
            />
          ) : null}
          {c.item_type === 'SERVICE' && !c.feature_key ? (
            <Check
              label="Doctor consultation (doctors join from this page)"
              checked={Number((c as CategoryRow & { doctor_booking?: number }).doctor_booking ?? 0) === 1}
              disabled={busy === String(c.id)}
              onChange={(n) => setActive(c, c.is_active === 1, undefined, n)}
            />
          ) : null}
          {c.parent_id === null ? (
            <Field label="Registration on this page">
              <Chips
                value={c.join_role ?? 'AUTO'}
                options={[
                  { key: 'AUTO', label: 'Automatic' },
                  { key: 'SELLER', label: 'Shop' },
                  { key: 'DELIVERY_BOY', label: 'Rider' },
                  { key: 'WORKER', label: 'Worker' },
                  { key: 'DOCTOR', label: 'Doctor' },
                  { key: 'SCHOOL', label: 'School' },
                  { key: 'CSC', label: 'CSC centre' },
                  { key: 'NONE', label: 'Nobody' },
                ]}
                onChange={(k) => setActive(c, c.is_active === 1, undefined, undefined, k === 'AUTO' ? null : k)}
              />
            </Field>
          ) : null}
          <Field label="In the Android app">
            <Chips
              value={c.app_switch ?? 'SHOW'}
              options={[
                { key: 'SHOW', label: 'Shown' },
                { key: 'OFF', label: 'Not shown' },
                { key: 'doctor_app', label: 'With Video doctor' },
                { key: 'labs_app', label: 'With Test centres' },
                { key: 'hospital_app', label: 'With Hospitals' },
                { key: 'medstore_app', label: 'With Medical stores' },
              ]}
              onChange={(k) => setActive(c, c.is_active === 1, undefined, undefined, undefined, k === 'SHOW' ? null : k)}
            />
          </Field>
        </Card>
      ))}
    </AdminScreen>
  );
}
