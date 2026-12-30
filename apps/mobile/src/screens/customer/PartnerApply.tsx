import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, ApiError, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { ShopPinField, type ShopPin } from '../../components/ShopPinField';
import { joinDict } from '../../i18n/join';
import { shopKycDict } from '../../i18n/shopKyc';
import { medDict } from '../../i18n/medical';
import { careWords } from '../../i18n/care';
import { sayStamp, HOSPITAL_TYPES, LAB_KINDS, LAB_TYPES, careLawPapers, type CareKind, type CareType, type Role } from '@fb/shared-types';
import { Choice, Tick } from '../../components/medical/bits';
import { useRail } from '../../services/rail';
import { DeptPicker } from '../../components/DeptPicker';
import { KycDocs } from '../../components/KycDocs';
import { useAuth } from '../../store/auth';
import { useLang, useSite } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'PartnerApply'>;
type RoleKey = 'SELLER' | 'WORKER' | 'DELIVERY_BOY' | 'DOCTOR';
type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

interface MyApplication {
  id: number;
  requestedRole: RoleKey;
  status: Status;
  fullName: string;
  reviewNote: string | null;
  createdAt: string;
  /** a medical store: its own papers are asked */
  medical?: boolean;
  /** a test centre: the tests it asked for */
  care?: CareType[] | null;
  careKind?: CareKind | null;
}

const TONE: Record<Status, { bg: string; fg: string }> = {
  PENDING: { bg: colors.au100, fg: colors.au800 },
  APPROVED: { bg: colors.em100, fg: colors.ok },
  REJECTED: { bg: '#fdf0ee', fg: colors.danger },
  WITHDRAWN: { bg: colors.paper2, fg: colors.ink2 },
};

/**
 * v2 P2.1 — the app's "सेलर / वर्कर / राइडर बनें", the same form and the same API as the website's
 * /mera/partner. The form only ASKS: it sends `requestedRole`, never a role, and the account changes
 * only when an admin approves. While the owner keeps the feature OFF the API answers 404 and this
 * screen says so instead of showing a form that cannot be sent.
 */
export default function PartnerApplyScreen({ navigation, route }: Props): React.JSX.Element {
  // v2 P9b — from a category's "इस श्रेणी में दुकान जोड़ें"
  const category = route.params?.category ?? null;
  // v2 P9d-1 — doctors come only through a doctor category's door
  const only = route.params?.role ?? null; // v2 P12c — one category's registration: only that form
  const doctorDoor = only === 'DOCTOR';
  const [doc, setDoc] = useState({ regNo: '', council: '', qualification: '', experience: '', fee: '' });
  // v2 P14g — from the medical store screen
  const rail = useRail();
  const medical = only === 'SELLER' && rail.some((c) => c.feature === 'medstore' && c.slug === category?.slug);
  const [med, setMed] = useState({ licenceNo: '', till: '', pharmacist: '', pharmacistReg: '' });
  const till = med.till.split('/').reverse().join('-');
  const [depts, setDepts] = useState<number[]>([]);
  const site = useSite();
  const p = site.partner;
  const { lang } = useLang();
  const md = medDict[lang === 'en' ? 'en' : 'hi'];
  // v2 P14h — from the test screen
  const hospital = only === 'SELLER' && rail.some((c) => c.feature === 'hospital' && c.slug === category?.slug);
  const lab = hospital || (only === 'SELLER' && rail.some((c) => c.feature === 'labs' && c.slug === category?.slug));
  const [careDepts, setCareDepts] = useState<number[]>([]);
  const [care, setCare] = useState({ kind: 'PATHOLOGY' as CareKind, regNo: '', till: '', doctor: '', doctorReg: '', types: [] as CareType[] });
  const careTill = care.till.split('/').reverse().join('-');
  const cd = careWords(lang === 'en' ? 'en' : 'hi', hospital);
  const j = joinDict[lang === 'en' ? 'en' : 'hi'];
  const { user } = useAuth();
  const [apps, setApps] = useState<MyApplication[] | null>(null);
  const [closed, setClosed] = useState(false);
  const [role, setRole] = useState<RoleKey>(only ?? 'SELLER');
  // C191 — from the rides screen: asked, never assumed (a ride-only rider gets no deliveries)
  const askRides = role === 'DELIVERY_BOY' && rail.some((c) => c.feature === 'rides' && c.slug === category?.slug);
  const [rideWork, setRideWork] = useState<'BOTH' | 'RIDE' | null>(null);
  const [fullName, setFullName] = useState(user?.name ?? '');
  const [business, setBusiness] = useState('');
  const [village, setVillage] = useState('');
  const [about, setAbout] = useState('');
  // v2 P7c — a shop's KYC
  const [kyc, setKyc] = useState({ address: '', gstin: '', fssai: '', aadhaarLast4: '', holder: '', account: '', ifsc: '' });
  const [pin, setPin] = useState<ShopPin | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setApps(await api.get<MyApplication[]>('/partners/applications/mine'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setClosed(true);
      else setErr(errText(e, lang === 'en'));
      setApps([]);
    }
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, okText: string): Promise<void> => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      setMsg(okText);
      await load();
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };

  const submit = (): void => {
    if (fullName.trim().length < 2 || village.trim().length < 2) {
      setErr(`${p.fullName} / ${p.village}`);
      return;
    }
    const k = shopKycDict[lang === 'en' ? 'en' : 'hi'];
    if (role === 'SELLER') {
      if (kyc.address.trim().length < 5 || kyc.holder.trim().length < 2 || !/^\d{9,18}$/.test(kyc.account.replace(/\s/g, '')) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(kyc.ifsc.trim().toUpperCase())) {
        setErr(k.kycNeed);
        return;
      }
      if (!pin) {
        setErr(k.pinNeed);
        return;
      }
    }
    if (lab && (care.regNo.trim().length < 4 || !/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(careTill) || care.doctor.trim().length < 3 || care.doctorReg.trim().length < 3 || !care.types.length || (hospital && !careDepts.length))) {
      setErr(hospital ? cd.hNeed : cd.kNeed);
      return;
    }
    if (askRides && !rideWork) {
      setErr(j.rideNeed);
      return;
    }
    if (medical && (med.licenceNo.trim().length < 5 || !/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(till) || med.pharmacist.trim().length < 3 || med.pharmacistReg.trim().length < 3)) {
      setErr(md.kNeed);
      return;
    }
    if (role === 'DOCTOR' && (doc.regNo.trim().length < 3 || doc.council.trim().length < 3 || doc.qualification.trim().length < 2 || !depts.length || !doc.fee)) {
      setErr(p.docNeed);
      return;
    }
    const doctor =
      role === 'DOCTOR'
        ? { regNo: doc.regNo.trim().toUpperCase(), council: doc.council.trim(), qualification: doc.qualification.trim(), deptIds: depts, experienceYears: doc.experience ? Number(doc.experience) : undefined, fee: Number(doc.fee) }
        : undefined;
    const shop =
      role === 'SELLER' && pin
        ? {
            address: kyc.address.trim(),
            gstin: kyc.gstin.trim().toUpperCase() || undefined,
            fssai: kyc.fssai.trim() || undefined,
            aadhaarLast4: kyc.aadhaarLast4.trim() || undefined,
            pin: { lat: pin.lat, lng: pin.lng, deviceFixId: pin.deviceFixId },
            bank: { holder: kyc.holder.trim(), account: kyc.account.replace(/\s/g, ''), ifsc: kyc.ifsc.trim().toUpperCase() },
          }
        : undefined;
    const body = {
      shop,
      requestedRole: role,
      fullName: fullName.trim(),
      businessName: business.trim() || undefined,
      villageText: village.trim(),
      about: about.trim() || undefined,
      categorySlug: askRides && rideWork === 'BOTH' ? undefined : category?.slug,
      doctor,
      care: lab ? { kind: hospital ? ('HOSPITAL' as const) : care.kind, deptIds: hospital ? careDepts : undefined, regNo: care.regNo.trim(), regTill: careTill, doctor: care.doctor.trim(), doctorReg: care.doctorReg.trim(), types: care.types } : undefined,
      med: medical ? { licenceNo: med.licenceNo.trim(), licenceTill: till, pharmacist: med.pharmacist.trim(), pharmacistReg: med.pharmacistReg.trim() } : undefined,
    };
    void act(() => api.post('/partners/applications', body), p.sent);
  };

  const roleName = (r: RoleKey): string =>
    r === 'SELLER' ? p.roleSeller : r === 'WORKER' ? p.roleWorker : r === 'DOCTOR' ? p.roleDoctor : p.roleRider;
  const roles: { key: RoleKey; label: string; hint: string }[] = [
    { key: 'SELLER', label: p.roleSeller, hint: p.roleSellerHint },
    { key: 'WORKER', label: p.roleWorker, hint: p.roleWorkerHint },
    { key: 'DELIVERY_BOY', label: p.roleRider, hint: p.roleRiderHint },
    ...(doctorDoor ? [{ key: 'DOCTOR' as const, label: p.roleDoctor, hint: p.roleDoctorHint }] : []),
  ].filter((r) => r.key === 'SELLER' || !user?.roles.includes(r.key as Role)) as { key: RoleKey; label: string; hint: string }[];

  // C292 — one more kind of work is fine; the same one twice is not (a second shop, e.g. a medical store, is)
  if (only && only !== 'SELLER' && user?.roles.includes(only as Role)) {
    return (
      <View style={styles.pad}>
        <Text style={styles.h1}>{p.alreadyTitle}</Text>
        <Text style={styles.lead}>{p.already(roleName(only))}</Text>
        <Button label={p.goShop} onPress={() => navigation.goBack()} />
      </View>
    );
  }
  if (apps === null) return <ActivityIndicator color={colors.em700} style={{ marginTop: space[8] }} />;
  if (closed) {
    return (
      <View style={styles.pad}>
        <Text style={styles.lead}>{site.common.error}</Text>
        <Button label={p.goShop} onPress={() => navigation.goBack()} />
      </View>
    );
  }
  const pending = apps.find((a) => a.status === 'PENDING');
  const businessLabel =
    role === 'SELLER' ? p.businessSeller : role === 'WORKER' ? p.businessWorker : p.businessRider;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>{p.applyTitle}</Text>
      <Text style={styles.lead}>{p.applyLead}</Text>
      {msg ? <Text style={styles.ok}>{msg}</Text> : null}
      {err && pending ? <Text style={styles.err}>{err}</Text> : null}

      {pending ? (
        <View style={styles.card}>
          <Text style={styles.body}>{p.pending}</Text>
          <Text style={styles.muted}>
            {roleName(pending.requestedRole)} · {pending.fullName}
          </Text>
          <Button
            label={p.withdraw}
            variant="secondary"
            loading={busy}
            onPress={() =>
              void act(() => api.patch(`/partners/applications/${pending.id}/withdraw`), p.withdrawn)
            }
          />
          {pending.care ? <KycDocs lang={lang === 'en' ? 'en' : 'hi'} kinds={['CLINIC_REG', 'REGISTRATION', ...careLawPapers(pending.care), ...(pending.careKind === 'HOSPITAL' ? (['FIRE_NOC', 'BMW'] as const) : []), 'SHOP_PHOTO', 'PAN', 'AADHAAR']} all /> : pending.medical ? <KycDocs lang={lang === 'en' ? 'en' : 'hi'} kinds={['DRUG_LICENCE', 'PHARMACIST', 'SHOP_PHOTO', 'PAN', 'AADHAAR']} all /> : pending.requestedRole === 'SELLER' ? <KycDocs lang={lang === 'en' ? 'en' : 'hi'} /> : pending.requestedRole === 'WORKER' || pending.requestedRole === 'DELIVERY_BOY' ? <KycDocs lang={lang === 'en' ? 'en' : 'hi'} kinds={['AADHAAR', 'PAN']} /> : pending.requestedRole === 'DOCTOR' ? <KycDocs lang={lang === 'en' ? 'en' : 'hi'} kinds={['REGISTRATION', 'DEGREE', 'PAN', 'AADHAAR']} all /> : null}
        </View>
      ) : (
        <View style={styles.card}>
          {only ? (
            <>
              <Text style={styles.h2}>{medical ? md.join : hospital ? cd.hJoin : lab ? cd.join : j.role[only]}</Text>
              {category ? <Text style={styles.forCat}>{j.forCategory(category.name)}</Text> : null}
              <Button label={j.otherWork} variant="ghost" onPress={() => navigation.navigate('Join')} />
            </>
          ) : (
            <Text style={styles.label}>{p.chooseRole}</Text>
          )}
          {(only ? [] : roles).map((r) => (
            <Pressable
              key={r.key}
              onPress={() => setRole(r.key)}
              style={[styles.choice, role === r.key && styles.choiceOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: role === r.key }}
            >
              <View style={[styles.dot, role === r.key && styles.dotOn]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.choiceLabel}>{r.label}</Text>
                <Text style={styles.muted}>{r.hint}</Text>
              </View>
            </Pressable>
          ))}
          {!only && role === 'SELLER' && category ? <Text style={styles.forCat}>{p.forCategory(category.name)}</Text> : null}
          {askRides ? <Text style={styles.label}>{j.rideAsk} *</Text> : null}
          {(askRides ? (['BOTH', 'RIDE'] as const) : []).map((x) => (
            <Pressable key={x} onPress={() => setRideWork(x)} style={[styles.choice, rideWork === x && styles.choiceOn]} accessibilityRole="radio" accessibilityState={{ selected: rideWork === x }}>
              <View style={[styles.dot, rideWork === x && styles.dotOn]} />
              <Text style={[styles.choiceLabel, { flex: 1 }]}>{x === 'BOTH' ? j.rideBoth : j.rideOnly}</Text>
            </Pressable>
          ))}
          <Input label={p.fullName} required value={fullName} onChangeText={setFullName} maxLength={100} />
          {role !== 'DOCTOR' ? <Input label={businessLabel} value={business} onChangeText={setBusiness} maxLength={120} /> : null}
          <Input label={p.village} required value={village} onChangeText={setVillage} maxLength={120} />
          {lab ? (
            <View style={[styles.card, { gap: space[2] }]}>
              <Text style={styles.label}>{cd.kTitle}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                {(hospital ? [] : LAB_KINDS).map((x) => (
                  <Choice key={x} label={cd.kinds[x]} on={care.kind === x} onPress={() => setCare({ ...care, kind: x })} />
                ))}
              </View>
              <Text style={styles.label}>{cd.kTypes}</Text>
              {(hospital ? HOSPITAL_TYPES : LAB_TYPES).map((x) => (
                <Tick key={x} label={cd.types[x]} on={care.types.includes(x)} onChange={(v) => setCare({ ...care, types: v ? [...care.types, x] : care.types.filter((y) => y !== x) })} />
              ))}
              {hospital ? <DeptPicker lang={lang === 'en' ? 'en' : 'hi'} label={`${cd.kDepts} *`} first={cd.kDeptFirst} path="/care/depts" max={30} value={careDepts} onChange={setCareDepts} /> : null}
              <Input label={cd.kReg} required value={care.regNo} onChangeText={(v) => setCare({ ...care, regNo: v.toUpperCase() })} maxLength={60} />
              <Input
                label={cd.kTill}
                required
                placeholder={cd.tillHint}
                keyboardType="number-pad"
                value={care.till}
                maxLength={10}
                onChangeText={(v) => {
                  const x = v.replace(/\D/g, '').slice(0, 8);
                  setCare({ ...care, till: [x.slice(0, 2), x.slice(2, 4), x.slice(4)].filter(Boolean).join('/') });
                }}
              />
              <Input label={cd.kDoctor} required value={care.doctor} onChangeText={(v) => setCare({ ...care, doctor: v })} maxLength={100} />
              <Input label={cd.kDoctorReg} required value={care.doctorReg} onChangeText={(v) => setCare({ ...care, doctorReg: v.toUpperCase() })} maxLength={40} />
              <Text style={styles.muted}>{cd.kHelp}</Text>
            </View>
          ) : null}
          {medical ? (
            <View style={[styles.card, { gap: space[2] }]}>
              <Text style={styles.label}>{md.kycTitle}</Text>
              <Input label={md.kLicence} required value={med.licenceNo} onChangeText={(v) => setMed({ ...med, licenceNo: v.toUpperCase() })} maxLength={60} />
              <Input
                label={md.kTill}
                required
                placeholder={md.tillHint}
                keyboardType="number-pad"
                value={med.till}
                maxLength={10}
                onChangeText={(v) => {
                  const x = v.replace(/\D/g, '').slice(0, 8);
                  setMed({ ...med, till: [x.slice(0, 2), x.slice(2, 4), x.slice(4)].filter(Boolean).join('/') });
                }}
              />
              <Input label={md.kPharm} required value={med.pharmacist} onChangeText={(v) => setMed({ ...med, pharmacist: v })} maxLength={100} />
              <Input label={md.kPharmReg} required value={med.pharmacistReg} onChangeText={(v) => setMed({ ...med, pharmacistReg: v.toUpperCase() })} maxLength={40} />
              <Text style={styles.muted}>{md.kHelp}</Text>
            </View>
          ) : null}
          {role === 'SELLER' ? (
            <View style={[styles.card, { gap: space[2] }]}>
              <Text style={styles.label}>{shopKycDict[lang === 'en' ? 'en' : 'hi'].kycTitle}</Text>
              <Input label={shopKycDict[lang === 'en' ? 'en' : 'hi'].address} required value={kyc.address} onChangeText={(v) => setKyc({ ...kyc, address: v })} maxLength={300} />
              <ShopPinField lang={lang === 'en' ? 'en' : 'hi'} value={pin} onChange={setPin} />
              <Text style={styles.label}>{shopKycDict[lang === 'en' ? 'en' : 'hi'].bankTitle} *</Text>
              <Input label={shopKycDict[lang === 'en' ? 'en' : 'hi'].holder} required value={kyc.holder} onChangeText={(v) => setKyc({ ...kyc, holder: v })} maxLength={100} />
              <Input label={shopKycDict[lang === 'en' ? 'en' : 'hi'].account} required keyboardType="number-pad" value={kyc.account} onChangeText={(v) => setKyc({ ...kyc, account: v.replace(/[^\d ]/g, '') })} maxLength={22} />
              <Input label={shopKycDict[lang === 'en' ? 'en' : 'hi'].ifsc} required value={kyc.ifsc} onChangeText={(v) => setKyc({ ...kyc, ifsc: v.toUpperCase() })} maxLength={11} />
              <Text style={styles.muted}>{shopKycDict[lang === 'en' ? 'en' : 'hi'].bankSafe}</Text>
              <Input label={shopKycDict[lang === 'en' ? 'en' : 'hi'].gstin} value={kyc.gstin} onChangeText={(v) => setKyc({ ...kyc, gstin: v.toUpperCase() })} maxLength={15} />
              <Input label={shopKycDict[lang === 'en' ? 'en' : 'hi'].fssai} keyboardType="number-pad" value={kyc.fssai} onChangeText={(v) => setKyc({ ...kyc, fssai: v.replace(/\D/g, '') })} maxLength={14} />
              <Input label={shopKycDict[lang === 'en' ? 'en' : 'hi'].aadhaar} keyboardType="number-pad" value={kyc.aadhaarLast4} onChangeText={(v) => setKyc({ ...kyc, aadhaarLast4: v.replace(/\D/g, '').slice(0, 4) })} maxLength={4} />
              <Text style={styles.muted}>{shopKycDict[lang === 'en' ? 'en' : 'hi'].aadhaarHelp}</Text>
            </View>
          ) : null}
          {role === 'DOCTOR' ? (
            <View style={[styles.card, { gap: space[2] }]}>
              <Text style={styles.label}>{p.docTitle}</Text>
              <Input label={p.docRegNo} required value={doc.regNo} onChangeText={(v) => setDoc({ ...doc, regNo: v.toUpperCase() })} maxLength={40} />
              <Input label={p.docCouncil} required value={doc.council} onChangeText={(v) => setDoc({ ...doc, council: v })} maxLength={80} />
              <Input label={p.docQual} required value={doc.qualification} onChangeText={(v) => setDoc({ ...doc, qualification: v })} maxLength={120} />
              <DeptPicker lang={lang === 'en' ? 'en' : 'hi'} label={`${p.docDepts} *`} first={p.docDeptPick} value={depts} onChange={setDepts} />
              <Input label={p.docExp} keyboardType="number-pad" value={doc.experience} onChangeText={(v) => setDoc({ ...doc, experience: v.replace(/\D/g, '').slice(0, 2) })} maxLength={2} />
              <Input label={p.docFee} required keyboardType="number-pad" value={doc.fee} onChangeText={(v) => setDoc({ ...doc, fee: v.replace(/\D/g, '').slice(0, 5) })} maxLength={5} />
              <Text style={styles.muted}>{p.docFeeHelp}</Text>
              <Text style={styles.muted}>{p.docCheck}</Text>
            </View>
          ) : null}
          <Input label={p.about} value={about} onChangeText={setAbout} maxLength={1000} multiline />
          {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
          <Button label={p.submit} loading={busy} onPress={submit} />
        </View>
      )}

      {apps.length ? (
        <View style={{ gap: space[2] }}>
          <Text style={styles.h2}>{p.myApps}</Text>
          {apps.map((a) => (
            <View key={a.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.choiceLabel}>{roleName(a.requestedRole)}</Text>
                <Text style={[styles.pill, { backgroundColor: TONE[a.status].bg, color: TONE[a.status].fg }]}>
                  {p.status[a.status]}
                </Text>
              </View>
              <Text style={styles.muted}>
                {sayStamp(a.createdAt, lang === 'en' ? 'en' : 'hi')}
              </Text>
              {a.status === 'APPROVED' ? <Text style={styles.ok}>{p.approvedRelogin}</Text> : null}
              {a.reviewNote ? (
                <Text style={styles.muted}>
                  {p.note}: {a.reviewNote}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  forCat: { alignSelf: 'flex-start', paddingHorizontal: space[3], paddingVertical: space[1], borderRadius: radius.sm, backgroundColor: colors.g50, color: colors.g700, fontSize: t.md },
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: space[10], gap: space[3] },
  h1: { fontFamily: font.display, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  lead: { fontSize: t.body, color: colors.ink2, lineHeight: 24 },
  body: { fontSize: t.body, color: colors.ink },
  muted: { fontSize: t.sm, color: colors.ink3 },
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  ok: { fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[4],
    gap: space[3],
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 56,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
  },
  choiceOn: { borderColor: colors.em600, backgroundColor: colors.em50 },
  choiceLabel: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.line2 },
  dotOn: { borderColor: colors.em700, borderWidth: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  pill: {
    fontSize: t.xs,
    fontFamily: font.bodySemi,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
});
