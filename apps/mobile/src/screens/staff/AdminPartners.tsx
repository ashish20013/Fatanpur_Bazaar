import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Chips, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { KycReview } from '../../components/admin/KycReview';
import { TalkForPerson } from './AdminTalk';
import { type as t, colors, font, radius, space } from '../../theme/tokens';
import { istDateTime } from '../../utils/format';

type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
interface AppRow {
  id: number;
  userId: number;
  phone: string;
  currentRole: string;
  requestedRole: 'SELLER' | 'WORKER' | 'DELIVERY_BOY' | 'DOCTOR';
  status: Status;
  fullName: string;
  businessName: string | null;
  categoryHi?: string | null;
  villageText: string;
  about: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewerName: string | null;
  /** v2 P7c — a shop's KYC (bank: IFSC + last 4 only) */
  shop?: {
    address: string;
    gstin: string | null;
    fssai: string | null;
    aadhaarLast4: string | null;
    pin: { lat: string; lng: string; source: string | null; accuracyM: number | null } | null;
    bank: { ifsc: string; last4: string } | null;
  } | null;
  /** v2 P14h — a test centre */
  care?: { kind?: string; regNo: string; regTill: string; doctor: string; doctorReg: string; types: string[] } | null;
  /** v2 P14g — a medical store */
  med?: { licenceNo: string; licenceTill: string; pharmacist: string; pharmacistReg: string } | null;
  /** v2 P9d-1 — check against the council register (approving needs doctors.verify) */
  doctor?: { regNo: string; council: string; qualification: string; speciality: string; experienceYears: number | null; fee: string } | null;
}

const ROLE = { SELLER: 'Seller', WORKER: 'Worker', DELIVERY_BOY: 'Delivery partner', DOCTOR: 'Doctor' } as const;
const TONE: Record<Status, 'warn' | 'ok' | 'danger' | 'muted'> = {
  PENDING: 'warn',
  APPROVED: 'ok',
  REJECTED: 'danger',
  WITHDRAWN: 'muted',
};
const FILTERS: (Status | 'ALL')[] = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'ALL'];
const ist = istDateTime;

/**
 * v2 P2.1 — seller / worker / rider applications; the app twin of the website's /admin/partners.
 * Approve is the ONE place a customer gets a partner role; the API re-checks everything and logs
 * it. Reject needs a reason (3+ characters) because the applicant sees it.
 */
export default function AdminPartnersScreen(): React.JSX.Element {
  const [filter, setFilter] = useState<Status | 'ALL'>('PENDING');
  const [rows, setRows] = useState<AppRow[] | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  // v2 P7c — shops without a login an applicant can be linked to (instead of a new shop)
  const [free, setFree] = useState<{ id: number; name: string }[]>([]);
  const [link, setLink] = useState<Record<number, number | null>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ items: AppRow[] }>(
        `/admin/partners${filter === 'ALL' ? '' : `?status=${filter}`}`,
      );
      setRows(r.items);
      const shops = await api.get<{ id: number; name: string; isDefault: boolean; owner?: unknown }[]>('/admin/sellers?perPage=100').catch(() => []);
      setFree(shops.filter((x) => !x.isDefault && !x.owner).map((x) => ({ id: x.id, name: x.name })));
    } catch (e) {
      setErr(errText(e, true));
      setRows([]);
    }
  }, [filter, setErr]);

  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);

  const note = (id: number): string => notes[id] ?? '';

  return (
    <AdminScreen title="Partner applications" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Chips
        options={FILTERS.map((f) => ({ key: f, label: f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase() }))}
        value={filter}
        onChange={setFilter}
      />
      {rows && rows.length === 0 ? <Empty text="No applications here." /> : null}
      {rows?.map((r) => (
        <Card key={r.id}>
          <View style={styles.head}>
            <Text style={styles.name}>
              {r.fullName} → {ROLE[r.requestedRole]}
            </Text>
            <Pill text={r.status} tone={TONE[r.status]} />
          </View>
          <Row label="Phone" value={r.phone} />
          <Row label="Village" value={r.villageText} />
          {r.businessName ? <Row label="Shop / skill / vehicle" value={r.businessName} /> : null}
          {r.categoryHi ? <Row label="Category" value={r.categoryHi} /> : null}
          <Row label="Account now" value={r.currentRole} />
          <Row label="Applied" value={ist(r.createdAt)} />
          {r.reviewedAt ? (
            <Row
              label="Decided"
              value={`${ist(r.reviewedAt)}${r.reviewerName ? ` by ${r.reviewerName}` : ''}`}
            />
          ) : null}
          {r.shop ? (
            <View style={{ gap: space[1] }}>
              <Row label="Shop address" value={r.shop.address} />
              <Row label="Pin" value={r.shop.pin ? `${r.shop.pin.lat}, ${r.shop.pin.lng}${r.shop.pin.source ? ` · ${r.shop.pin.source}` : ''}${r.shop.pin.accuracyM ? ` ±${r.shop.pin.accuracyM} m` : ''}` : '—'} />
              <Row label="Bank" value={r.shop.bank ? `${r.shop.bank.ifsc} · ••${r.shop.bank.last4}` : '—'} />
              {r.shop.gstin ? <Row label="GST" value={r.shop.gstin} /> : null}
              {r.shop.fssai ? <Row label="FSSAI" value={r.shop.fssai} /> : null}
              {r.shop.aadhaarLast4 ? <Row label="Aadhaar" value={`XXXX XXXX ${r.shop.aadhaarLast4}`} /> : null}
            </View>
          ) : null}
          {r.care ? (
            <>
              <Row label="Kind" value={r.care.kind === 'HOSPITAL' ? 'Hospital' : 'Test centre'} />
              <Row label="Clinical registration" value={r.care.regNo} strong />
              <Row label="Valid until" value={r.care.regTill} />
              <Row label="Doctor in charge" value={`${r.care.doctor} · ${r.care.doctorReg}`} />
              <Row label="Will do" value={r.care.types.join(', ')} />
              <Text style={styles.about}>Test centre. Accept every paper below before approving. Approving needs “Test centres”.</Text>
            </>
          ) : null}
          {r.med ? (
            <>
              <Row label="Drug licence" value={r.med.licenceNo} strong />
              <Row label="Valid until" value={r.med.licenceTill} />
              <Row label="Pharmacist" value={`${r.med.pharmacist} · ${r.med.pharmacistReg}`} />
              <Text style={styles.about}>Medical store. Accept every paper below before approving. Approving needs “Medical stores”.</Text>
            </>
          ) : null}
          {r.doctor ? (
            <View style={{ gap: space[1] }}>
              <Row label="Registration no." value={r.doctor.regNo} strong />
              <Row label="Council" value={r.doctor.council} />
              <Row label="Degree" value={r.doctor.qualification} />
              <Row label="Speciality" value={r.doctor.speciality} />
              {r.doctor.experienceYears !== null ? <Row label="Experience" value={`${r.doctor.experienceYears} years`} /> : null}
              <Row label="Fee" value={`₹${r.doctor.fee}`} />
              <Text style={styles.about}>Check the number on the NMC / State Medical Council register before approving. Approving needs “Verify doctors”.</Text>
            </View>
          ) : null}
          {r.about ? <Text style={styles.about}>{r.about}</Text> : null}
          {r.reviewNote ? <Row label="Note" value={r.reviewNote} /> : null}
          {r.status === 'PENDING' || r.status === 'APPROVED' ? <KycReview path={`/admin/partners/${r.id}/documents`} /> : null}
          {r.status === 'PENDING' ? (
            <View style={{ gap: space[2] }}>
              <Field label="Note (required to reject — the applicant sees it)">
                <TextField value={note(r.id)} onChangeText={(v) => setNotes((n) => ({ ...n, [r.id]: v }))} />
              </Field>
              {r.requestedRole === 'SELLER' && free.length ? (
                <Field label="Shop: new from this application, or link a shop without a login">
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                    <Btn label={`New: ${r.businessName || r.fullName}`} tone={!link[r.id] ? 'primary' : 'secondary'} onPress={() => setLink((l) => ({ ...l, [r.id]: null }))} />
                    {free.map((x) => (
                      <Btn key={x.id} label={`Link: ${x.name}`} tone={link[r.id] === x.id ? 'primary' : 'secondary'} onPress={() => setLink((l) => ({ ...l, [r.id]: x.id }))} />
                    ))}
                  </View>
                </Field>
              ) : null}
              <TalkForPerson userId={r.userId} work={r.requestedRole} />
              <Btn
                label="Approve"
                icon="user-check"
                disabled={busy !== null || r.currentRole !== 'CUSTOMER'}
                busy={busy === `ok${r.id}`}
                onPress={() =>
                  void run(
                    `ok${r.id}`,
                    () =>
                      api.post(`/admin/partners/${r.id}/approve`, { note: note(r.id).trim() || undefined, sellerId: link[r.id] ?? undefined }),
                    `${r.fullName} is now a ${ROLE[r.requestedRole]}. They must log in again.`,
                    () => void load(),
                  )
                }
              />
              <Btn
                label="Reject"
                tone="secondary"
                disabled={busy !== null || note(r.id).trim().length < 3}
                busy={busy === `no${r.id}`}
                onPress={() =>
                  void run(
                    `no${r.id}`,
                    () => api.post(`/admin/partners/${r.id}/reject`, { note: note(r.id).trim() }),
                    'Application rejected.',
                    () => void load(),
                  )
                }
              />
              {r.currentRole !== 'CUSTOMER' ? (
                <Text style={styles.warn}>
                  This account already has the role {r.currentRole} — reject instead.
                </Text>
              ) : null}
            </View>
          ) : null}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  name: { flex: 1, fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  about: {
    fontSize: t.sm,
    color: colors.ink2,
    backgroundColor: colors.paper2,
    padding: space[2],
    borderRadius: radius.md,
  },
  warn: { fontSize: t.sm, color: colors.au800 },
});
