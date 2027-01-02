import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { launchImageLibrary, type Asset } from 'react-native-image-picker';
import { checkImage, imageRuleHint, listingWords, youtubeId, youtubeWatchUrl, type CardExtras, type PhotoSubject, type ReviewSubject, type ReviewSummaryView, type ServicePhoto, type ServiceReview, type ServiceVideo } from '@fb/shared-types';
import type { OrderReviewTarget } from '@fb/shared-types';
import { chatDay } from '@fb/shared-types/dist/chat-time';
import { assetUrl } from '../config';
import { feedbackDict } from '../i18n/feedback';
import { api, errText } from '../services/api';
import { filePart } from '../services/filePart';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';

type L = 'hi' | 'en';
type Data = ReviewSummaryView & { items: ServiceReview[] };

/** C234 — the square photo of a service; `fallback` stands in its place when there is none. */
export function CardPhoto({ photo, alt, big = false, fallback = null }: { photo?: CardExtras['photo']; alt: string; big?: boolean; fallback?: React.ReactNode }): React.JSX.Element | null {
  if (!photo) return <>{fallback}</>;
  return <Image source={{ uri: assetUrl(big ? photo.url : photo.sm) }} accessibilityLabel={alt} style={big ? styles.big : styles.photo} resizeMode="cover" />;
}

/** C312 — the accepted video of a service, medicine or shop; it opens in YouTube, nothing loads here before the tap. */
export function CardVideo({ video, lang }: { video?: CardExtras['video']; lang: L }): React.JSX.Element | null {
  return video ? <Button label={listingWords[lang].play} variant="secondary" size="sm" fullWidth={false} onPress={() => void Linking.openURL(youtubeWatchUrl(video)).catch(() => undefined)} /> : null;
}

/** "★ 4.6 · 12 रिव्यू" */
export function RatingLine({ rating, lang }: { rating?: CardExtras['rating']; lang: L }): React.JSX.Element | null {
  return rating ? (
    <Text style={styles.line}>
      <Text style={{ color: colors.au700 }}>★</Text> {feedbackDict[lang].count(rating.avg, rating.count)}
    </Text>
  ) : null;
}

/** C235 — who said what, inside the service itself: open on its own screen (`wide`), behind one tap on a card of a list. */
export function ServiceReviews({ lang, subject, id, rating, wide = false }: { lang: L; subject: ReviewSubject; id: number; rating?: CardExtras['rating']; wide?: boolean }): React.JSX.Element | null {
  const f = feedbackDict[lang];
  const [d, setD] = useState<Data | null>(null);
  const [open, setOpen] = useState(wide);
  const load = useCallback(
    (page: number) =>
      void api.get<Data>(`/feedback/${subject}/${id}?page=${page}`).then(
        (x) => setD((old) => (page === 1 || !old ? x : { ...x, items: [...old.items, ...x.items.filter((i) => !old.items.some((o) => o.id === i.id))] })),
        () => undefined,
      ),
    [subject, id],
  );
  useEffect(() => {
    if (open) load(1);
  }, [open, load]);
  if (!wide && !rating) return <Text style={styles.small}>{f.none}</Text>;
  const body = !d ? null : d.count ? (
    <View style={{ gap: space[2] }}>
      <View style={styles.sum}>
        <Text style={styles.avg}>{d.avg}</Text>
        <View style={{ flex: 1, gap: 3 }}>
          {(['5', '4', '3', '2', '1'] as const).map((k) => (
            <View key={k} style={styles.bar}>
              <Text style={styles.barText}>{k}★</Text>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.round((d.stars[k] / d.count) * 100)}%` }]} />
              </View>
              <Text style={styles.barText}>{d.stars[k]}</Text>
            </View>
          ))}
        </View>
      </View>
      {d.items.map((r) => (
        <View key={r.id} style={styles.review}>
          <Text accessibilityLabel={f.star(r.rating)} style={{ color: colors.au700, fontSize: t.md }}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</Text>
          <Text style={styles.small}>{[r.name, r.what, chatDay(r.createdAt, lang)].filter(Boolean).join(' · ')}</Text>
          {r.comment ? <Text style={styles.body}>{r.comment}</Text> : null}
        </View>
      ))}
      {d.items.length < d.count ? <Button label={f.more} variant="ghost" onPress={() => load(Math.floor(d.items.length / 10) + 1)} /> : null}
    </View>
  ) : (
    <Text style={styles.small}>{f.none}</Text>
  );
  if (wide)
    return (
      <View style={styles.card}>
        <Text style={styles.h2}>{f.reviews}</Text>
        {body}
      </View>
    );
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.tap}>
        <RatingLine rating={rating} lang={lang} />
        <Text style={styles.link}>{f.open}</Text>
      </Pressable>
      {open ? body : null}
    </View>
  );
}

type State = { can: boolean; mine: { rating: number; comment: string | null; waiting: boolean } | null };

type Mine = NonNullable<State['mine']>;

/** Five stars, a few words, sent; afterwards what he said. The same box for a booking, a school, a product and a rider. */
export function RateBox({ lang, title, start = null, named = false, send }: { lang: L; title: string; start?: Mine | null; /** several boxes together: say which one this answer was for */ named?: boolean; send: (rating: number, comment: string | undefined) => Promise<{ waiting: boolean }> }): React.JSX.Element {
  const f = feedbackDict[lang];
  const [mine, setMine] = useState<Mine | null>(start);
  const [stars, setStars] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      const { waiting } = await send(stars, text.trim() || undefined);
      setMine({ rating: stars, comment: text.trim() || null, waiting });
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  if (mine)
    return (
      <View style={styles.card}>
        {stars ? <Text style={styles.ok}>{f.thanks}</Text> : null}
        <Text style={styles.body}>
          {named ? title : f.yours}: <Text accessibilityLabel={f.star(mine.rating)} style={{ color: colors.au700 }}>{'★'.repeat(mine.rating)}</Text>
        </Text>
        {mine.comment ? <Text style={styles.body}>{mine.comment}</Text> : null}
        {mine.waiting ? <Text style={styles.small}>{f.waiting}</Text> : null}
      </View>
    );
  return (
    <View style={[styles.card, { borderColor: colors.em700 }]}>
      <Text style={styles.h2}>{title}</Text>
      <View style={{ flexDirection: 'row' }} accessibilityRole="radiogroup">
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: stars === n }} accessibilityLabel={f.star(n)} onPress={() => setStars(n)} style={styles.star}>
            <Text style={{ fontSize: 32, color: n <= stars ? colors.au700 : colors.line2 }}>★</Text>
          </Pressable>
        ))}
      </View>
      {stars ? (
        <>
          <TextInput value={text} onChangeText={(x) => setText(x.slice(0, 1000))} multiline maxLength={1000} accessibilityLabel={f.words} placeholder={f.words} placeholderTextColor={colors.ink3} style={styles.input} />
          <Button label={f.send} loading={busy} onPress={() => void go()} />
        </>
      ) : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}

/** C235 — the review of one finished booking (`refNo`), or of a school (`SL-<id>`). Shows nothing when he may not. */
export function RateService({ lang, refNo }: { lang: L; refNo: string }): React.JSX.Element | null {
  const f = feedbackDict[lang];
  const [s, setS] = useState<State | null>(null);
  useEffect(() => void api.get<State>(`/feedback-state/${refNo}`).then(setS, () => undefined), [refNo]);
  if (!s || (!s.can && !s.mine)) return null;
  return <RateBox lang={lang} title={refNo.startsWith('SL-') ? f.rateSchool : f.rate} start={s.mine} send={(rating, comment) => api.post<{ waiting: boolean }>('/feedback', { ref: refNo, rating, comment })} />;
}

/** C239 — every item of a delivered order is rated by itself (it shows on the product), and the rider who brought it. */
export function RateOrder({ lang, orderNumber, targets }: { lang: L; orderNumber: string; targets: OrderReviewTarget[] }): React.JSX.Element {
  const f = feedbackDict[lang];
  return (
    <View style={{ gap: space[3] }}>
      <Text style={styles.h2}>{f.rate}</Text>
      {targets.map((x) => {
        const name = lang === 'hi' ? (x.nameHi ?? x.name) : x.name;
        return <RateBox key={`${x.type}${x.id}`} lang={lang} title={x.type === 'RIDER' ? f.rider(name) : name} named start={x.mine} send={async (rating, comment) => ({ waiting: (await api.post<{ flagged: boolean }>(`/orders/${orderNumber}/review`, { targetType: x.type, targetId: x.id, rating, comment })).flagged })} />;
      })}
    </View>
  );
}

/** All my photos (or videos) come with one request, however many jobs or tests are on the screen. */
function shared<T>(path: string): { get: () => Promise<T[]>; drop: () => void } {
  let mine: Promise<T[]> | null = null;
  let at = 0;
  return {
    get: () => {
      if (!mine || Date.now() - at > 15_000) {
        at = Date.now();
        mine = api.get<T[]>(path).catch(() => []);
      }
      return mine;
    },
    drop: () => void (mine = null),
  };
}
const photos = shared<ServicePhoto>('/service-photos');
const videos = shared<ServiceVideo>('/service-videos');

/** One photo from the phone, checked before a byte is sent; a string is what is wrong with it, null = he closed the gallery. */
export async function choosePhoto(lang: L): Promise<Asset | string | null> {
  const r = await launchImageLibrary({ mediaType: 'photo', quality: 0.8, maxWidth: 2000, maxHeight: 2000, selectionLimit: 1 });
  const a = r.assets?.[0];
  if (r.didCancel || !a?.uri) return null;
  const bad = a.width && a.height ? checkImage('services', { bytes: a.fileSize ?? 0, width: a.width, height: a.height }) : null;
  return bad ? bad[lang] : a;
}
export async function sendPhoto(subject: PhotoSubject, id: number, a: Asset): Promise<ServicePhoto> {
  const fd = new FormData();
  fd.append('photo', (await filePart(a.uri!, a.fileName ?? 'photo.jpg', a.type ?? 'image/jpeg')) as Blob);
  const x = await api.upload<ServicePhoto>(`/service-photos/${subject}/${id}`, fd);
  photos.drop();
  return x;
}
/** C312 — its YouTube link; null takes it away. */
export async function sendVideo(subject: PhotoSubject, id: number, link: string | null): Promise<ServiceVideo | null> {
  const r = await api.put<{ video: ServiceVideo | null }>(`/service-videos/${subject}/${id}`, { link });
  videos.drop();
  return r.video;
}

/** C234, C312 — the owner's photo and video of one service: put, change, remove, and whether customers see it yet. */
export function PhotoPick({ lang, subject, id, name, now = null }: { lang: L; subject: PhotoSubject; id: number; name: string; /** the picture the catalog has of it */ now?: string | null }): React.JSX.Element {
  const f = feedbackDict[lang];
  const [p, setP] = useState<ServicePhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    void photos.get().then((all) => live.current && setP(all.find((x) => x.subject === subject && x.subjectId === id) ?? null));
    return () => {
      live.current = false;
    };
  }, [subject, id]);
  const pick = async (): Promise<void> => {
    setErr(null);
    const a = await choosePhoto(lang);
    if (!a) return;
    if (typeof a === 'string') return setErr(a);
    setBusy(true);
    try {
      setP(await sendPhoto(subject, id, a));
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (): Promise<void> => {
    setBusy(true);
    await api.delete(`/service-photos/${subject}/${id}`).then(
      () => {
        photos.drop();
        setP(null);
      },
      () => undefined,
    );
    setBusy(false);
  };
  return (
    <View style={styles.pick}>
      {p && p.status !== 'REJECTED' ? <Image source={{ uri: assetUrl(p.sm) }} accessibilityLabel={name} style={styles.photo} /> : now ? <Image source={{ uri: assetUrl(now) }} accessibilityLabel={name} style={styles.photo} /> : null}
      <View style={{ flex: 1, gap: space[1] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${p ? f.photoChange : f.photoAdd}: ${name}`} disabled={busy} onPress={() => void pick()} style={styles.btn}>
            <Text style={styles.link}>{busy ? f.photoSending : p ? f.photoChange : f.photoAdd}</Text>
          </Pressable>
          {p ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${f.photoRemove}: ${name}`} disabled={busy} onPress={() => void remove()} style={[styles.btn, { borderColor: 'transparent' }]}>
              <Text style={[styles.link, { color: colors.danger }]}>{f.photoRemove}</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={[styles.small, p?.status === 'REJECTED' && { color: colors.danger }]}>{!p ? imageRuleHint('services', lang) : p.status === 'PENDING' ? f.photoWait : p.status === 'REJECTED' ? f.photoNo(p.reason ?? '') : f.photoOk}</Text>
        {err ? <Text style={styles.err}>{err}</Text> : null}
        <VideoPick lang={lang} subject={subject} id={id} name={name} />
      </View>
    </View>
  );
}

/** C312 — the YouTube link that goes with the photo. */
function VideoPick({ lang, subject, id, name }: { lang: L; subject: PhotoSubject; id: number; name: string }): React.JSX.Element {
  const w = listingWords[lang];
  const [v, setV] = useState<ServiceVideo | null>(null);
  const [link, setLink] = useState<string | null>(null); // null = the field is closed
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void videos.get().then((all) => live && setV(all.find((x) => x.subject === subject && x.subjectId === id) ?? null));
    return () => {
      live = false;
    };
  }, [subject, id]);
  const save = async (to: string | null): Promise<void> => {
    if (to !== null && !youtubeId(to)) return setErr(w.videoBad);
    setBusy(true);
    setErr(null);
    try {
      setV(await sendVideo(subject, id, to));
      setLink(null);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: space[1] }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {link === null ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${v ? w.vChange : w.vAdd}: ${name}`} disabled={busy} onPress={() => setLink('')} style={[styles.btn, styles.bare]}>
            <Text style={styles.link}>{v ? w.vChange : w.vAdd}</Text>
          </Pressable>
        ) : null}
        {v ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${w.vRemove}: ${name}`} disabled={busy} onPress={() => void save(null)} style={[styles.btn, styles.bare]}>
            <Text style={[styles.link, { color: colors.danger }]}>{w.vRemove}</Text>
          </Pressable>
        ) : null}
      </View>
      {link !== null ? (
        <>
          <TextInput value={link} onChangeText={(x) => setLink(x.trim())} maxLength={300} keyboardType="url" autoCapitalize="none" autoCorrect={false} accessibilityLabel={w.video} placeholder="https://youtu.be/…" placeholderTextColor={colors.ink3} style={[styles.input, { minHeight: 48 }]} />
          <Text style={styles.small}>{w.videoHint}</Text>
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <Button label={w.vSave} variant="secondary" size="sm" fullWidth={false} loading={busy} disabled={!link} onPress={() => void save(link)} />
            <Button label={w.cancel} variant="ghost" size="sm" fullWidth={false} disabled={busy} onPress={() => { setLink(null); setErr(null); }} />
          </View>
        </>
      ) : null}
      {v ? <Text style={[styles.small, v.status === 'REJECTED' && { color: colors.danger }]}>{v.status === 'PENDING' ? w.vWait : v.status === 'REJECTED' ? w.vNo(v.reason ?? '') : w.vOk}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { width: 80, height: 80, borderRadius: radius.md, backgroundColor: colors.paper2 },
  big: { width: '100%', maxWidth: 320, aspectRatio: 1, borderRadius: radius.lg, backgroundColor: colors.paper2 },
  line: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.ink },
  tap: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44 },
  link: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.em700 },
  small: { fontSize: t.sm, color: colors.ink3 },
  body: { fontSize: t.md, color: colors.ink },
  ok: { fontFamily: font.bodySemi, fontSize: t.md, color: colors.em700 },
  err: { fontSize: t.base, color: colors.danger },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  sum: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  avg: { fontFamily: font.bodySemi, fontSize: 34, color: colors.ink },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  barText: { width: 26, fontSize: t.sm, color: colors.ink3 },
  track: { flex: 1, height: 8, borderRadius: radius.sm, backgroundColor: colors.paper2, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.sm, backgroundColor: colors.au400 },
  review: { gap: 2, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
  star: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 64, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, padding: space[3], fontSize: t.md, color: colors.ink, textAlignVertical: 'top' },
  pick: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  bare: { borderColor: 'transparent', paddingHorizontal: 0 },
  btn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.em700 },
});
