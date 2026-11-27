import { LinearGradient } from 'expo-linear-gradient';
import { ArrowDown, ArrowUp, Eye, EyeOff, ImagePlus, MousePointerClick, Pencil, Plus, Trash2, Type as TypeIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Font, Type } from '@/constants/theme';
import { AD_GRADIENTS } from '@/data/colors';
import { IS_AR, t as tt } from '@/i18n';
import type { Ad } from '@/lib/ads';
import { pickImage } from '@/lib/editor';
import { uploadImage } from '@/lib/publish';
import { useApp } from '@/store/app-store';
import { StoredImage } from '../stored-image';
import { Button, Card, Icon, Txt } from '../ui';
import { adm, confirm, Seg } from './common';

type Stats = Record<string, { views: number; clicks: number }>;

const newAd = (): Ad => ({ id: `ad${Date.now().toString(36)}`, kind: 'text', title: '', text: '', seconds: 300, color: 0, active: true });

/** Home-screen ads: add pictures or text, how long each stays, order, and views / taps. */
export function Ads() {
  const app = useApp();
  const p = app.palette;
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [stats, setStats] = useState<Stats>({});
  const [editing, setEditing] = useState<Ad | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([adm<{ ads: Ad[] }>('ads.get'), adm<{ stats: Stats }>('ads.stats')])
      .then(([a, s]) => {
        setAds(a.ads);
        setStats(s.stats);
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  const save = async (next: Ad[]) => {
    setBusy(true);
    setError('');
    try {
      const d = await adm<{ ads: Ad[] }>('ads.save', { ads: next });
      setAds(d.ads);
      app.set({ ads: d.ads.filter((a) => a.active) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!ads) return error ? <Txt color="#E5484D">{error}</Txt> : <ActivityIndicator color={p.primary} style={{ marginTop: 30 }} />;

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= ads.length) return;
    const next = [...ads];
    [next[i], next[j]] = [next[j], next[i]];
    void save(next);
  };
  const totals = Object.values(stats).reduce((t, s) => ({ views: t.views + s.views, clicks: t.clicks + s.clicks }), { views: 0, clicks: 0 });

  return (
    <View style={{ gap: 14 }}>
      <Txt muted size={Type.small} style={{ lineHeight: 20 }}>
        Ads appear at the top of the home screen. Each one stays for the time you choose, then the next one slides in. Students can also swipe between them.
      </Txt>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Metric icon={Eye} label="Views" value={totals.views} />
        <Metric icon={MousePointerClick} label="Taps" value={totals.clicks} />
        <Metric label="Tap rate" value={totals.views ? `${((totals.clicks / totals.views) * 100).toFixed(1)}%` : '—'} />
      </View>

      {editing ? (
        <AdEditor
          ad={editing}
          onCancel={() => setEditing(null)}
          onSave={async (ad) => {
            const exists = ads.some((a) => a.id === ad.id);
            await save(exists ? ads.map((a) => (a.id === ad.id ? ad : a)) : [...ads, ad]);
            setEditing(null);
          }}
        />
      ) : (
        <Button label="New ad" icon={Plus} variant="primary" onPress={() => setEditing(newAd())} />
      )}

      {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
      {!ads.length && !editing ? <Txt faint size={Type.small} style={{ textAlign: 'center', marginTop: 10 }}>No ads yet.</Txt> : null}

      {ads.map((ad, i) => {
        const s = stats[ad.id] ?? { views: 0, clicks: 0 };
        return (
          <Card key={ad.id} style={{ padding: 12, gap: 10, opacity: ad.active ? 1 : 0.55 }}>
            <View style={styles.row}>
              <Preview ad={ad} />
              <View style={{ flex: 1, gap: 3 }}>
                <Txt weight="semibold" numberOfLines={1}>{ad.title || (ad.kind === 'image' ? tt('Picture ad') : tt('Text ad'))}</Txt>
                <Txt faint size={Type.tiny}>
                  {IS_AR ? `يظهر ${fmtTime(ad.seconds)}` : `Shown for ${fmtTime(ad.seconds)}`}
                  {ad.link ? ' · 🔗' : ''}
                  {ad.active ? '' : ` · ${tt('Hidden')}`}
                </Txt>
                <Txt muted size={Type.tiny}>
                  {IS_AR ? `${s.views} مشاهدة · ${s.clicks} نقرة` : `${s.views} views · ${s.clicks} taps`}
                  {s.views ? ` · ${((s.clicks / s.views) * 100).toFixed(1)}%` : ''}
                </Txt>
              </View>
            </View>
            <View style={styles.actions}>
              <Small icon={ArrowUp} onPress={() => move(i, -1)} disabled={busy || i === 0} />
              <Small icon={ArrowDown} onPress={() => move(i, 1)} disabled={busy || i === ads.length - 1} />
              <Small icon={ad.active ? EyeOff : Eye} label={ad.active ? 'Hide' : 'Show'} onPress={() => save(ads.map((a) => (a.id === ad.id ? { ...a, active: !a.active } : a)))} disabled={busy} />
              <Small icon={Pencil} label="Edit" onPress={() => setEditing(ad)} disabled={busy} />
              <Small
                icon={Trash2}
                danger
                onPress={async () => {
                  if (await confirm('Delete this ad?', '', 'Delete', true)) void save(ads.filter((a) => a.id !== ad.id));
                }}
                disabled={busy}
              />
            </View>
          </Card>
        );
      })}
    </View>
  );
}

const fmtTime = (sec: number) =>
  sec % 60 === 0 ? (IS_AR ? `${sec / 60} دقيقة` : `${sec / 60} min`) : IS_AR ? `${sec} ثانية` : `${sec} s`;

const DURATIONS = [10, 30, 60, 120, 300, 600];

function AdEditor({ ad: start, onSave, onCancel }: { ad: Ad; onSave: (ad: Ad) => Promise<void>; onCancel: () => void }) {
  const { palette: p } = useApp();
  const [ad, setAd] = useState<Ad>(start);
  const [localImage, setLocalImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [custom, setCustom] = useState(DURATIONS.includes(start.seconds) ? '' : String(start.seconds));
  const set = (patch: Partial<Ad>) => setAd((a) => ({ ...a, ...patch }));

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      let image = ad.image;
      if (ad.kind === 'image' && localImage) image = await uploadImage(localImage, 'ads');
      if (ad.kind === 'image' && !image) throw new Error(tt('Choose a picture first.'));
      if (ad.kind === 'text' && !ad.title.trim()) throw new Error(tt('Write a title for the ad.'));
      await onSave({ ...ad, image, title: ad.title.trim(), text: ad.text.trim(), link: ad.link?.trim() || undefined });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const input = [styles.input, { borderColor: p.border, color: p.text, fontFamily: Font.regular }];
  return (
    <Card style={{ padding: 14, gap: 12 }}>
      <Seg value={ad.kind} options={[{ key: 'image', label: tt('Picture') }, { key: 'text', label: tt('Text') }]} onChange={(k) => set({ kind: k })} />

      {ad.kind === 'image' ? (
        <Pressable
          onPress={async () => setLocalImage((await pickImage('library', 'ad').catch(() => null)) ?? localImage)}
          style={[styles.pick, { borderColor: p.border, backgroundColor: p.surfaceAlt }]}>
          {localImage ? (
            <StoredImage uri={localImage} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : ad.image ? (
            <StoredImage uri={ad.image} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Icon as={ImagePlus} size={24} color={p.primary} />
              <Txt muted size={Type.small}>Choose a picture (wide, about 16:9)</Txt>
            </View>
          )}
        </Pressable>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {AD_GRADIENTS.map(([a, b], k) => (
            <Pressable key={k} onPress={() => set({ color: k })} style={[styles.swatchWrap, ad.color === k && { borderColor: p.text }]}>
              <LinearGradient colors={[a, b]} style={styles.swatch} />
            </Pressable>
          ))}
        </View>
      )}

      <TextInput value={ad.title} onChangeText={(v) => set({ title: v })} placeholder={tt(ad.kind === 'text' ? 'Title (big text)' : 'Title (optional)')} placeholderTextColor={p.textFaint} style={input} maxLength={120} />
      <TextInput value={ad.text} onChangeText={(v) => set({ text: v })} placeholder={tt('Text (optional)')} placeholderTextColor={p.textFaint} style={[input, { minHeight: 70, textAlignVertical: 'top' }]} multiline maxLength={400} />
      <TextInput value={ad.link ?? ''} onChangeText={(v) => set({ link: v })} placeholder={tt('Link when tapped (optional): https://… or /library')} placeholderTextColor={p.textFaint} style={input} autoCapitalize="none" autoCorrect={false} />

      <Txt weight="medium" size={Type.tiny} muted>How long it stays before the next ad</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {DURATIONS.map((d) => (
          <Pressable key={d} onPress={() => { set({ seconds: d }); setCustom(''); }} style={[styles.dur, { backgroundColor: ad.seconds === d && !custom ? p.ink : p.surfaceAlt }]}>
            <Txt weight="semibold" size={Type.tiny} color={ad.seconds === d && !custom ? p.onInk : p.textMuted}>{fmtTime(d)}</Txt>
          </Pressable>
        ))}
        <TextInput
          value={custom}
          onChangeText={(v) => {
            const n = v.replace(/[^0-9]/g, '').slice(0, 4);
            setCustom(n);
            if (Number(n) >= 3) set({ seconds: Number(n) });
          }}
          placeholder={tt('Seconds')}
          placeholderTextColor={p.textFaint}
          keyboardType="number-pad"
          style={[input, { width: 90, paddingVertical: 6 }]}
        />
      </View>

      {error ? <Txt size={Type.small} color="#E5484D">{error}</Txt> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label="Cancel" variant="outline" style={{ flex: 1 }} onPress={onCancel} />
        <Button label={busy ? 'Saving…' : 'Save'} icon={TypeIcon} variant="primary" style={{ flex: 1 }} disabled={busy} onPress={submit} />
      </View>
    </Card>
  );
}

function Preview({ ad }: { ad: Ad }) {
  if (ad.kind === 'image' && ad.image) return <StoredImage uri={ad.image} style={styles.thumb} contentFit="cover" />;
  const [a, b] = AD_GRADIENTS[ad.color] ?? AD_GRADIENTS[0];
  return <LinearGradient colors={[a, b]} style={styles.thumb} />;
}

function Metric({ icon, label, value }: { icon?: typeof Eye; label: string; value: number | string }) {
  const { palette: p } = useApp();
  return (
    <Card style={{ flex: 1, padding: 12, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        {icon ? <Icon as={icon} size={13} color={p.textMuted} /> : null}
        <Txt muted size={Type.tiny}>{label}</Txt>
      </View>
      <Txt weight="bold" size={Type.h2}>{typeof value === 'number' ? value.toLocaleString('en-US') : value}</Txt>
    </Card>
  );
}

function Small({ icon, label, onPress, disabled, danger }: { icon: typeof Eye; label?: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  const { palette: p } = useApp();
  const c = danger ? '#E5484D' : p.text;
  return (
    <Pressable disabled={disabled} onPress={onPress} style={[styles.small, { backgroundColor: danger ? p.dangerSoft : p.surfaceAlt, opacity: disabled ? 0.4 : 1 }]}>
      <Icon as={icon} size={14} color={c} />
      {label ? <Txt weight="medium" size={Type.tiny} color={c}>{label}</Txt> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  thumb: { width: 84, height: 50, borderRadius: 10, overflow: 'hidden' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  pick: { height: 160, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  swatchWrap: { padding: 2, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  swatch: { width: 44, height: 30, borderRadius: 9 },
  dur: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  small: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999 },
});
