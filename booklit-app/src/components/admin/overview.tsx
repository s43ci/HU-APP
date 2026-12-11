import { router } from 'expo-router';
import { BadgeDollarSign, CircleAlert, Crown, History, Inbox, OctagonAlert, ShieldBan, Sparkles, UserPlus, Users, Wand2 } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Brand, Type } from '@/constants/theme';
import { getSubject } from '@/data/content';
import { IS_AR, t as tt } from '@/i18n';
import { finalPrice, formatPrice, type PlanConfig } from '@/lib/api';
import { useApp } from '@/store/app-store';
import { Card, Icon, Txt, type LucideIcon } from '../ui';
import { adm } from './common';

type Stats = { students: number; newThisWeek: number; pro: number; premium: number; free: number; blocked: number; staff: number; revenue: number; approved: number };

export function Overview({ go }: { go: (tab: string) => void }) {
  const app = useApp();
  const p = app.palette;
  const [data, setData] = useState<{ stats: Stats | null; pending: number; plans: PlanConfig; alerts?: { key: string; label: string; pct: number; level: 'near' | 'over' }[] } | null>(null);
  const [error, setError] = useState('');

  const [alerts, setAlerts] = useState<{ key: string; label: string; pct: number; level: 'near' | 'over' }[]>([]);
  // Usage warnings load separately so the overview appears straight away.
  useEffect(() => {
    if (!app.can('stats')) return;
    adm<{ meters: { key: string; label: string; pct: number }[] }>('usage')
      .then((r) => setAlerts(r.meters.filter((m) => m.pct >= 0.8).map((m) => ({ key: m.key, label: m.label, pct: m.pct, level: m.pct >= 1 ? 'over' : 'near' }))))
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Who published or changed which booklet, and when (admin only).
  const [activity, setActivity] = useState<{ id: string; title: string; by?: string; updatedAt: number; subjectId: string | null }[]>([]);
  useEffect(() => {
    if (!app.isAdmin) return;
    const get = () =>
      adm<{ items: typeof activity }>('activity')
        .then((r) => setActivity(r.items))
        .catch(() => {});
    void get();
    const iv = setInterval(get, 60_000);
    return () => clearInterval(iv);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(() => {
    adm<{ stats: Stats | null; pending: number; plans: PlanConfig; alerts?: { key: string; label: string; pct: number; level: 'near' | 'over' }[] }>('overview')
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    load();
    const iv = setInterval(load, 30_000);
    return () => clearInterval(iv);
  }, [load]);

  if (error) return <Txt color="#E5484D">{error}</Txt>;
  if (!data) return <ActivityIndicator color={p.primary} style={{ marginTop: 40 }} />;
  const s = data.stats;
  const cur = data.plans.currency;

  return (
    <View style={{ gap: 12 }}>
      {app.isAdmin && activity.length ? (
        <Card style={{ padding: 14, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <Icon as={History} size={16} color={p.primary} />
            <Txt weight="semibold">Latest changes</Txt>
          </View>
          {activity.map((x) => (
            <View key={`${x.id}-${x.updatedAt}`} style={[styles.activity, { borderColor: p.border }]}>
              <View style={{ flex: 1 }}>
                <Txt weight="medium" size={Type.small} numberOfLines={1}>{x.title}</Txt>
                <Txt faint size={Type.tiny} numberOfLines={1}>{(x.subjectId && getSubject(x.subjectId)?.name) || ''}</Txt>
              </View>
              <View style={{ alignItems: 'flex-end', maxWidth: '45%' }}>
                <Txt size={Type.tiny} weight="medium" numberOfLines={1} color={x.by && x.by === (app.account?.name || app.account?.email) ? p.textMuted : p.primary}>
                  {x.by && x.by === (app.account?.name || app.account?.email) ? tt('You') : x.by || '—'}
                </Txt>
                <Txt faint size={10.5}>{ago(x.updatedAt)}</Txt>
              </View>
            </View>
          ))}
        </Card>
      ) : null}
      {alerts.map((a) => (
        <Pressable key={a.key} onPress={() => go('usage')} style={({ pressed }) => [styles.pending, { backgroundColor: (a.level === 'over' ? Brand.danger : Brand.warning) + '18' }, pressed && { opacity: 0.85 }]}>
          <Icon as={a.level === 'over' ? OctagonAlert : CircleAlert} size={20} color={a.level === 'over' ? Brand.danger : Brand.warning} />
          <View style={{ flex: 1 }}>
            <Txt weight="semibold">{tt(a.level === 'over' ? 'Limit reached' : 'Close to the limit')}</Txt>
            <Txt size={Type.tiny} muted>{tt(a.label)} · {Math.round(a.pct * 100)}%</Txt>
          </View>
        </Pressable>
      ))}
      {app.can('requests') ? (
        <Pressable onPress={() => go('requests')} style={({ pressed }) => [styles.pending, { backgroundColor: data.pending ? p.primary : p.surface }, pressed && { opacity: 0.9 }]}>
          <Icon as={Inbox} size={20} color={data.pending ? '#fff' : p.textMuted} />
          <View style={{ flex: 1 }}>
            <Txt weight="semibold" color={data.pending ? '#fff' : p.text}>Subscription requests</Txt>
            <Txt size={Type.tiny} color={data.pending ? 'rgba(255,255,255,0.8)' : p.textMuted}>{data.pending ? `${data.pending} waiting for your decision` : 'Nothing waiting'}</Txt>
          </View>
          {data.pending ? (
            <View style={styles.count}>
              <Txt weight="semibold" size={Type.small} color={p.primary}>{data.pending}</Txt>
            </View>
          ) : null}
        </Pressable>
      ) : null}

      {s ? (
        <View style={styles.grid}>
          <Stat icon={Users} label="Students" value={s.students} />
          <Stat icon={UserPlus} label="New this week" value={s.newThisWeek} />
          <Stat icon={Crown} label="Pro" value={s.pro} />
          <Stat icon={Sparkles} label="Premium" value={s.premium} />
          <Stat icon={BadgeDollarSign} label="Approved income" value={formatPrice(s.revenue, cur)} wide />
          <Stat icon={ShieldBan} label="Blocked" value={s.blocked} />
          <Stat icon={Users} label="Free accounts" value={s.free} />
        </View>
      ) : null}

      <Card style={{ padding: 16, gap: 8 }}>
        <Txt weight="semibold">Current prices</Txt>
        {(['pro', 'premium'] as const).map((k) => {
          const price = finalPrice(data.plans, k);
          return (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt muted>{k === 'pro' ? 'Pro' : 'Premium'}</Txt>
              <Txt weight="medium">{price === 0 ? 'Free' : formatPrice(price, cur)}{data.plans.plans[k].discountPct && !data.plans.plans[k].free ? `  (−${data.plans.plans[k].discountPct}%)` : ''}</Txt>
            </View>
          );
        })}
      </Card>

      {app.canUpload ? (
        <Pressable onPress={() => router.push('/studio')} style={({ pressed }) => [styles.pending, { backgroundColor: p.ink }, pressed && { opacity: 0.9 }]}>
          <Icon as={Wand2} size={20} color={p.onInk} />
          <View style={{ flex: 1 }}>
            <Txt weight="semibold" color={p.onInk}>BOOKLIT Studio</Txt>
            <Txt size={Type.tiny} color={p.onInk} style={{ opacity: 0.7 }}>Upload, design and publish booklets to every student</Txt>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

function Stat({ icon, label, value, wide }: { icon: LucideIcon; label: string; value: number | string; wide?: boolean }) {
  const { palette: p } = useApp();
  return (
    <View style={[styles.stat, { backgroundColor: p.surface }, wide && { width: '100%' }]}>
      <Icon as={icon} size={17} color={p.primary} />
      <Txt weight="semibold" size={22} style={{ marginTop: 8, letterSpacing: -0.4 }}>{typeof value === 'number' ? value.toLocaleString('en-US') : value}</Txt>
      <Txt muted size={Type.tiny}>{label}</Txt>
    </View>
  );
}

/** "5 min ago" / "3 h ago" / the date. */
function ago(ms: number) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return IS_AR ? 'الآن' : 'just now';
  if (m < 60) return IS_AR ? `قبل ${m} دقيقة` : `${m} min ago`;
  if (m < 60 * 24) return IS_AR ? `قبل ${Math.round(m / 60)} ساعة` : `${Math.round(m / 60)} h ago`;
  const d = new Date(ms);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

const styles = StyleSheet.create({
  activity: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  pending: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 22 },
  count: { minWidth: 30, height: 30, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { width: '48.4%', flexGrow: 1, borderRadius: 20, padding: 14 },
});
