import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { CareBookingListItem, CareBookingView, CareCentreMine, CareServiceMine, CareStatus } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Chips, Empty, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { ListedEdit } from '../../components/admin/ListedEdit';
import { RxView } from '../../components/medical/bits';
import { KycReview } from '../../components/admin/KycReview';
import { colors, space, type as t } from '../../theme/tokens';

type Centre = CareCentreMine & { commissionPct: string; blockedReason: string | null };
const ST: Record<CareStatus, string> = { UNPAID: 'Waiting for payment', BOOKED: 'Waiting for the centre', ACCEPTED: 'Confirmed', COMING: 'Centre is on the way', DONE: 'Test done, report due', REPORTED: 'Report delivered', CANCELLED: 'Cancelled' };
const FEES = { home: 'Sample at home ₹', ride: 'Vehicle ₹', paper: 'Printed report at home ₹', ambulance: 'Ambulance ₹' };
const HOW = { HOME: 'sample at home', VISIT: 'patient goes', RIDE: 'picked up and dropped', AMBULANCE: 'ambulance' };
const TABS = [{ key: 'late', label: 'Late' }, { key: 'bookings', label: 'Bookings' }, { key: 'services', label: 'Tests' }, { key: 'centres', label: 'Centres' }] as const;
type Tab = (typeof TABS)[number]['key'];

/** v2 P14h — test centres on the phone (care.manage), same as the website /admin/jaanch. */
export default function AdminJaanchScreen(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('bookings');
  const [bookings, setBookings] = useState<CareBookingListItem[] | null>(null);
  const [services, setServices] = useState<CareServiceMine[]>([]);
  const [centres, setCentres] = useState<Centre[]>([]);
  const [open, setOpen] = useState<CareBookingView | null>(null);
  const [why, setWhy] = useState<Record<string, string>>({});
  const admin = useAdminAction();
  const { busy, err, ok, setErr, run } = admin;
  const load = useCallback(async (which: Tab) => {
    try {
      if (which === 'services') setServices((await api.get<{ items: CareServiceMine[] }>('/admin/care/services')).items);
      else if (which === 'centres') setCentres(await api.get<Centre[]>('/admin/care/centres'));
      else setBookings((await api.get<{ items: CareBookingListItem[] }>(`/admin/care/bookings${which === 'late' ? '?status=LATE' : ''}`)).items);
    } catch (e) {
      setErr(errText(e, true));
      setBookings((o) => o ?? []);
    }
  }, [setErr]);
  useEffect(() => void load(tab), [load, tab]);
  const reason = (k: string): string => (why[k] ?? '').trim();
  const look = (no: string): void => void run(no, () => api.get<CareBookingView>(`/admin/care/bookings/${no}`), undefined, setOpen);
  const act = (no: string, what: 'cancel' | 'finish' | 'send', msg: string): void =>
    void run(what, () => api.post(`/admin/care/bookings/${no}/${what}`, { reason: reason('o') }), msg, () => {
      void load(tab);
      look(no);
    });
  const stop = (id: number, r: string | null): void => void run(`s${id}`, () => api.post(`/admin/care/services/${id}/stop`, { reason: r }), r ? 'Hidden; the centre sees the reason' : 'Shown again', () => void load('services'));
  const fee = (c: Centre, k: keyof typeof FEES): string => why[`${k}${c.id}`] ?? String(Number(c.fees[k]));
  const save = (c: Centre, blockedReason: string | null, msg: string): void =>
    void run(`c${c.id}`, () => api.put(`/admin/care/centres/${c.id}`, { regNo: c.regNo, regTill: c.regTill, doctor: c.doctor, doctorReg: c.doctorReg, types: c.types, blockedReason, homeFee: Number(fee(c, 'home')), rideFee: Number(fee(c, 'ride')), paperFee: Number(fee(c, 'paper')), ambulanceFee: Number(fee(c, 'ambulance')) }), msg, () => void load('centres'));
  const field = (k: string, label: string): React.JSX.Element => <TextField label={label} placeholder={label} value={why[k] ?? ''} onChangeText={(x) => setWhy({ ...why, [k]: x })} />;
  return (
    <AdminScreen title="Test centres and hospitals" err={err} ok={ok} loading={bookings === null} onRefresh={() => load(tab)}>
      <Chips options={TABS} value={tab} onChange={setTab} />
      {tab === 'bookings' || tab === 'late' ? (
        <>
          {bookings?.length === 0 ? <Empty text="Nothing here." /> : null}
          {bookings?.map((b) => (
            <Card key={b.bookingNo}>
              <Row label={b.bookingNo} value={<Pill text={b.kind === 'HOSPITAL' && b.status === 'REPORTED' ? 'Complete' : ST[b.status]} tone={b.late ? 'warn' : b.status === 'REPORTED' ? 'ok' : 'muted'} />} />
              <Text style={styles.text}>
                {b.centreName} · {b.patientName} · ₹{b.total}
              </Text>
              <Text style={styles.muted}>
                {b.now ? 'NOW · ' : ''}
                {b.date} {b.time} · {HOW[b.how]} · {b.tests.join(', ')}
              </Text>
              {open?.bookingNo !== b.bookingNo ? (
                <Btn label="Open" tone="secondary" busy={busy === b.bookingNo} onPress={() => look(b.bookingNo)} />
              ) : (
                <View style={styles.part}>
                  {open.rxUrl ? <RxView lang="en" url={open.rxUrl} web="/admin/jaanch" /> : null}
                  {open.reports.map((r, i) => (
                    <RxView key={r.id} lang="en" url={r.url} web="/admin/jaanch" label={`Report ${i + 1}`} />
                  ))}
                  <Text style={styles.muted}>
                    Paid ₹{open.amountPaid} · returned ₹{open.refunded}
                    {open.cancelReason ? ` · ${open.cancelReason}` : ''}
                  </Text>
                  {open.canCancel ? field('o', 'Reason (both sides see it)') : null}
                  {['BOOKED', 'ACCEPTED'].includes(open.status) && open.how !== 'VISIT' ? (
                    <>
                      <Text style={styles.muted}>Vehicle not sent? Arrange one yourself and write who is coming; the patient reads it.</Text>
                      <Btn label="I have sent a vehicle" disabled={reason('o').length < 3} busy={busy !== null} onPress={() => act(b.bookingNo, 'send', 'The patient has been told')} />
                    </>
                  ) : null}
                  {open.canCancel ? <Btn label="Cancel and refund" tone="danger" disabled={reason('o').length < 3} busy={busy !== null} onPress={() => act(b.bookingNo, 'cancel', 'Cancelled, all money returned')} /> : null}
                  {['ACCEPTED', 'COMING', 'DONE'].includes(open.status) ? <Btn label={open.status === 'DONE' ? 'Report was given (pay the centre)' : open.needsReport ? 'Test was done (no code)' : 'It is done (no code, pay the hospital)'} tone="secondary" disabled={reason('o').length < 3} busy={busy !== null} onPress={() => act(b.bookingNo, 'finish', 'Moved on')} /> : null}
                  <Btn label="Close" tone="secondary" onPress={() => setOpen(null)} />
                </View>
              )}
            </Card>
          ))}
        </>
      ) : tab === 'services' ? (
        <>
          {services.length === 0 ? <Empty text="No tests yet." /> : null}
          {services.map((s) => (
            <Card key={s.id}>
              <Row label={s.name} value={<Pill text={s.stopped ? 'Hidden by you' : s.isOn ? 'Shown' : 'Off'} tone={s.stopped ? 'warn' : s.isOn ? 'ok' : 'muted'} />} />
              <Text style={styles.muted}>
                {s.centreName} · {s.type.toLowerCase()} · ₹{s.price} · report in {s.reportHours} h{s.stopped ? ` · ${s.stopped}` : ''}
              </Text>
              {s.stopped ? (
                <Btn label="Show again" tone="secondary" busy={busy === `s${s.id}`} onPress={() => stop(s.id, null)} />
              ) : (
                <>
                  {field(`s${s.id}`, 'Reason to hide')}
                  <Btn label="Hide" tone="secondary" disabled={reason(`s${s.id}`).length < 3} busy={busy === `s${s.id}`} onPress={() => stop(s.id, reason(`s${s.id}`))} />
                </>
              )}
              <ListedEdit it={{ subject: 'CARE_SERVICE', id: s.id, name: s.name, price: s.price }} act={admin} onDone={() => void load('services')} />
            </Card>
          ))}
        </>
      ) : (
        <>
          {centres.length === 0 ? <Empty text="None yet." /> : null}
          {centres.map((c) => (
            <Card key={c.id}>
              <Row label={c.name} value={<Pill text={c.stopped ? 'Stopped' : c.isOpen ? 'Open' : 'Closed'} tone={c.stopped ? 'warn' : c.isOpen ? 'ok' : 'muted'} />} />
              <Text style={styles.text}>
                Registration {c.regNo} until {c.regTill}
              </Text>
              <Text style={styles.muted}>
                {c.doctor} ({c.doctorReg}) · {c.types.join(', ').toLowerCase()} · commission {c.commissionPct}%
              </Text>
              {c.stopped ? <Text style={styles.bad}>{c.stopped}</Text> : null}
              {(['home', 'ride', 'paper', ...(c.kind === 'HOSPITAL' ? (['ambulance'] as const) : [])] as const).map((k) => (
                <View key={k} style={{ gap: space[1] }}>
                  <Text style={styles.muted}>{FEES[k]}{(k === 'home' ? c.homeFee : k === 'ride' ? c.rideFee : k === 'ambulance' ? c.ambulanceFee : c.paperFee) === null ? ' (centre has it off)' : ''}</Text>
                  <TextField label={FEES[k]} keyboardType="number-pad" value={fee(c, k)} onChangeText={(x) => setWhy({ ...why, [`${k}${c.id}`]: x.replace(/\D/g, '') })} />
                </View>
              ))}
              <Btn label="Save charges" busy={busy === `c${c.id}`} onPress={() => save(c, c.blockedReason, 'Saved')} />
              {c.blockedReason ? (
                <Btn label="Start again" tone="secondary" busy={busy === `c${c.id}`} onPress={() => save(c, null, 'The centre is running again')} />
              ) : (
                <>
                  {field(`c${c.id}`, 'Reason to stop (the centre sees it)')}
                  <Btn label="Stop this centre" tone="danger" disabled={reason(`c${c.id}`).length < 3} busy={busy === `c${c.id}`} onPress={() => save(c, reason(`c${c.id}`), 'Stopped. Its tests are hidden')} />
                </>
              )}
              <KycReview path={`/admin/sellers/${c.id}/documents`} />
              <Text style={styles.muted}>Registration date and kinds of test: website, Admin → Test centres and hospitals.</Text>
            </Card>
          ))}
        </>
      )}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: t.sm, color: colors.ink2 },
  text: { fontSize: t.body, color: colors.ink },
  bad: { fontSize: t.sm, color: colors.danger },
  part: { gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
});
