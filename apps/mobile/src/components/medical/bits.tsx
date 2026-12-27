import React, { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import { launchCamera, launchImageLibrary, type CameraOptions } from 'react-native-image-picker';
import { sayWhen, type AddressView, type MedForm } from '@fb/shared-types';
import { CONFIG } from '../../config';
import { mayUseCamera } from '../../services/camera';
import { accessTokenValue, api, errText } from '../../services/api';
import { filePart } from '../../services/filePart';
import { medDict } from '../../i18n/medical';
import { colors, font, layout, radius, space, type as t } from '../../theme/tokens';
import { AddressForm } from '../AddressForm';
import { Button } from '../Button';
import { Input } from '../Input';

export type L = 'hi' | 'en';
/** 22 → "22", 182.5 → "182.50" */
export const rs = (v: string | number): string => (Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(2));
export const mmYyyy = (v: string): string => `${v.slice(5, 7)}/${v.slice(0, 4)}`;
export const istWhen = (iso: string, lang: L): string => {
  const d = new Date(Date.parse(iso) + 330 * 60_000).toISOString();
  return sayWhen(d.slice(0, 10), d.slice(11, 16), lang);
};
/** digits with at most two after the point */
export const moneyText = (s: string): string => (/^\d{0,6}(\.\d{0,2})?/.exec(s.replace(/[^\d.]/g, '')) ?? [''])[0];
const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;
export const monthOk = (v: string): boolean => MONTH.test(v);

/** What kind of medicine it is, at a glance (the website draws the same). */
export function MedPic({ form, size = 48 }: { form: MedForm; size?: number }): React.JSX.Element {
  const g = colors.g700;
  const p: Record<MedForm, React.JSX.Element> = {
    TABLET: (
      <G>
        <Rect x="6" y="10" width="36" height="28" rx="5" fill="#d7dfe2" />
        {[15, 24, 33].map((x) => [18, 30].map((y) => <Ellipse key={`${x}${y}`} cx={x} cy={y} rx="3.6" ry="4.4" fill={y === 18 ? '#e9836f' : '#f3c14b'} />))}
      </G>
    ),
    SYRUP: (
      <G>
        <Rect x="18" y="5" width="12" height="8" rx="2" fill={g} />
        <Path d="M19 13h10v4c5 2 6 5 6 9v13a4 4 0 0 1-4 4H17a4 4 0 0 1-4-4V26c0-4 1-7 6-9z" fill="#8a4b1f" />
        <Rect x="13" y="26" width="22" height="10" fill="#fffaf0" />
      </G>
    ),
    CREAM: (
      <G>
        <Path d="M10 8h28l-4 28H14z" fill="#e8f3ec" stroke={g} strokeWidth="1.5" />
        <Path d="M13 18h22l-1 8H14z" fill="#7cc29a" />
        <Rect x="16" y="37" width="16" height="7" rx="2" fill={g} />
      </G>
    ),
    DROPS: (
      <G>
        <Path d="M21 4h6l2 12H19z" fill={g} />
        <Rect x="14" y="16" width="20" height="28" rx="5" fill="#cfe3f3" />
        <Path d="M24 23c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8z" fill="#1d5d8f" />
      </G>
    ),
    INJECTION: (
      <G transform="rotate(45 24 24)">
        <Rect x="19" y="10" width="10" height="24" rx="2" fill="#dbe8ef" stroke="#1d5d8f" strokeWidth="1.5" />
        <Rect x="20" y="20" width="8" height="13" fill="#7fb3d5" />
        <Path d="M24 34v10M24 10V4M19 4h10" stroke="#5b6b73" strokeWidth="2.4" />
      </G>
    ),
    POWDER: (
      <G>
        <Rect x="11" y="6" width="26" height="37" rx="3" fill="#fbeecb" stroke="#d79a1e" strokeWidth="1.5" />
        <Circle cx="24" cy="28" r="7" fill="#e9b949" />
      </G>
    ),
    ITEM: (
      <G transform="rotate(-35 24 24)">
        <Rect x="5" y="16" width="38" height="16" rx="8" fill="#eec39a" />
        <Rect x="17" y="16" width="14" height="16" fill="#f8e3cd" />
      </G>
    ),
  };
  return (
    <View style={styles.pic}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        {p[form]}
      </Svg>
    </View>
  );
}

/** "08/2027" typed as digits; gives "2027-08" once it is whole, '' until then. */
export function MonthInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }): React.JSX.Element {
  const [text, setText] = useState(value ? mmYyyy(value) : '');
  return (
    <Input
      label={label}
      placeholder="08/2027"
      keyboardType="number-pad"
      maxLength={7}
      value={text}
      onChangeText={(x) => {
        const d = x.replace(/\D/g, '').slice(0, 6);
        setText(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
        const v = `${d.slice(2)}-${d.slice(0, 2)}`;
        onChange(monthOk(v) ? v : '');
      }}
    />
  );
}

export function Tick({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }): React.JSX.Element {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => onChange(!on)} style={styles.tick}>
      <View style={[styles.box, on && styles.boxOn]}>{on ? <Text style={styles.mark}>✓</Text> : null}</View>
      <Text style={[styles.text, { flex: 1 }]}>{label}</Text>
    </Pressable>
  );
}
export function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }): React.JSX.Element {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected: on }} aria-checked={on} onPress={onPress} style={[styles.choice, on && styles.choiceOn]}>
      <Text style={[styles.text, on && styles.strong]}>{label}</Text>
    </Pressable>
  );
}

const OPTIONS: CameraOptions = { mediaType: 'photo', quality: 0.8, maxWidth: 2000, maxHeight: 2000 };
/** One photo, ready to upload; null = he changed his mind, 'NO' = the camera is not allowed. */
export async function takePhoto(camera: boolean, name: string): Promise<FormData | 'NO' | null> {
  if (camera && !(await mayUseCamera())) return 'NO';
  const r = await (camera ? launchCamera(OPTIONS) : launchImageLibrary({ ...OPTIONS, selectionLimit: 1 })).catch(() => null);
  const a = r?.assets?.[0];
  if (!a?.uri) return null;
  const fd = new FormData();
  fd.append('file', (await filePart(a.uri, a.fileName ?? name, a.type ?? 'image/jpeg')) as Blob);
  return fd;
}
/** One photo of the prescription; the server keeps it privately and gives back its number. */
export function RxPhoto({ lang, value, onChange, path = '/med/rx' }: { lang: L; value: number | null; onChange: (id: number) => void; path?: '/med/rx' | '/care/rx' }): React.JSX.Element {
  const m = medDict[lang];
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const take = async (camera: boolean): Promise<void> => {
    setErr(null);
    const fd = await takePhoto(camera, 'parchi.jpg');
    if (fd === 'NO') return setErr(m.camNo);
    if (!fd) return;
    setBusy(true);
    try {
      onChange((await api.upload<{ rxId: number }>(path, fd)).rxId);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: space[2] }}>
      <Text style={styles.strong}>{m.rxTitle}</Text>
      {value ? <Text style={styles.ok}>✓ {m.rxOk}</Text> : null}
      <Button label={m.rxCam} variant="secondary" loading={busy} onPress={() => void take(true)} />
      <Button label={m.rxGallery} variant="secondary" disabled={busy} onPress={() => void take(false)} />
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}

/** The prescription (or a report), opened on tap: the link is this person's own and lives 10 minutes. */
export function RxView({ lang, url, web, label }: { lang: L; url: string; web: string; label?: string }): React.JSX.Element {
  const m = medDict[lang];
  const [open, setOpen] = useState(false);
  const [bad, setBad] = useState(false);
  return (
    <View style={{ gap: space[2] }}>
      <Button label={label ?? m.rxSee} variant="secondary" onPress={() => setOpen(!open)} />
      {open && !bad ? <Image accessibilityLabel={label ?? m.rxTitle} source={{ uri: `${CONFIG.apiUrl.replace(/\/v1\/?$/, '')}${url}`, headers: { Authorization: `Bearer ${accessTokenValue() ?? ''}` } }} style={styles.rx} resizeMode="contain" onError={() => setBad(true)} /> : null}
      {open && bad ? <Button label={m.rxOnSite} variant="ghost" onPress={() => void Linking.openURL(`${CONFIG.siteUrl}${web}`)} /> : null}
    </View>
  );
}

/** His saved places (the default one chosen) and a way to add one right here. */
export function useAddresses(on: boolean): { list: AddressView[]; id: number | null; setId: (id: number) => void; load: (pick?: number) => Promise<void> } {
  const [list, setList] = useState<AddressView[]>([]);
  const [id, setId] = useState<number | null>(null);
  const load = useCallback(async (pick?: number) => {
    const rows = await api.get<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]);
    setList(rows);
    setId((prev) => pick ?? prev ?? rows.find((r) => r.isDefault)?.id ?? rows[0]?.id ?? null);
  }, []);
  useEffect(() => {
    if (on) void load();
  }, [on, load]);
  return { list, id, setId, load };
}
export function AddressPick({ lang, a, label }: { lang: L; a: ReturnType<typeof useAddresses>; label?: string }): React.JSX.Element {
  const m = medDict[lang];
  const [adding, setAdding] = useState(false);
  if (adding)
    return (
      <AddressForm
        onCancel={() => setAdding(false)}
        onSaved={(r) => {
          setAdding(false);
          void a.load(r.id);
        }}
      />
    );
  return (
    <View style={{ gap: space[2] }}>
      <Text style={styles.strong}>{label ?? m.where}</Text>
      {a.list.map((x) => (
        <Pressable key={x.id} accessibilityRole="radio" aria-checked={a.id === x.id} onPress={() => a.setId(x.id)} style={[styles.choice, a.id === x.id && styles.choiceOn]}>
          <Text style={styles.strong}>{x.receiverName}</Text>
          <Text style={styles.help}>{[x.line1, x.landmark, (lang === 'hi' ? x.villageNameHi : null) ?? x.villageName ?? x.areaText].filter(Boolean).join(', ')}</Text>
        </Pressable>
      ))}
      <Button label={m.addAddress} variant="ghost" onPress={() => setAdding(true)} />
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[3] },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  text: { fontSize: t.body, color: colors.ink },
  strong: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  help: { fontSize: t.base, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  warn: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.warn },
  err: { fontSize: t.body, color: colors.danger },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  hot: { borderColor: colors.g700, backgroundColor: colors.g50 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  line: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2], gap: space[1] },
  tick: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  box: { width: 28, height: 28, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  boxOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  mark: { color: colors.white, fontSize: t.body, fontWeight: '700' },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], paddingVertical: space[2], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card },
  choiceOn: { borderColor: colors.g700, backgroundColor: colors.g50 },
  pic: { borderRadius: radius.md, backgroundColor: colors.paper2, overflow: 'hidden', alignSelf: 'flex-start' },
  rx: { width: '100%', height: 420, borderRadius: radius.md, backgroundColor: colors.paper2 },
  code: { fontSize: 36, fontWeight: '700', letterSpacing: 10, textAlign: 'center', color: colors.ink, fontVariant: ['tabular-nums'] },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.g700, borderRadius: radius.full },
  stepText: { fontSize: 22, color: colors.g700, fontWeight: '700' },
});
