import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { sayWhen, type CareBookingListItem, type CareBookingView } from '@fb/shared-types';
import { RateService } from '../ServiceFeedback';
import { CONFIG } from '../../config';
import { careWords } from '../../i18n/care';
import { api, errText } from '../../services/api';
import { openCarePayment } from '../../services/gateway';
import { onSocketEvent } from '../../services/socket';
import { space } from '../../theme/tokens';
import { Button } from '../Button';
import { Input } from '../Input';
import { RxView, istWhen, rs, styles, takePhoto, type L } from '../medical/bits';
import { TalkButtons } from '../TalkButtons';
import { usePull } from '../../hooks/usePull';

const HOT = { CUSTOMER: ['UNPAID', 'COMING', 'REPORTED'], CENTRE: ['BOOKED', 'ACCEPTED', 'COMING', 'DONE'], ADMIN: [] as string[] };

/** The customer's bookings and the centre's: what waits for this person is marked. */
export function CareRows({ lang, items, onOpen }: { lang: L; items: CareBookingListItem[]; onOpen: (no: string) => void }): React.JSX.Element {
  return (
    <View style={{ gap: space[2] }}>
      {items.map((v) => {
        const m = careWords(lang, v.kind === 'HOSPITAL');
        const desk = v.side === 'CENTRE';
        const hot = HOT[v.side].includes(v.status);
        return (
          <Pressable key={v.bookingNo} accessibilityRole="button" onPress={() => onOpen(v.bookingNo)} style={[styles.card, hot && styles.hot]}>
            <Text style={styles.strong}>
              {v.now ? `${m.nowTag} · ` : ''}
              {sayWhen(v.date, v.time, lang)}
            </Text>
            <Text style={v.late && desk ? styles.err : hot ? styles.ok : styles.help}>{(desk ? m.stDesk : m.st)[v.status]}</Text>
            <Text style={styles.text}>{v.tests.join(', ')}</Text>
            <Text style={styles.small}>{desk ? [v.patientName, v.village, m.howsDesk[v.how]].filter(Boolean).join(' · ') : `${v.centreName} · ${v.patientName}`}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const openMap = (lat: string, lng: string | null): void => void Linking.openURL(`geo:${lat},${lng}?q=${lat},${lng}`).catch(() => undefined);

/** v2 P14h — one test booking for whichever side is looking (the server says which); the same steps as the website. */
export function CareRoom({ lang, number, chatOn, onChat }: { lang: L; number: string; chatOn: boolean; onChat: (id: number) => void }): React.JSX.Element {
  const [v, setV] = useState<CareBookingView | null>(null);
  const m = careWords(lang, v?.kind === 'HOSPITAL');
  const [money, setMoney] = useState({ wallet: '0.00', online: false });
  const [sure, setSure] = useState(false);
  const [why, setWhy] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const path = `/care/bookings/${number}`;
  const deskPath = `/seller${path}`;
  const load = useCallback(async () => {
    try {
      const x = await api.get<CareBookingView>(path);
      setV(x.side === 'CUSTOMER' && x.status === 'UNPAID' ? await api.post<CareBookingView>(`${path}/check`, {}) : x);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    }
  }, [path, lang]);
  const pull = usePull(load);
  useEffect(() => {
    void load();
    const off = onSocketEvent('care.update', () => void load());
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void load());
    const i = setInterval(() => AppState.currentState === 'active' && void load(), 15_000);
    return () => {
      off();
      sub.remove();
      clearInterval(i);
    };
  }, [load]);
  const needMoney = v?.side === 'CUSTOMER' && v.status === 'UNPAID';
  useEffect(() => {
    if (needMoney) void Promise.all([api.get<{ balance: string }>('/users/me/wallet?perPage=1'), api.get<{ gateway: boolean }>('/payments/methods')]).then(([w, x]) => setMoney({ wallet: w.balance, online: Boolean(x.gateway) }), () => undefined);
  }, [needMoney]);
  const act = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setErr(null);
    setBusy(true);
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setErr(errText(e, lang === 'en'));
      void load();
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!v) return <Text style={[styles.text, { padding: space[4] }]}>{err ?? '…'}</Text>;
  const desk = v.side === 'CENTRE';
  const web = `/${desk ? 'seller' : 'mera'}/jaanch/${number}`;
  const step = (what: string, body: unknown = {}): void => void act(() => api.post(`${deskPath}/${what}`, body));
  const report = async (camera: boolean): Promise<void> => {
    const fd = await takePhoto(camera, 'report.jpg');
    if (fd === 'NO') return setErr(m.camNo);
    if (fd) await act(() => api.upload(`${deskPath}/report`, fd));
  };
  const row = (a: string, b: string, big = false): React.JSX.Element => (
    <View style={styles.between}>
      <Text style={[big ? styles.h2 : styles.text, { flex: 1 }]}>{a}</Text>
      <Text style={big ? styles.h2 : styles.text}>₹{rs(b)}</Text>
    </View>
  );
  const preps = [...new Set(v.lines.map((l) => l.prep).filter(Boolean))];
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.small}>{v.bookingNo}</Text>
      <Text style={styles.h1}>{(desk ? m.stDesk : m.st)[v.status]}</Text>
      {v.cancelReason ? <Text style={styles.help}>{v.cancelReason}</Text> : null}
      {Number(v.refunded) > 0 && !desk ? <Text style={styles.ok}>{m.refunded(rs(v.refunded))}</Text> : null}

      {!desk && (v.status === 'REPORTED' || (v.status === 'DONE' && !v.needsReport)) ? <RateService lang={lang} refNo={v.bookingNo} /> : null}
      {v.reports.length || v.status === 'DONE' || (desk && v.status === 'REPORTED') ? (
        <View style={[styles.card, v.reports.length ? styles.hot : null]}>
          <Text style={styles.h2}>{m.reports}</Text>
          {v.reports.map((r, i) =>
            r.pdf ? (
              <View key={r.id} style={{ gap: space[1] }}>
                <Text style={styles.help}>{m.pdfSite}</Text>
                <Button label={m.openFile(i + 1)} variant="secondary" onPress={() => void Linking.openURL(`${CONFIG.siteUrl}${web}`)} />
              </View>
            ) : (
              <RxView key={r.id} lang={lang} url={r.url} web={web} label={m.openFile(i + 1)} />
            ),
          )}
          {v.status === 'DONE' && v.reportBy ? <Text style={styles.help}>{m.reportBy(istWhen(v.reportBy, lang))}</Text> : null}
          {!desk && v.reports.length ? <Text style={styles.help}>{m.showDoctor}</Text> : null}
          {v.wantPaper && v.status !== 'CANCELLED' ? <Text style={styles.text}>{v.paperGiven ? m.paperDone : m.paperWait}</Text> : null}
          {desk ? (
            <View style={{ gap: space[2] }}>
              <Text style={styles.help}>{m.repHelp}</Text>
              <Button label={m.cam} variant="secondary" disabled={busy} onPress={() => void report(true)} />
              <Button label={m.gallery} variant="secondary" disabled={busy} onPress={() => void report(false)} />
              <Text style={styles.small}>{m.repPdf}</Text>
              {v.status === 'DONE' ? <Button label={m.repSend} size="lg" loading={busy} disabled={!v.reports.length} onPress={() => step('reported')} /> : null}
              {v.status === 'REPORTED' && v.wantPaper && !v.paperGiven ? <Button label={m.paperGive} size="lg" loading={busy} onPress={() => step('paper')} /> : null}
            </View>
          ) : null}
        </View>
      ) : null}
      {!desk && v.how === 'AMBULANCE' && ['UNPAID', 'BOOKED', 'ACCEPTED'].includes(v.status) ? <Text style={[styles.card, styles.err]}>{m.sos}</Text> : null}
      {v.code ? (
        <View style={[styles.card, styles.hot]}>
          <Text style={styles.text}>{m.code}</Text>
          <Text style={styles.code}>{v.code}</Text>
        </View>
      ) : null}
      {needMoney ? (
        <View style={[styles.card, styles.hot]}>
          <Text style={styles.h2}>
            {m.payTitle} · ₹{rs(v.total)}
          </Text>
          {v.payBy ? <Text style={styles.help}>{m.payBefore(istWhen(v.payBy, lang))}</Text> : null}
          {money.online ? <Button label={m.payOnline} size="lg" loading={busy} onPress={() => void act(() => openCarePayment(number))} /> : null}
          <Button label={m.payWallet(rs(money.wallet))} variant={money.online ? 'secondary' : 'primary'} size="lg" loading={busy} disabled={Number(money.wallet) < Number(v.total)} onPress={() => void act(() => api.post(`${path}/pay`, { method: 'WALLET' }))} />
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.h2}>
          {v.now ? `${m.nowTag} · ` : ''}
          {sayWhen(v.date, v.time, lang)}
        </Text>
        <Text style={styles.text}>{(desk ? m.howsDesk : m.hows)[v.how]}</Text>
        <Text style={styles.strong}>
          {v.patient.name} · {v.patient.age} · {m.sexes[v.patient.sex]}
        </Text>
        {!desk && preps.length && ['UNPAID', 'BOOKED', 'ACCEPTED', 'COMING'].includes(v.status) ? (
          <Text style={styles.warn}>
            {m.prep}: {preps.join(', ')}
          </Text>
        ) : null}
        {v.note ? <Text style={styles.help}>“{v.note}”</Text> : null}
        {v.rxUrl ? <RxView lang={lang} url={v.rxUrl} web={web} /> : null}
      </View>
      {desk && v.ship ? (
        <View style={styles.card}>
          <Text style={styles.strong}>{v.ship.name}</Text>
          <Text style={styles.text}>{[v.ship.line1, v.ship.landmark, v.ship.village].filter(Boolean).join(', ')}</Text>
          {v.ship.lat ? <Button label={m.map} variant="ghost" onPress={() => openMap(v.ship!.lat!, v.ship!.lng)} /> : null}
        </View>
      ) : null}
      {desk && v.status === 'BOOKED' && !v.now ? <Button label={m.accept} size="lg" loading={busy} onPress={() => step('accept')} /> : null}
      {desk && (v.status === 'ACCEPTED' || (v.now && v.status === 'BOOKED')) && v.how !== 'VISIT' ? <Button label={v.how === 'HOME' ? m.goHome : m.goRide} size="lg" loading={busy} onPress={() => step('go')} /> : null}
      {desk && (v.status === 'COMING' || (v.status === 'ACCEPTED' && v.how === 'VISIT')) ? (
        <View style={styles.card}>
          <Input label={m.doneTitle} keyboardType="number-pad" maxLength={4} value={code} onChangeText={(x) => setCode(x.replace(/\D/g, ''))} />
          <Button label={m.doneIt} size="lg" loading={busy} disabled={code.length !== 4} onPress={() => step('done', { code })} />
        </View>
      ) : null}
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}

      <View style={styles.card}>
        {desk ? null : (
          <>
            <Text style={styles.strong}>{v.centre.name}</Text>
            {v.centre.address ? <Text style={styles.help}>{v.centre.address}</Text> : null}
            <Text style={styles.small}>
              {m.regNo} {v.centre.regNo} · {v.centre.doctor}
            </Text>
            {v.centre.lat && v.how === 'VISIT' ? <Button label={m.map} variant="ghost" onPress={() => openMap(v.centre.lat!, v.centre.lng)} /> : null}
          </>
        )}
        {v.lines.map((l) => (
          <View key={l.id}>{row(l.quantity > 1 ? `${l.name} × ${m.dayN(l.quantity)}` : l.name, String(Number(l.price) * l.quantity))}</View>
        ))}
        {Number(v.tripFee) > 0 ? row(m.trip[v.how], v.tripFee) : null}
        {Number(v.paperFee) > 0 ? row(m.paperFee, v.paperFee) : null}
        {row(m.total, v.total, true)}
        {desk && v.earning && v.status !== 'CANCELLED' ? <Text style={styles.ok}>{m.earn(rs(v.earning))}</Text> : null}
      </View>
      {chatOn && v.chat ? <TalkButtons lang={lang} what="care" refNo={number} label={m.chat} onChat={onChat} /> : null}
      {v.canCancel ? (
        sure ? (
          <View style={styles.card}>
            {Number(v.amountPaid) > 0 && !desk ? <Text style={styles.text}>{m.cancelBack}</Text> : null}
            <Input label={m.cancelWhy} maxLength={255} value={why} onChangeText={setWhy} />
            <Button label={m.cancelYes} variant="danger" loading={busy} disabled={why.trim().length < 3} onPress={() => void act(() => api.post(`${path}/cancel`, { reason: why.trim() })).then((ok) => ok && setSure(false))} />
            <Button label={m.close} variant="ghost" onPress={() => setSure(false)} />
          </View>
        ) : (
          <Button label={desk ? m.refuse : m.cancel} variant="ghost" onPress={() => setSure(true)} />
        )
      ) : null}
    </ScrollView>
  );
}
