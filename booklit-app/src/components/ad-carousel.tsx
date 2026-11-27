import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { ArrowUpRight, Megaphone, Plus } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';

import { Icon, Txt } from '@/components/ui';
import { Font, Type } from '@/constants/theme';
import { AD_GRADIENTS } from '@/data/colors';
import { IS_AR } from '@/i18n';
import { trackAd, type Ad } from '@/lib/ads';
import { useApp } from '@/store/app-store';

/**
 * Home-screen ads: pictures or text cards set by the admin. Each stays for its own time (set by the
 * admin), then the next one slides in; the student can also swipe between them at any time.
 */
export function AdCarousel({ height = 176 }: { height?: number }) {
  const app = useApp();
  const ads = app.ads.filter((a) => a.active);
  const [w, setW] = useState(0);
  const [index, setIndex] = useState(0);
  const ref = useRef<ScrollViewInstance>(null);
  const seen = useRef(new Set<string>());

  const i = ads.length ? index % ads.length : 0;
  const current = ads[i];

  // Count a view the first time each ad is shown on this visit of the home screen.
  useEffect(() => {
    if (current && !seen.current.has(current.id)) {
      seen.current.add(current.id);
      trackAd(current.id, 'view');
    }
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Move on after the current ad's time; a swipe restarts the clock (this effect re-runs on index).
  useEffect(() => {
    if (ads.length < 2 || !current || !w) return;
    const t = setTimeout(() => {
      const next = (i + 1) % ads.length;
      ref.current?.scrollTo({ x: next * w, animated: true });
      setIndex(next);
    }, current.seconds * 1000);
    return () => clearTimeout(t);
  }, [i, ads.length, current?.seconds, w]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ads.length) {
    // The admin sees where ads will go; students see nothing.
    if (!app.can('content')) return null;
    return (
      <Pressable onPress={() => router.push({ pathname: '/admin', params: { tab: 'ads' } })} style={[styles.empty, { height: Math.min(height, 120), borderColor: app.palette.border }]}>
        <Icon as={Plus} size={18} color={app.palette.primary} />
        <Txt weight="medium" size={Type.small} color={app.palette.primary}>Add an ad for the home screen</Txt>
      </Pressable>
    );
  }

  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!w) return;
    const n = Math.round(e.nativeEvent.contentOffset.x / w);
    if (n !== i) setIndex(n);
  };
  const open = (ad: Ad) => {
    trackAd(ad.id, 'click');
    if (!ad.link) return;
    if (ad.link.startsWith('/')) router.push(ad.link as never);
    else void Linking.openURL(ad.link);
  };

  return (
    <View onLayout={onLayout} style={{ marginTop: 18 }}>
      {w ? (
        <ScrollView
          ref={ref}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onEnd}
          onScrollEndDrag={onEnd}
          style={{ borderRadius: 24, direction: 'ltr' } as object}
          contentContainerStyle={{ flexDirection: 'row' }}>
          {ads.map((ad) => (
            <Pressable key={ad.id} onPress={() => open(ad)} style={{ width: w, height }}>
              <AdCard ad={ad} height={height} />
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <View style={{ height }} />
      )}
      {ads.length > 1 ? (
        <View style={styles.dots}>
          {ads.map((ad, k) => (
            <Pressable
              key={ad.id}
              hitSlop={6}
              onPress={() => {
                ref.current?.scrollTo({ x: k * w, animated: true });
                setIndex(k);
              }}
              style={[styles.dot, { width: k === i ? 18 : 6, backgroundColor: k === i ? app.palette.primary : app.palette.border }]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function AdCard({ ad, height }: { ad: Ad; height: number }) {
  if (ad.kind === 'image' && ad.image) {
    return (
      <View style={[styles.card, { height }]}>
        <Image source={{ uri: ad.image }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        {ad.title || ad.text ? (
          <LinearGradient colors={['transparent', 'rgba(0,0,0,0.7)']} style={styles.caption}>
            {ad.title ? <Txt weight="semibold" size={Type.h2} color="#fff" numberOfLines={1}>{ad.title}</Txt> : null}
            {ad.text ? <Txt size={Type.small} color="rgba(255,255,255,0.85)" numberOfLines={2}>{ad.text}</Txt> : null}
          </LinearGradient>
        ) : null}
        {ad.link ? <LinkBadge /> : null}
      </View>
    );
  }
  const [a, b] = AD_GRADIENTS[ad.color] ?? AD_GRADIENTS[0];
  return (
    <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.card, styles.text, { height }]}>
      <View style={styles.bubble1} />
      <View style={styles.bubble2} />
      <View style={styles.kicker}>
        <Icon as={Megaphone} size={13} color="#fff" />
        <Txt weight="medium" size={Type.tiny} color="#fff">BOOKLIT</Txt>
      </View>
      <Txt weight="bold" color="#fff" numberOfLines={2} style={{ fontSize: height > 200 ? 26 : 21, lineHeight: height > 200 ? 34 : 29, fontFamily: Font.bold, marginTop: 10 }}>
        {ad.title}
      </Txt>
      {ad.text ? (
        <Txt size={Type.small} color="rgba(255,255,255,0.88)" numberOfLines={3} style={{ marginTop: 6, lineHeight: 20 }}>
          {ad.text}
        </Txt>
      ) : null}
      {ad.link ? (
        <View style={styles.cta}>
          <Txt weight="semibold" size={Type.tiny} color={a}>{IS_AR ? 'افتح' : 'Open'}</Txt>
          <Icon as={ArrowUpRight} size={13} color={a} />
        </View>
      ) : null}
    </LinearGradient>
  );
}

function LinkBadge() {
  return (
    <View style={styles.linkBadge}>
      <Icon as={ArrowUpRight} size={14} color="#17172B" />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, borderRadius: 24, overflow: 'hidden', backgroundColor: '#E8E7F0' },
  text: { padding: 20, justifyContent: 'center' },
  caption: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingTop: 40, gap: 2 },
  kicker: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, marginTop: 12 },
  bubble1: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,255,255,0.08)', right: -50, top: -60 },
  bubble2: { position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: 'rgba(255,255,255,0.07)', right: 40, bottom: -70 },
  linkBadge: { position: 'absolute', top: 12, right: 12, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 5, marginTop: 10 },
  dot: { height: 6, borderRadius: 3 },
  empty: { marginTop: 18, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
});
