import React, { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { youtubePlayerUrl, youtubeWatchUrl, type HowVideo } from '@fb/shared-types';
import { CONFIG, assetUrl } from '../config';
import { useLang, useSite } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';

/** YouTube refuses to play in a page without an address, so the player sits in a page that carries the site's own. */
const playerPage = (id: string): string =>
  `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;background:#000}</style><iframe src="${youtubePlayerUrl(id)}" allow="autoplay; encrypted-media; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;

const openOutside = (url: string): void => void Linking.openURL(url).catch(() => undefined);

/** C284 — the owner's videos under "How to order". One plays at a time, in its own place; nothing loads from YouTube before a tap. */
export function HowVideos({ videos }: { videos: HowVideo[] }): React.JSX.Element {
  const site = useSite();
  const { lang } = useLang();
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <View style={styles.list}>
      <Text style={styles.h3}>{site.sections.howVideos}</Text>
      {videos.map((v, i) => {
        const name = (lang === 'en' ? v.titleEn : v.titleHi) || site.sections.howVideo(i + 1);
        return (
          <View key={v.youtubeId} style={styles.card}>
            <View style={styles.screen}>
              {playing === v.youtubeId ? (
                <WebView
                  source={{ html: playerPage(v.youtubeId), baseUrl: CONFIG.siteUrl }}
                  originWhitelist={['https://*', 'about:*']}
                  mediaPlaybackRequiresUserAction={false}
                  allowsFullscreenVideo
                  allowsInlineMediaPlayback
                  setSupportMultipleWindows={false}
                  // the player's own "watch on YouTube" leaves the app; the player itself never becomes a browser
                  onShouldStartLoadWithRequest={(r) => {
                    if (r.isTopFrame === false || r.url.startsWith('about:') || r.url.startsWith(CONFIG.siteUrl) || r.url.startsWith('https://www.youtube-nocookie.com/embed/')) return true;
                    if (/^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be)\//.test(r.url)) openOutside(r.url);
                    return false;
                  }}
                  style={styles.player}
                />
              ) : (
                <Pressable accessibilityRole="button" accessibilityLabel={site.sections.playVideo(name)} onPress={() => setPlaying(v.youtubeId)} style={styles.cover}>
                  {v.imageUrl ? <Image source={{ uri: assetUrl(v.imageUrl) }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
                  <View style={styles.play}>
                    <Text style={styles.playMark}>▶</Text>
                  </View>
                </Pressable>
              )}
            </View>
            <View style={styles.words}>
              <Text style={styles.name}>{name}</Text>
              <Pressable accessibilityRole="link" onPress={() => openOutside(youtubeWatchUrl(v.youtubeId))} style={styles.link}>
                <Text style={styles.linkText}>{site.sections.onYoutube} ↗</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: space[4], gap: space[3] },
  h3: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  screen: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.em900 },
  player: { flex: 1, backgroundColor: colors.em900 },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  play: { height: 56, width: 56, borderRadius: radius.full, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  playMark: { fontSize: 24, color: colors.em700, marginLeft: 4 },
  words: { paddingHorizontal: space[3], paddingTop: space[2] },
  name: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.ink },
  link: { minHeight: 48, justifyContent: 'center' },
  linkText: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.em700 },
});
